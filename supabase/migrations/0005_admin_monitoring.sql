-- Admin dashboard: anonymous visit counts, security events and IP bans.
--
-- Privacy: page_views never holds an IP address or a wallet address, only the
-- page section and the country/city the host reports. security_events keeps
-- the IP of requests that look like attacks, so they can be banned; those rows
-- are deleted after 30 days. Only the server's secret key touches these tables.

create table public.page_views (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  path         text not null check (char_length(path) between 1 and 60),
  country_code text check (char_length(country_code) <= 2),
  country      text check (char_length(country) <= 80),
  city         text check (char_length(city) <= 80),
  lat          real check (lat between -90 and 90),
  lon          real check (lon between -180 and 180)
);
create index page_views_created_idx on public.page_views (created_at desc);

create table public.security_events (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  ip           text not null check (char_length(ip) between 1 and 64),
  kind         text not null check (kind in (
                 'probe', 'injection', 'xss', 'traversal', 'scanner',
                 'rate_limit', 'fake_claim', 'spoof', 'admin_login', 'bad_input', 'banned')),
  severity     smallint not null check (severity between 0 and 100),
  method       text check (char_length(method) <= 10),
  path         text check (char_length(path) <= 300),
  detail       text check (char_length(detail) <= 300),
  user_agent   text check (char_length(user_agent) <= 200),
  country_code text check (char_length(country_code) <= 2),
  country      text check (char_length(country) <= 80),
  city         text check (char_length(city) <= 80)
);
create index security_events_created_idx on public.security_events (created_at desc);
create index security_events_ip_idx on public.security_events (ip, created_at desc);

create table public.banned_ips (
  ip         text primary key check (char_length(ip) between 1 and 64),
  reason     text check (char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  expires_at timestamptz
);

alter table public.page_views enable row level security;
alter table public.security_events enable row level security;
alter table public.banned_ips enable row level security;
alter table public.page_views force row level security;
alter table public.security_events force row level security;
alter table public.banned_ips force row level security;
revoke all on table public.page_views, public.security_events, public.banned_ips from anon, authenticated;

-- Record one page view; now and then sweep rows older than 180 days.
create or replace function public.log_page_view(
  p_path text, p_country_code text, p_country text, p_city text, p_lat real, p_lon real)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.page_views (path, country_code, country, city, lat, lon)
  values (p_path, p_country_code, p_country, p_city, p_lat, p_lon);
  if random() < 0.01 then
    delete from public.page_views where created_at < now() - interval '180 days';
  end if;
end;
$$;

-- Record one security event; now and then sweep rows older than 30 days and expired bans.
create or replace function public.log_security_event(
  p_ip text, p_kind text, p_severity smallint, p_method text, p_path text, p_detail text,
  p_user_agent text, p_country_code text, p_country text, p_city text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.security_events (ip, kind, severity, method, path, detail, user_agent, country_code, country, city)
  values (p_ip, p_kind, p_severity, left(p_method, 10), left(p_path, 300), left(p_detail, 300),
          left(p_user_agent, 200), p_country_code, left(p_country, 80), left(p_city, 80));
  if random() < 0.02 then
    delete from public.security_events where created_at < now() - interval '30 days';
    delete from public.banned_ips where expires_at is not null and expires_at < now();
  end if;
end;
$$;

-- IPs currently banned (read by the middleware, cached for a minute).
create or replace function public.active_bans()
returns setof text
language sql
stable
security invoker
set search_path = ''
as $$
  select ip from public.banned_ips where expires_at is null or expires_at > now();
$$;

-- Visits since a time, grouped by city, for the globe.
create or replace function public.admin_visit_points(p_since timestamptz)
returns table (country_code text, country text, city text, lat real, lon real, visits bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select country_code, max(country), city, round(avg(lat)::numeric, 1)::real, round(avg(lon)::numeric, 1)::real, count(*)
  from public.page_views
  where created_at >= p_since
  group by country_code, city
  order by count(*) desc
  limit 500;
$$;

-- Visits since a time, per page section and per day.
create or replace function public.admin_visit_breakdown(p_since timestamptz)
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  select json_build_object(
    'total', (select count(*) from public.page_views where created_at >= p_since),
    'pages', coalesce((select json_agg(x) from (
        select path, count(*) as visits from public.page_views where created_at >= p_since
        group by path order by count(*) desc limit 12) x), '[]'::json),
    'days', coalesce((select json_agg(x order by x.day) from (
        select date_trunc('day', created_at)::date as day, count(*) as visits from public.page_views
        where created_at >= p_since group by 1) x), '[]'::json)
  );
$$;

-- Referrers ranked by what they earned.
create or replace function public.admin_top_referrers(p_limit integer)
returns table (code text, wallet text, claims bigint, earned_lamports bigint, fee_lamports bigint, last_claim timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.code, r.wallet, count(c.signature), coalesce(sum(c.referral_lamports), 0)::bigint,
         coalesce(sum(c.fee_lamports), 0)::bigint, max(c.created_at)
  from public.referrers r
  left join public.referral_claims c on c.code = r.code
  group by r.code, r.wallet
  order by coalesce(sum(c.referral_lamports), 0) desc, count(c.signature) desc
  limit greatest(1, least(p_limit, 100));
$$;

revoke all on function public.log_page_view(text, text, text, text, real, real) from public, anon, authenticated;
revoke all on function public.log_security_event(text, text, smallint, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.active_bans() from public, anon, authenticated;
revoke all on function public.admin_visit_points(timestamptz) from public, anon, authenticated;
revoke all on function public.admin_visit_breakdown(timestamptz) from public, anon, authenticated;
revoke all on function public.admin_top_referrers(integer) from public, anon, authenticated;
grant execute on function public.log_page_view(text, text, text, text, real, real) to service_role;
grant execute on function public.log_security_event(text, text, smallint, text, text, text, text, text, text, text) to service_role;
grant execute on function public.active_bans() to service_role;
grant execute on function public.admin_visit_points(timestamptz) to service_role;
grant execute on function public.admin_visit_breakdown(timestamptz) to service_role;
grant execute on function public.admin_top_referrers(integer) to service_role;
