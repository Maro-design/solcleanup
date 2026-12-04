/**
 * Minimal Supabase access for the middleware (edge runtime): plain fetch to
 * the database functions, using the server's secret key. Never imported by
 * client code. Every call fails soft: a database problem never blocks a
 * visitor and never breaks a page.
 */
import { eventRpcArgs, type SecurityEventInput } from "./detect";

const url = () => process.env.SUPABASE_URL;
const key = () => process.env.SUPABASE_SECRET_KEY;

async function rpc(name: string, args: Record<string, unknown>, timeoutMs: number): Promise<Response | null> {
  const base = url();
  const secret = key();
  if (!base || !secret) return null;
  try {
    return await fetch(`${base}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: secret, authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch {
    return null;
  }
}

export async function logEventEdge(e: SecurityEventInput): Promise<void> {
  await rpc("log_security_event", eventRpcArgs(e), 3000);
}

/* Banned IPs, cached per edge instance for a minute. */
let bans: Set<string> = new Set();
let bansAt = 0;
let loading: Promise<void> | null = null;
const BANS_TTL_MS = 60_000;

async function loadBans(): Promise<void> {
  const res = await rpc("active_bans", {}, 800);
  if (res?.ok) {
    const rows = (await res.json().catch(() => null)) as unknown;
    if (Array.isArray(rows)) {
      bans = new Set(rows.map((r) => (typeof r === "string" ? r : (r as { active_bans?: string })?.active_bans)).filter((s): s is string => !!s));
    }
  }
  bansAt = Date.now();
}

/** True when this IP is banned. Uses the cached list; refreshes it at most once a minute. */
export async function isBanned(ip: string): Promise<boolean> {
  if (Date.now() - bansAt > BANS_TTL_MS) {
    loading ??= loadBans().finally(() => {
      loading = null;
    });
    await loading;
  }
  return bans.has(ip);
}
