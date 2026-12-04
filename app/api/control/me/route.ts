import { adminJson, notFound, sessionWallet } from "@/lib/server/adminAuth";

export const dynamic = "force-dynamic";

/** The signed-in admin's wallet; a plain 404 for everyone else. */
export function GET(req: Request) {
  const wallet = sessionWallet(req);
  return wallet ? adminJson({ wallet }) : notFound();
}
