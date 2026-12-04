"use client";

/**
 * The admin dashboard: visitors on a globe, claim and referral leaderboards,
 * and the security room (live attack feed, the bot's verdict per IP, bans).
 * Every number comes from /api/control/*, which checks the admin session.
 */
import { AnimatePresence, motion } from "framer-motion";
import {
  Ban,
  Bot,
  Coins,
  ExternalLink,
  Eye,
  Globe2,
  Link2,
  LogOut,
  MapPin,
  Radar,
  RotateCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  Users,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { solscanAccount } from "@/lib/config";
import { Globe } from "./Globe";
import { Bars, Card, Empty, Kpi, LevelBadge, ScoreBar, Segmented, ago, flag, int, readable, short, sol, type Level } from "./parts";

type Range = "24h" | "7d" | "30d";

interface Overview {
  visits: number;
  pages: { path: string; visits: number }[];
  days: { day: string; visits: number }[];
  points: { lat: number; lon: number; city: string | null; country: string | null; code: string | null; visits: number }[];
  countries: { code: string; name: string; visits: number }[];
  securityEvents: number;
  bans: number;
}

interface Claims {
  totals: { claims: number; wallets: number; netLamports: number; feeLamports: number; referralLamports: number };
  top: { wallet: string; claims: number; netLamports: number; feeLamports: number; last: number }[];
  days: { day: string; claims: number; netLamports: number }[];
  recent: { signature: string; wallet: string; time: number; netLamports: number }[];
  analysed: number;
  partial: boolean;
  referrers: { code: string; wallet: string; claims: number; earned_lamports: number; fee_lamports: number; last_claim: string | null }[];
}

interface Assessment {
  ip: string;
  score: number;
  level: Level;
  verdict: string;
  advice: string;
  reasons: string[];
  events: number;
  firstSeen: string;
  lastSeen: string;
  country: string | null;
  countryCode: string | null;
  city: string | null;
  userAgent: string | null;
  banned: boolean;
}

interface EventRow {
  id: number;
  created_at: string;
  ip: string;
  kind: string;
  severity: number;
  method: string | null;
  path: string | null;
  detail: string | null;
  country_code: string | null;
  city: string | null;
}

interface Security {
  total: number;
  byKind: Record<string, number>;
  threats: Assessment[];
  attacking: number;
  events: EventRow[];
  bans: { ip: string; reason: string | null; created_at: string; expires_at: string | null }[];
}

type IpReport = (Assessment & { clean: false; timeline: EventRow[] }) | { ip: string; clean: true; verdict: string; advice: string };

class SignedOut extends Error {}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, cache: "no-store", headers: { "content-type": "application/json", ...init?.headers } });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  // Hidden routes answer 404 once the session is gone.
  if (res.status === 401 || res.status === 404) throw new SignedOut(body.error ?? "Signed out");
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body;
}

const KIND_LABEL: Record<string, string> = {
  probe: "Scan",
  injection: "SQL injection",
  xss: "XSS",
  traversal: "File read",
  scanner: "Hack tool",
  rate_limit: "Flood",
  fake_claim: "Fake claim",
  spoof: "Spoofing",
  admin_login: "Admin login",
  bad_input: "Bad input",
  banned: "Banned hit",
};

