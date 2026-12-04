import type { Metadata } from "next";
import { AdminApp } from "@/components/admin/AdminApp";

/** Hidden admin page: strangers see the normal 404 page (see AdminApp). */
export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false, nocache: true },
};

export default function ControlRoomPage() {
  return <AdminApp />;
}
