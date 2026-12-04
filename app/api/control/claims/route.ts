import { adminJson, requireAdmin } from "@/lib/server/adminAuth";
import { claimStats } from "@/lib/server/claimStats";
import { db } from "@/lib/server/db";

export const dynamic = "force-dynamic";
export const maxDuration = 26;

export async function GET(req: Request) {
  const auth = requireAdmin(req);
  if ("response" in auth) return auth.response;
  const force = new URL(req.url).searchParams.get("refresh") === "1";
  const client = db();
  let reason = "";
  const [stats, referrers] = await Promise.all([
    claimStats(force).catch((e: unknown) => {
      reason = String(e instanceof Error ? e.message : e).slice(0, 120);
      return null;
    }),
    client ? client.rpc("admin_top_referrers", { p_limit: 25 }) : Promise.resolve({ data: [] }),
  ]);
  if (!stats) {
    const refused = /403|401|forbidden|unauthorized/i.test(reason);
    return adminJson(
      {
        error: refused
          ? "Couldn't read the fee wallet's history: the Solana RPC refused the key in RPC_URL. Put your Helius server key (no domain lock) in RPC_URL."
          : `Couldn't read the fee wallet's history right now${reason ? ` (${reason})` : ""}. Try Refresh in a minute.`,
      },
      502,
    );
  }
  return adminJson({ ...stats, referrers: referrers.data ?? [] });
}
