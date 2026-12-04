import { adminJson, requireAdmin } from "@/lib/server/adminAuth";
import { fetchBans, fetchEvents, IP_RE } from "@/lib/server/adminData";
import { assess } from "@/lib/server/bot";

export const dynamic = "force-dynamic";

/** The bot's report on one IP over the last 30 days. */
export async function GET(req: Request) {
  const auth = requireAdmin(req);
  if ("response" in auth) return auth.response;
  const ip = (new URL(req.url).searchParams.get("ip") ?? "").trim();
  if (!IP_RE.test(ip)) return adminJson({ error: "That isn't an IP address" }, 400);
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [events, bans] = await Promise.all([fetchEvents(since, ip, 500), fetchBans()]);
  const ban = bans.find((b) => b.ip === ip) ?? null;
  if (events.length === 0) {
    return adminJson({
      ip,
      clean: true,
      verdict: "Nothing suspicious from this IP in the last 30 days.",
      advice: ban ? "It's banned anyway." : "No action needed.",
      ban,
    });
  }
  return adminJson({ ...assess(ip, events, !!ban), clean: false, ban, timeline: events.slice(0, 60) });
}
