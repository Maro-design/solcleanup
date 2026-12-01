import type { AccountStatus } from "@/lib/scan";

const styles: Record<AccountStatus, { label: string; dot: string; text: string }> = {
  empty: { label: "Empty", dot: "bg-hi", text: "text-hi" },
  dust: { label: "Burn", dot: "bg-warn", text: "text-hi" },
  protected: { label: "Protected", dot: "bg-low", text: "text-mid" },
};

/** Burnable tokens read "Burn" whatever kept them out of the default; only accounts nobody can close read "Can't close". */
export function StatusBadge({ status, frozen = false, closable = true }: { status: AccountStatus; frozen?: boolean; closable?: boolean }) {
  const s = frozen
    ? { label: "Frozen", dot: "bg-frozen", text: "text-frozen" }
    : status === "protected"
      ? closable
        ? styles.dust
        : { label: "Can't close", dot: "bg-low", text: "text-mid" }
      : styles[status];
  return (
    <span className={`inline-flex items-center gap-2 text-12 ${s.text}`}>
      <span className={`size-1.5 rounded-full ${s.dot}`} aria-hidden />
      {s.label}
    </span>
  );
}
