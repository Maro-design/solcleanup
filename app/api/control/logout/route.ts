import { ADMIN_COOKIE, adminJson, cookieOptions } from "@/lib/server/adminAuth";

export const dynamic = "force-dynamic";

export function POST() {
  const res = adminJson({ ok: true });
  res.cookies.set(ADMIN_COOKIE, "", cookieOptions(0));
  return res;
}
