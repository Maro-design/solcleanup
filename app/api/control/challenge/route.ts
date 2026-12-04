import { adminEnabled, adminJson, createChallenge, notFound } from "@/lib/server/adminAuth";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  if (!adminEnabled()) return notFound();
  return adminJson(createChallenge(req));
}