export function AdminDashboard({ wallet, onSignedOut }: { wallet: string; onSignedOut: () => void }) {
  const [range, setRange] = useState<Range>("7d");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [claims, setClaims] = useState<Claims | null>(null);
  const [security, setSecurity] = useState<Security | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [focus, setFocus] = useState<{ lat: number; lon: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const guard = useCallback(
    (e: unknown) => {
      if (e instanceof SignedOut) onSignedOut();
      else setError(e instanceof Error ? e.message : String(e));
    },
    [onSignedOut],
  );

  const loadSecurity = useCallback(
    () => api<Security>(`/api/control/security?range=${range}`).then(setSecurity, guard),
    [range, guard],
  );

  const loadAll = useCallback(
    async (refreshClaims = false) => {
      setLoading(true);
      setError(null);
      await Promise.all([
        api<Overview>(`/api/control/overview?range=${range}`).then(setOverview, guard),
        api<Claims>(`/api/control/claims${refreshClaims ? "?refresh=1" : ""}`).then(setClaims, guard),
        loadSecurity(),
      ]);
      setLoading(false);
    },
    [range, guard, loadSecurity],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // The security room is live: refresh every 15 seconds while the tab is visible.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void loadSecurity();
    }, 15_000);
    return () => clearInterval(id);
  }, [loadSecurity]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);

  const signOut = async () => {
    await fetch("/api/control/logout", { method: "POST" }).catch(() => undefined);
    onSignedOut();
  };

  const ban = async (ip: string, reason: string) => {
    try {
      await api("/api/control/ban", { method: "POST", body: JSON.stringify({ action: "ban", ip, reason }) });
      setToast(`${ip} is banned. It takes effect within a minute.`);
      void loadSecurity();
    } catch (e) {
      guard(e);
    }
  };
  const unban = async (ip: string) => {
    try {
      await api("/api/control/ban", { method: "POST", body: JSON.stringify({ action: "unban", ip }) });
      setToast(`${ip} is unbanned.`);
      void loadSecurity();
    } catch (e) {
      guard(e);
    }
  };

  const globePoints = useMemo(() => overview?.points ?? [], [overview]);

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 sm:px-6">
      {/* Header */}
      <motion.header
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
      >
        <div>
          <p className="flex items-center gap-2 font-mono text-12 uppercase tracking-[0.14em] text-meta">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex size-2 rounded-full bg-accent" />
            </span>
            Live · admin
          </p>
          <h1 className="heading mt-2 text-32 font-medium text-hi">Control room</h1>
          <p className="mt-1 text-14 text-mid">
            Signed in as <span className="font-mono">{short(wallet)}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<Range>
            value={range}
            onChange={setRange}
            options={[
              { value: "24h", label: "24h" },
              { value: "7d", label: "7 days" },
              { value: "30d", label: "30 days" },
            ]}
          />
          <Button size="md" onClick={() => void loadAll(true)} aria-label="Refresh everything">
            <RotateCw size={16} strokeWidth={1.5} className={loading ? "animate-spin motion-reduce:animate-none" : ""} aria-hidden />
            Refresh
          </Button>
          <Button size="md" variant="ghost" onClick={() => void signOut()}>
            <LogOut size={16} strokeWidth={1.5} aria-hidden />
            Sign out
          </Button>
        </div>
      </motion.header>

      {error && (
        <p role="alert" className="mt-6 rounded-xl border border-[rgb(185_58_38/0.35)] bg-[rgb(185_58_38/0.06)] px-4 py-3 text-14 text-danger">
          {error}
        </p>
      )}

      {/* Bot alert */}
      <AnimatePresence>
        {security && security.attacking > 0 && (
          <motion.a
            href="#security"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-6 flex items-center gap-3 overflow-hidden rounded-xl border border-[rgb(185_58_38/0.35)] bg-[rgb(185_58_38/0.06)] px-4 py-3 text-14 text-danger"
          >
            <Bot size={18} strokeWidth={1.5} aria-hidden />
            <span>
              <strong className="font-medium">Bot:</strong> {security.attacking} {security.attacking === 1 ? "IP is" : "IPs are"} attacking the site and not banned yet. Review them below.
            </span>
          </motion.a>
        )}
      </AnimatePresence>

      {/* KPIs */}
      <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Kpi index={0} label="Visits" value={overview?.visits ?? 0} icon={<Eye size={16} strokeWidth={1.5} />} foot={`${overview?.countries.length ?? 0} ${overview?.countries.length === 1 ? "country" : "countries"}`} />
        <Kpi
          index={1}
          label="SOL returned to users"
          value={(claims?.totals.netLamports ?? 0) / 1e9}
          format={(n) => n.toFixed(3)}
          icon={<Coins size={16} strokeWidth={1.5} />}
          tone="accent"
          foot={`${int(claims?.totals.claims ?? 0)} claims · all time`}
        />
        <Kpi
          index={2}
          label="Fees earned"
          value={(claims?.totals.feeLamports ?? 0) / 1e9}
          format={(n) => n.toFixed(4)}
          icon={<Wallet size={16} strokeWidth={1.5} />}
          foot={`${int(claims?.totals.wallets ?? 0)} different ${claims?.totals.wallets === 1 ? "wallet" : "wallets"}`}
        />
        <Kpi
          index={3}
          label="Attacks logged"
          value={security?.total ?? 0}
          icon={<ShieldAlert size={16} strokeWidth={1.5} />}
          tone={security && security.attacking > 0 ? "danger" : "default"}
          foot={`${security?.bans.length ?? 0} ${security?.bans.length === 1 ? "IP" : "IPs"} banned`}
        />
      </div>

      {/* Globe + countries */}
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card index={4} title="Where visitors come from" icon={<Globe2 size={18} strokeWidth={1.5} />} className="overflow-hidden">
          {globePoints.length > 0 ? (
            <Globe points={globePoints} focus={focus} />
          ) : (
            <div className="relative">
              <Globe points={[]} />
              <p className="absolute inset-x-0 bottom-4 text-center text-14 text-meta">No visits with a location yet in this period.</p>
            </div>
          )}
          <p className="mt-2 text-center text-12 text-meta">Drag to turn · click a country to fly there</p>
        </Card>
        <div className="grid gap-4">
          <Card index={5} title="Top countries" icon={<MapPin size={18} strokeWidth={1.5} />}>
            {overview && overview.countries.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {overview.countries.slice(0, 8).map((c, i) => {
                  const max = overview.countries[0]?.visits ?? 1;
                  const point = overview.points.find((p) => p.code === c.code);
                  return (
                    <li key={c.code}>
                      <button
                        onClick={() => point && setFocus({ lat: point.lat, lon: point.lon })}
                        className="group relative flex w-full items-center gap-3 overflow-hidden rounded-lg px-2 py-1.5 text-left hover:bg-overlay"
                      >
                        <motion.span
                          aria-hidden
                          className="absolute inset-y-1 left-0 rounded-md bg-accent opacity-[0.12]"
                          initial={{ width: 0 }}
                          animate={{ width: `${(c.visits / max) * 100}%` }}
                          transition={{ duration: 0.7, delay: i * 0.04, ease: [0.16, 1, 0.3, 1] }}
                        />
                        <span className="relative text-16">{flag(c.code)}</span>
                        <span className="relative flex-1 truncate text-14 text-hi">{c.name}</span>
                        <span className="relative font-mono text-14 tnum text-mid">{int(c.visits)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty>No visits yet.</Empty>
            )}
          </Card>
          <Card index={6} title="Visits per day" icon={<Users size={18} strokeWidth={1.5} />}>
            <Bars data={(overview?.days ?? []).map((d) => ({ day: d.day, value: Number(d.visits) }))} label="Visits per day" />
            {overview && overview.pages.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {overview.pages.map((p) => (
                  <span key={p.path} className="rounded-md border border-line bg-overlay px-2 py-0.5 font-mono text-12 text-mid">
                    {p.path} · {int(Number(p.visits))}
                  </span>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Claims */}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card
          index={7}
          title="Top claimers"
          icon={<Trophy size={18} strokeWidth={1.5} />}
          action={claims && <span className="text-12 text-meta">{int(claims.analysed)} claims read from the chain{claims.partial ? " (more loading)" : ""}</span>}
        >
          {claims && claims.top.length > 0 ? (
            <ol className="flex flex-col">
              {claims.top.slice(0, 10).map((w, i) => (
                <motion.li
                  key={w.wallet}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.03 }}
                  className="flex items-center gap-3 border-b border-line py-2.5 last:border-0"
                >
                  <span className={`w-6 text-center font-mono text-14 ${i < 3 ? "text-accent-ink" : "text-meta"}`}>{i + 1}</span>
                  <a href={solscanAccount(w.wallet)} target="_blank" rel="noreferrer" className="flex flex-1 items-center gap-1.5 font-mono text-14 text-hi hover:text-accent-ink">
                    {short(w.wallet, 5)}
                    <ExternalLink size={12} strokeWidth={1.5} className="text-meta" aria-hidden />
                  </a>
                  <span className="text-12 text-meta">{w.claims}×</span>
                  <span className="w-24 text-right font-mono text-14 tnum text-accent-ink">+{sol(w.netLamports)}</span>
                </motion.li>
              ))}
            </ol>
          ) : (
            <Empty>{claims ? "No claims yet." : "Reading the fee wallet's history…"}</Empty>
          )}
        </Card>
        <div className="grid gap-4">
          <Card index={8} title="Top referrers" icon={<Link2 size={18} strokeWidth={1.5} />}>
            {claims && claims.referrers.length > 0 ? (
              <ol className="flex flex-col">
                {claims.referrers.slice(0, 6).map((r, i) => (
                  <li key={r.code} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
                    <span className={`w-6 text-center font-mono text-14 ${i < 3 ? "text-accent-ink" : "text-meta"}`}>{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-14 text-hi">{r.code}</span>
                      <a href={solscanAccount(r.wallet)} target="_blank" rel="noreferrer" className="font-mono text-12 text-meta hover:text-accent-ink">
                        {short(r.wallet)}
                      </a>
                    </span>
                    <span className="text-12 text-meta">{int(Number(r.claims))} claims</span>
                    <span className="w-24 text-right font-mono text-14 tnum text-hi">{sol(Number(r.earned_lamports))}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty>No referred claims yet.</Empty>
            )}
          </Card>
          <Card index={9} title="Claims per day" icon={<Coins size={18} strokeWidth={1.5} />}>
            <Bars data={(claims?.days ?? []).map((d) => ({ day: d.day, value: d.claims }))} label="Claims per day" />
          </Card>
        </div>
      </div>

      {/* Security room */}
      <div id="security" className="mt-4 scroll-mt-24 grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <Card
          index={10}
          title="Threats (the bot's verdict per IP)"
          icon={<Radar size={18} strokeWidth={1.5} />}
          action={<span className="text-12 text-meta">auto-refresh 15s</span>}
        >
          {security && security.threats.length > 0 ? (
            <ul className="flex flex-col gap-2">
              <AnimatePresence initial={false}>
                {security.threats.slice(0, 12).map((t) => (
                  <ThreatRow key={t.ip} t={t} onBan={ban} onUnban={unban} />
                ))}
              </AnimatePresence>
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <ShieldCheck size={28} strokeWidth={1.25} className="text-accent-ink" aria-hidden />
              <p className="text-14 text-mid">No suspicious requests in this period.</p>
            </div>
          )}
        </Card>
        <div className="grid content-start gap-4">
          <BotPanel onBan={ban} onUnban={unban} guard={guard} />
          <Card index={12} title="Live feed" icon={<ShieldAlert size={18} strokeWidth={1.5} />}>
            {security && security.events.length > 0 ? (
              <ul className="flex max-h-[360px] flex-col overflow-y-auto pr-1" data-lenis-prevent>
                <AnimatePresence initial={false}>
                  {security.events.slice(0, 40).map((e) => (
                    <motion.li
                      key={e.id}
                      layout
                      initial={{ opacity: 0, backgroundColor: "rgba(100,149,237,0.18)" }}
                      animate={{ opacity: 1, backgroundColor: "rgba(100,149,237,0)" }}
                      transition={{ duration: 1.2 }}
                      className="flex items-start gap-2 rounded-md border-b border-line px-1 py-2 last:border-0"
                    >
                      <span className="mt-0.5 text-14">{flag(e.country_code)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2">
                          <span className="font-mono text-12 text-hi">{e.ip}</span>
                          <span className={`text-12 ${e.severity >= 40 ? "text-danger" : e.severity >= 15 ? "text-warn" : "text-meta"}`}>
                            {KIND_LABEL[e.kind] ?? e.kind}
                          </span>
                        </span>
                        <span className="block truncate font-mono text-12 text-meta" title={readable(e.path ?? "")}>
                          {e.method} {readable(e.path ?? "")}
                        </span>
                      </span>
                      <span className="whitespace-nowrap text-12 text-meta">{ago(e.created_at)}</span>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            ) : (
              <Empty>Quiet. Nothing logged.</Empty>
            )}
          </Card>
          <Card index={13} title="Banned IPs" icon={<Ban size={18} strokeWidth={1.5} />}>
            {security && security.bans.length > 0 ? (
              <ul className="flex flex-col">
                {security.bans.map((b) => (
                  <li key={b.ip} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-14 text-hi">{b.ip}</span>
                      <span className="block truncate text-12 text-meta">
                        {b.reason || "No reason"} · {ago(b.created_at)}
                        {b.expires_at ? ` · until ${new Date(b.expires_at).toLocaleDateString()}` : ""}
                      </span>
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => void unban(b.ip)}>
                      Unban
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No IP is banned.</Empty>
            )}
          </Card>
        </div>
      </div>

      <p className="mt-8 text-center text-12 text-meta">
        Visits are anonymous (section + country/city, no IP). Attack logs keep the IP for 30 days. Claims are read live from the fee wallet on-chain.
      </p>

      <AnimatePresence>
        {toast && (
          <motion.div
            role="status"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-line bg-raised px-4 py-3 text-14 text-hi shadow-[0_18px_40px_-18px_rgb(var(--shadow-ink)/0.5)]"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ThreatRow({ t, onBan, onUnban }: { t: Assessment; onBan: (ip: string, reason: string) => void; onUnban: (ip: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      className={`rounded-xl border px-3 py-2.5 ${t.level === "attacking" && !t.banned ? "border-[rgb(185_58_38/0.3)] bg-[rgb(185_58_38/0.04)]" : "border-line"}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className="text-16">{flag(t.countryCode)}</span>
          <span className="min-w-0">
            <span className="block font-mono text-14 text-hi">{t.ip}</span>
            <span className="block truncate text-12 text-meta">
              {[t.city, t.country].filter(Boolean).join(", ") || "Unknown place"} · {t.events} {t.events === 1 ? "event" : "events"} · {ago(t.lastSeen)}
            </span>
          </span>
        </button>
        <ScoreBar score={t.score} />
        <LevelBadge level={t.level} banned={t.banned} />
        {t.banned ? (
          <Button size="sm" variant="ghost" onClick={() => onUnban(t.ip)}>
            Unban
          </Button>
        ) : (
          <Button size="sm" variant={t.level === "attacking" ? "danger" : "secondary"} onClick={() => onBan(t.ip, t.reasons[0] ?? "Banned from admin")}>
            <Ban size={14} strokeWidth={1.5} aria-hidden />
            Ban
          </Button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <p className="mt-3 text-14 text-hi">
              {t.verdict} <span className="text-mid">{t.advice}</span>
            </p>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-14 text-mid">
              {t.reasons.map((r) => (
                <li key={r} className="break-words">
                  {r}
                </li>
              ))}
            </ul>
            {t.userAgent && <p className="mt-2 truncate font-mono text-12 text-meta">UA: {t.userAgent}</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

function BotPanel({
  onBan,
  onUnban,
  guard,
}: {
  onBan: (ip: string, reason: string) => Promise<void>;
  onUnban: (ip: string) => Promise<void>;
  guard: (e: unknown) => void;
}) {
  const [ip, setIp] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<IpReport | null>(null);

  const check = async (e: FormEvent) => {
    e.preventDefault();
    const value = ip.trim();
    if (!value) return;
    setBusy(true);
    try {
      setReport(await api<IpReport>(`/api/control/ip?ip=${encodeURIComponent(value)}`));
    } catch (err) {
      guard(err);
    }
    setBusy(false);
  };

  return (
    <Card index={11} title="Ask the bot" icon={<Bot size={18} strokeWidth={1.5} />}>
      <form onSubmit={check} className="flex gap-2">
        <label htmlFor="bot-ip" className="sr-only">
          IP address
        </label>
        <input
          id="bot-ip"
          value={ip}
          onChange={(e) => setIp(e.target.value)}
          placeholder="Paste an IP, e.g. 185.220.101.4"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          className="h-10 min-w-0 flex-1 rounded-[10px] border border-line bg-base px-3 font-mono text-14 text-hi placeholder:text-meta focus:border-accent focus:outline-none"
        />
        <Button type="submit" variant="primary" disabled={busy || !ip.trim()}>
          <Search size={16} strokeWidth={1.5} aria-hidden />
          Check
        </Button>
      </form>
      <AnimatePresence mode="wait">
        {busy && (
          <motion.p key="busy" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-4 flex items-center gap-2 text-14 text-meta">
            <Bot size={16} strokeWidth={1.5} className="animate-pulse motion-reduce:animate-none" aria-hidden />
            Reading 30 days of requests…
          </motion.p>
        )}
        {!busy && report && (
          <motion.div key={report.ip} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 rounded-xl border border-line bg-base p-4" aria-live="polite">
            {report.clean ? (
              <div className="flex gap-3">
                <ShieldCheck size={20} strokeWidth={1.5} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
                <p className="text-14 text-hi">
                  <span className="font-mono">{report.ip}</span>: {report.verdict} <span className="text-mid">{report.advice}</span>
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-14 text-hi">
                    {flag(report.countryCode)} {report.ip}
                  </span>
                  <ScoreBar score={report.score} />
                  <LevelBadge level={report.level} banned={report.banned} />
                </div>
                <p className="mt-3 text-14 text-hi">
                  {report.verdict} <span className="text-mid">{report.advice}</span>
                </p>
                <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-14 text-mid">
                  {report.reasons.map((r) => (
                    <li key={r} className="break-words">
                      {r}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-12 text-meta">
                  {[report.city, report.country].filter(Boolean).join(", ") || "Unknown place"} · first seen {ago(report.firstSeen)} · last seen {ago(report.lastSeen)}
                </p>
                <div className="mt-3">
                  {report.banned ? (
                    <Button size="sm" variant="ghost" onClick={() => void onUnban(report.ip).then(() => setReport({ ...report, banned: false }))}>
                      Unban
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant={report.level === "attacking" ? "danger" : "secondary"}
                      onClick={() => void onBan(report.ip, report.reasons[0] ?? "Banned from admin").then(() => setReport({ ...report, banned: true }))}
                    >
                      <Ban size={14} strokeWidth={1.5} aria-hidden />
                      Ban this IP
                    </Button>
                  )}
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
