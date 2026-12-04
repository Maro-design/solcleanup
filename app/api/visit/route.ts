/**
 * Anonymous page-view counter for the admin globe.
 *   POST "/section"  (sent with navigator.sendBeacon)
 *
 * Stores only the page section (first path segment, so never a wallet address
 * from /check/<address>) and the country/city the host reports. No IP, no
 * cookie, no wallet. Browsers asking not to be tracked (GPC/DNT) are skipped
 * on the client.
 */
import { clientIp, geoFromHeaders } from "@/lib/security/detect";
import { db } from "@/lib/server/db";

export const dynamic = "force-dynamic";

const SECTIONS = new Set(["", "app", "check", "docs", "faq", "how-it-works", "learn", "portfolio", "rewards", "safety"]);

/** In-memory cap per instance: page views are cheap, but not free. */
const hits = new Map<string, { start: number; n: number }>();
function allowed(ip: string): boolean {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.start > 60_000) {
    hits.set(ip, { start: now, n: 1 });
    if (hits.size > 10_000) hits.clear();
    return true;
  }
  h.n += 1;
  return h.n <= 30;
}

const noContent = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

export async function POST(req: Request) {
  const client = db();
  if (!client) return noContent();
  if (!allowed(clientIp(req.headers))) return noContent();
  const raw = (await req.text().catch(() => "")).slice(0, 200);
  const section = raw.startsWith("/") ? (raw.split(/[/?#]/)[1] ?? "").toLowerCase() : null;
  if (section === null || !SECTIONS.has(section)) return noContent();
  const geo = geoFromHeaders(req.headers);
  await client
    .rpc("log_page_view", {
      p_path: `/${section}`,
      p_country_code: geo.countryCode,
      p_country: geo.country,
      p_city: geo.city,
      p_lat: geo.lat,
      p_lon: geo.lon,
    })
    .then(
      () => undefined,
      () => undefined,
    );
  return noContent();
}
