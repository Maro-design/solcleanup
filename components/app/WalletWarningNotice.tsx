"use client";

/**
 * Plain-language notice shown on /app while some wallets flag this domain.
 * Switched off with SHOW_WALLET_WARNING_NOTICE in lib/config. It informs and
 * links to the evidence; it never tells anyone what to click in their wallet.
 */
import { ArrowUpRight, Info, X } from "lucide-react";
import { useEffect, useState } from "react";
import { REPO_URL, SHOW_WALLET_WARNING_NOTICE, WALLET_WARNING_APPEAL_URL } from "@/lib/config";

const KEY = "solcleanup-wallet-notice-dismissed-v1";

export function WalletWarningNotice() {
  // Hidden until mounted, so a dismissed notice never flashes on load.
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!SHOW_WALLET_WARNING_NOTICE) return;
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(KEY) === "1";
    } catch {
      /* storage blocked: show it */
    }
    setShow(!dismissed);
  }, []);

  if (!show) return null;

  const dismiss = () => {
    setShow(false);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* storage blocked */
    }
  };

  const link = "inline-flex items-center gap-1 text-hi underline decoration-line-hover underline-offset-4 hover:decoration-mid";

  return (
    <aside aria-labelledby="wallet-notice-title" className="relative mt-8 flex gap-3 rounded-2xl border border-line bg-raised p-4 pr-12 text-left sm:p-5 sm:pr-14">
      <Info size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-mid" aria-hidden />
      <div className="text-14 text-mid">
        <p id="wallet-notice-title" className="text-hi">
          Some wallets currently show a warning for this site
        </p>
        <p className="mt-1">
          We believe it&apos;s a false positive. SolCleanup deploys no on-chain program and only builds the instructions listed in its
          public code, and an appeal is open with the warning provider. You can read both before deciding.
        </p>
        <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className={link}>
            Source code
            <ArrowUpRight size={14} strokeWidth={1.5} className="text-meta" aria-hidden />
          </a>
          <a href={WALLET_WARNING_APPEAL_URL} target="_blank" rel="noopener noreferrer" className={link}>
            The open appeal
            <ArrowUpRight size={14} strokeWidth={1.5} className="text-meta" aria-hidden />
          </a>
        </p>
      </div>
      <button
        type="button"
        onClick={dismiss}
        className="absolute right-2 top-2 inline-flex size-9 items-center justify-center rounded-lg text-meta hover:bg-overlay hover:text-hi"
        aria-label="Hide this notice"
      >
        <X size={16} strokeWidth={1.75} aria-hidden />
      </button>
    </aside>
  );
}
