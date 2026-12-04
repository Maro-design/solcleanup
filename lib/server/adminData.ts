/** Shared helpers for the admin API routes. */
import type { EventRow } from "./bot";
import { db } from "./db";

export type Range = "24h" | "7d" | "30d";
const RANGE_MS: Record<Range, number> = { "24h": 864e5, "7d": 7 * 864e5, "30d": 30 * 864e5 };

export function rangeFrom(req: Request): { range: Range; since: string } {
  const r = new URL(req.url).searchParams.get("range");
  const range: Range = r === "24h" || r === "30d" ? r : "7d";
  return { range, since: new Date(Date.now() - RANGE_MS[range]).toISOString() };
}

/** IPv4 or IPv6, nothing else (it ends up in a database row and a block list). */
export const IP_RE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-fA-F:]{2,39}(?:%\w+)?)$/;

export async function fetchEvents(since: string, ip?: string, limit = 3000): Promise<EventRow[]> {
  const client = db();
  if (!client) return [];
  let q = client.from("security_events").select("*").gte("created_at", since).order("created_at", { ascending: false }).limit(limit);
  if (ip) q = q.eq("ip", ip);
  const { data } = await q;
  return (data ?? []) as EventRow[];
}

export interface BanRow {
  ip: string;
  reason: string | null;
  created_at: string;
  expires_at: string | null;
}

export async function fetchBans(): Promise<BanRow[]> {
  const client = db();
  if (!client) return [];
  const { data } = await client.from("banned_ips").select("*").order("created_at", { ascending: false }).limit(500);
  const now = new Date().toISOString();
  return ((data ?? []) as BanRow[]).filter((b) => !b.expires_at || b.expires_at > now);
}
