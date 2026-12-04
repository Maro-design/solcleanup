"use client";

/**
 * Counts one anonymous page view per section per tab session, for the admin
 * globe. Sends only the path; the server keeps the section and country/city,
 * never an IP or wallet. Skipped when the browser asks not to be tracked.
 */
import { usePathname } from "next/navigation";
import { useEffect } from "react";

export function VisitBeacon() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname || pathname.startsWith("/control-room")) return;
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.globalPrivacyControl || nav.doNotTrack === "1") return;
    const section = `/${pathname.split("/")[1] ?? ""}`;
    try {
      const key = `sc_seen${section}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      /* storage blocked: still count */
    }
    const body = new Blob([section], { type: "text/plain" });
    if (!nav.sendBeacon?.("/api/visit", body)) {
      void fetch("/api/visit", { method: "POST", body: section, keepalive: true }).catch(() => undefined);
    }
  }, [pathname]);
  return null;
}
