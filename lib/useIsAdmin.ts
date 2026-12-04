"use client";

/**
 * True when the connected wallet is an admin, so the nav can show the Admin
 * tab. Asks the server about this one wallet only; the answer is cached for
 * the tab session so it isn't asked on every page.
 */
import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useState } from "react";

export function useIsAdmin(): boolean {
  const { publicKey } = useWallet();
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (!publicKey) {
      setAdmin(false);
      return;
    }
    const wallet = publicKey.toBase58();
    const key = `sc_admin_check:${wallet}`;
    try {
      const cached = sessionStorage.getItem(key);
      if (cached !== null) {
        setAdmin(cached === "1");
        return;
      }
    } catch {
      /* storage blocked */
    }
    let alive = true;
    fetch("/api/control/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ admin?: boolean }>) : { admin: false }))
      .then((b) => {
        if (!alive) return;
        setAdmin(b.admin === true);
        try {
          sessionStorage.setItem(key, b.admin === true ? "1" : "0");
        } catch {
          /* storage blocked */
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [publicKey]);
  return admin;
}
