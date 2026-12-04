/**
 * POST { wallet } → { admin: boolean }
 * Lets the nav show the Admin tab only to an admin wallet. It answers for the
 * one wallet asked about and never lists who the admins are.
 */
import { adminEnabled, adminJson, adminWallets } from "@/lib/server/adminAuth";
import { LIMITS, rateLimit } from "@/lib/server/rateLimit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const limited = await rateLimit(req, LIMITS.adminCheck);
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { wallet?: unknown } | null;
  const wallet = typeof body?.wallet === "string" ? body.wallet.trim() : "";
  return adminJson({ admin: adminEnabled() && wallet.length > 0 && adminWallets().has(wallet) });
}
