import { adminJson, requireAdmin } from "@/lib/server/adminAuth";
import { fetchBans, fetchEvents, rangeFrom } from "@/lib/server/adminData";
import { assessAll } from "@/lib/server/bot";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = requireAdmin(req);
  if ("response" in auth) return auth.response;
  const { range, since } = rangeFrom(req);
  const [events, bans] = await Promise.all([fetchEvents(since), fetchBans()]);
  const banned = new Set(bans.map((b) => b.ip));
  const assessments = assessAll(events, banned);
  const byKind: Record<string, number> = {};
  for (const e of events) byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
  return adminJson({
    range,
    total: events.length,
    byKind,
    threats: assessments.slice(0, 60),
    attacking: assessments.filter((a) => a.level === "attacking" && !a.banned).length,
    events: events.slice(0, 80),
    bans,
  });
}
