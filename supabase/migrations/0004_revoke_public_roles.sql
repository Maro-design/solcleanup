-- Defense in depth: the public roles (anon = publishable key, authenticated)
-- get no table privileges at all. RLS with no policies already blocks them for
-- reads and writes, but RLS does not cover TRUNCATE, so remove every grant.
-- Only the server's secret key (service_role) touches these tables.
revoke all on table public.referrers, public.referral_claims, public.rate_limits from anon, authenticated;

-- Tables created later in this schema start with no public access either.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated, public;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- RLS applies even to the tables' owner.
alter table public.referrers force row level security;
alter table public.referral_claims force row level security;
alter table public.rate_limits force row level security;
