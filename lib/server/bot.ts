/**
 * The admin "security bot": rules that turn an IP's logged events into a risk
 * score, a verdict and plain-English reasons. No AI, no outside service.
 */
import type { EventKind } from "@/lib/security/detect";

export interface EventRow {
  id: number;
  created_at: string;
  ip: string;
  kind: EventKind;
  severity: number;
  method: string | null;
  path: string | null;
  detail: string | null;
  user_agent: string | null;
  country_code: string | null;
  country: string | null;
  city: string | null;
}

export type Level = "attacking" | "suspicious" | "harmless";

export interface Assessment {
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
  kinds: EventKind[];
  banned: boolean;
}

/** How much one event of each kind adds to the score; repeats add a quarter each, up to 5 repeats. */
const WEIGHT: Record<EventKind, number> = {
  injection: 45,
  xss: 40,
  traversal: 40,
  scanner: 40,
  spoof: 35,
  fake_claim: 30,
  admin_login: 25,
  probe: 12,
  rate_limit: 6,
  bad_input: 3,
  banned: 2,
};

const LABEL: Record<EventKind, (n: number) => string> = {
  injection: (n) => `tried SQL injection ${times(n)} (to read or change the database)`,
  xss: (n) => `tried to inject scripts (XSS) ${times(n)}`,
  traversal: (n) => `tried to read server files ${times(n)}`,
  scanner: (n) => `used a hacking tool ${times(n)}`,
  spoof: (n) => `tried to take over someone's referral code ${times(n)}`,
  fake_claim: (n) => `sent fake claims to inflate referral stats ${times(n)}`,
  admin_login: (n) => `failed to sign in to this admin dashboard ${times(n)}`,
  probe: (n) => `looked for hidden files or admin panels ${times(n)}`,
  rate_limit: (n) => `sent too many requests ${times(n)}`,
  bad_input: (n) => `sent invalid data ${times(n)}`,
  banned: (n) => `kept trying after being banned ${times(n)}`,
};

const times = (n: number) => (n === 1 ? "once" : `${n} times`);

/** URLs are logged encoded; show them the way the attacker typed them. */
export function readable(path: string): string {
  try {
    return decodeURIComponent(path.replace(/\+/g, " "));
  } catch {
    return path;
  }
}

export function assess(ip: string, rows: EventRow[], banned: boolean): Assessment {
  const byKind = new Map<EventKind, EventRow[]>();
  for (const r of rows) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r]);

  let score = 0;
  for (const [kind, list] of byKind) score += WEIGHT[kind] * (1 + Math.min(list.length - 1, 5) * 0.25);
  const probePaths = new Set((byKind.get("probe") ?? []).map((r) => (r.path ?? "").split("?")[0]));
  if (probePaths.size >= 8) score += 25; // scanning many different paths = automated scanner
  score = Math.min(100, Math.round(score));

  const ordered = [...byKind.entries()].sort((a, b) => WEIGHT[b[0]] - WEIGHT[a[0]]);
  const reasons = ordered.map(([kind, list]) => {
    const example = list.find((r) => r.path)?.path;
    const base = LABEL[kind](list.length);
    return example && kind !== "rate_limit" ? `${base}, e.g. ${readable(example).slice(0, 80)}` : base;
  });
  if (probePaths.size >= 8) reasons.push(`scanned ${probePaths.size} different hidden paths: that's an automated scanner`);

  const level: Level = score >= 60 ? "attacking" : score >= 25 ? "suspicious" : "harmless";
  const latest = rows.reduce((a, b) => (a.created_at > b.created_at ? a : b), rows[0] as EventRow);
  const first = rows.reduce((a, b) => (a.created_at < b.created_at ? a : b), rows[0] as EventRow);

  const verdict =
    level === "attacking"
      ? "This IP is attacking the site."
      : level === "suspicious"
        ? "This IP looks suspicious."
        : "This IP looks harmless.";
  const advice = banned
    ? "It's already banned: its requests get blocked."
    : level === "attacking"
      ? "Ban it. Every attack so far was blocked, but there's no reason to keep serving it."
      : level === "suspicious"
        ? "Keep an eye on it. Ban it if it keeps going."
        : "No action needed. This is normal noise (a wrong link, a refresh too fast).";

  return {
    ip,
    score,
    level,
    verdict,
    advice,
    reasons,
    events: rows.length,
    firstSeen: first?.created_at ?? "",
    lastSeen: latest?.created_at ?? "",
    country: latest?.country ?? null,
    countryCode: latest?.country_code ?? null,
    city: latest?.city ?? null,
    userAgent: latest?.user_agent ?? null,
    kinds: [...byKind.keys()],
    banned,
  };
}

/** One assessment per IP, worst first. */
export function assessAll(rows: EventRow[], bans: Set<string>): Assessment[] {
  const byIp = new Map<string, EventRow[]>();
  for (const r of rows) byIp.set(r.ip, [...(byIp.get(r.ip) ?? []), r]);
  return [...byIp.entries()]
    .map(([ip, list]) => assess(ip, list, bans.has(ip)))
    .sort((a, b) => b.score - a.score || b.lastSeen.localeCompare(a.lastSeen));
}
