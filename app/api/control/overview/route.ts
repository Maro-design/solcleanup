import { adminJson, requireAdmin } from "@/lib/server/adminAuth";
import { fetchBans, rangeFrom } from "@/lib/server/adminData";
import { db } from "@/lib/server/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = requireAdmin(req);
  if ("response" in auth) return auth.response;
  const client = db();
  if (!client) return adminJson({ error: "Database not configured" }, 503);
  const { range, since } = rangeFrom(req);
  const [points, breakdown, events, bans] = await Promise.all([
    client.rpc("admin_visit_points", { p_since: since }),
    client.rpc("admin_visit_breakdown", { p_since: since }),
    client.from("security_events").select("id", { count: "exact", head: true }).gte("created_at", since),
    fetchBans(),
  ]);
  type Point = { country_code: string | null; country: string | null; city: string | null; lat: number | null; lon: number | null; visits: number };
  const rows = (points.data ?? []) as Point[];
  const countries = new Map<string, { code: string; name: string; visits: number }>();
  for (const p of rows) {
    const code = p.country_code ?? "??";
    const c = countries.get(code) ?? { code, name: p.country ?? "Unknown", visits: 0 };
    c.visits += Number(p.visits);
    countries.set(code, c);
  }
  const b = (breakdown.data ?? { total: 0, pages: [], days: [] }) as {
    total: number;
    pages: { path: string; visits: number }[];
    days: { day: string; visits: number }[];
  };
  return adminJson({
    range,
    visits: Number(b.total),
    pages: b.pages,
    days: b.days,
    points: rows
      .filter((p) => p.lat !== null && p.lon !== null)
      .map((p) => ({ lat: p.lat, lon: p.lon, city: p.city, country: p.country, code: p.country_code, visits: Number(p.visits) })),
    countries: [...countries.values()].sort((x, y) => y.visits - x.visits),
    securityEvents: events.count ?? 0,
    bans: bans.length,
  });
}
