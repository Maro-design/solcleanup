"use client";

/**
 * Sign In With Solana, once per wallet, right after it connects: a free message
 * signature that proves the wallet is yours, so the first thing a wallet is
 * asked to sign here is a message, not a transaction.
 *
 *  - Optional. Declining changes nothing: scanning and closing work the same.
 *  - Uses the wallet's standard SIWS prompt when it has one (the wallet checks
 *    the domain itself), otherwise a plain domain-bound signMessage.
 *  - Wallets that can do neither are skipped silently.
 *  - Nothing is sent to a server; this browser only remembers that the
 *    question was asked, so it isn't asked again.
 */
import { useWallet } from "@solana/wallet-adapter-react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SIGN_IN_STATEMENT, signInMessage } from "@/lib/config";

const KEY = (wallet: string) => `solcleanup-siws:${wallet}`;

const store = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* storage blocked: we may ask again next visit, which is harmless */
    }
  },
};

function nonce(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 16);
}

type Status = "idle" | "asking" | "signed";

export function WalletSignIn() {
  const { publicKey, connected, signIn, signMessage } = useWallet();
  const [status, setStatus] = useState<Status>("idle");
  const asked = useRef<string | null>(null);

  useEffect(() => {
    if (!connected || !publicKey) return;
    const address = publicKey.toBase58();
    if (asked.current === address || store.get(KEY(address))) return;
    if (!signIn && !signMessage) return; // no message signing: skip silently
    asked.current = address;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setStatus("asking");
      const domain = window.location.host;
      const issuedAt = new Date().toISOString();
      try {
        if (signIn) {
          await signIn({
            domain,
            address,
            statement: SIGN_IN_STATEMENT,
            uri: window.location.origin,
            version: "1",
            chainId: "mainnet",
            nonce: nonce(),
            issuedAt,
          });
        } else if (signMessage) {
          await signMessage(new TextEncoder().encode(signInMessage(domain, address, nonce(), issuedAt)));
        }
        store.set(KEY(address), `signed:${issuedAt}`);
        if (!cancelled) {
          setStatus("signed");
          window.setTimeout(() => setStatus("idle"), 2400);
        }
      } catch {
        // Declined, or the wallet couldn't do it. Either way: optional, move on.
        store.set(KEY(address), `skipped:${issuedAt}`);
        if (!cancelled) setStatus("idle");
      }
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [connected, publicKey, signIn, signMessage]);

  return (
    <AnimatePresence>
      {status !== "idle" && (
        <motion.div
          key={status}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-x-4 top-20 z-50 mx-auto flex max-w-[440px] items-start gap-3 rounded-2xl border border-line bg-raised px-4 py-3 text-left shadow-[0_24px_48px_-16px_rgb(var(--shadow-ink)/0.35)]"
        >
          {status === "asking" ? (
            <>
              <ShieldCheck size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
              <p className="text-14 text-mid">
                <span className="text-hi">Your wallet is asking you to sign a message.</span> It only proves this wallet is yours. It
                moves no funds, costs nothing, and is optional: declining changes nothing.
              </p>
            </>
          ) : (
            <>
              <Check size={18} strokeWidth={2} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
              <p className="text-14 text-hi">Signed in. No funds moved.</p>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
