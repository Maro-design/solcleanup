/**
 * Claim statistics for the admin dashboard, read from the chain on demand:
 * every successful SolCleanup transaction pays the fee wallet, so its public
 * history lists every claim. Nothing here is stored in the database (claimer
 * wallets are never stored); results are cached in memory for a few minutes.
 */
import { Connection, PublicKey, type ParsedTransactionWithMeta, type ParsedInstruction, type PartiallyDecodedInstruction } from "@solana/web3.js";
import { FEE_WALLET, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@/lib/config";
import { PUMP_AMM_PROGRAM_ID, PUMP_PROGRAM_ID } from "@/lib/pump";
import { serverRpcUrl } from "./db";

const METADATA_PROGRAM = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s";
const BUBBLEGUM_PROGRAM = "BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY";
const CLEANUP_PROGRAMS = new Set([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, PUMP_PROGRAM_ID, PUMP_AMM_PROGRAM_ID, METADATA_PROGRAM, BUBBLEGUM_PROGRAM]);

const MAX_SIGNATURES = 1500;
const CACHE_MS = 3 * 60 * 1000;
/** Stay well inside the host's function time limit; return what's done so far. */
const TIME_BUDGET_MS = 7000;

export interface Claim {
  signature: string;
  wallet: string;
  time: number;
  /** SOL the wallet ended up with (after every fee). */
  netLamports: number;
  feeLamports: number;
  referralLamports: number;
}

export interface ClaimStats {
  totals: { claims: number; wallets: number; netLamports: number; feeLamports: number; referralLamports: number };
  top: { wallet: string; claims: number; netLamports: number; feeLamports: number; last: number }[];
  days: { day: string; claims: number; netLamports: number }[];
  recent: Claim[];
  analysed: number;
  partial: boolean;
  updatedAt: number;
}

type Ix = ParsedInstruction | PartiallyDecodedInstruction;

/** Parsed claims by signature: a transaction never changes once confirmed. */
const seen = new Map<string, Claim | null>();
let cached: ClaimStats | null = null;
let running: Promise<ClaimStats> | null = null;

export function toClaim(signature: string, tx: ParsedTransactionWithMeta): Claim | null {
  if (!tx.meta || tx.meta.err || !tx.blockTime) return null;
  const keys = tx.transaction.message.accountKeys;
  const payer = keys[0]?.pubkey.toBase58();
  if (!payer || payer === FEE_WALLET) return null;
  const ixs = tx.transaction.message.instructions as Ix[];
  if (!ixs.some((ix) => CLEANUP_PROGRAMS.has(ix.programId.toBase58()))) return null;
  let fee = 0;
  let referral = 0;
  for (const ix of ixs) {
    if (!("parsed" in ix) || ix.program !== "system") continue;
    const p = ix.parsed as { type?: string; info?: { source?: string; destination?: string; lamports?: number } };
    if (p.type !== "transfer" || typeof p.info?.lamports !== "number" || p.info.source !== payer) continue;
    if (p.info.destination === FEE_WALLET) fee += p.info.lamports;
    else referral += p.info.lamports;
  }
  if (fee <= 0) return null;
  return {
    signature,
    wallet: payer,
    time: tx.blockTime * 1000,
    netLamports: (tx.meta.postBalances[0] ?? 0) - (tx.meta.preBalances[0] ?? 0),
    feeLamports: fee,
    referralLamports: referral,
  };
}

async function compute(): Promise<ClaimStats> {
  const started = Date.now();
  const connection = new Connection(serverRpcUrl(), "confirmed");
  const fee = new PublicKey(FEE_WALLET);

  const signatures: string[] = [];
  let before: string | undefined;
  while (signatures.length < MAX_SIGNATURES) {
    const page = await connection.getSignaturesForAddress(fee, { limit: 1000, before }, "confirmed");
    for (const s of page) if (!s.err) signatures.push(s.signature);
    if (page.length < 1000) break;
    before = page.at(-1)?.signature;
    // Stop paging once we reach transactions already analysed.
    if (page.every((s) => seen.has(s.signature))) break;
  }

  const todo = signatures.filter((s) => !seen.has(s));
  // Each request reads up to `size` transactions; `parallel` requests at a time.
  const size = 25;
  const parallel = 4;
  let partial = false;
  for (let i = 0; i < todo.length; i += size * parallel) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      partial = true;
      break;
    }
    const groups = Array.from({ length: parallel }, (_, k) => todo.slice(i + k * size, i + (k + 1) * size)).filter((g) => g.length > 0);
    await Promise.all(
      groups.map(async (group) => {
        try {
          const txs = await connection.getParsedTransactions(group, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
          // Results come back in the same order as the signatures asked for.
          txs.forEach((tx, j) => {
            const sig = group[j];
            if (sig && tx) seen.set(sig, toClaim(sig, tx));
          });
        } catch {
          partial = true; // left unread; the next refresh picks them up
        }
      }),
    );
  }
  if (todo.some((s) => !seen.has(s))) partial = true;

  const claims = signatures.map((s) => seen.get(s)).filter((c): c is Claim => !!c);
  const byWallet = new Map<string, { wallet: string; claims: number; netLamports: number; feeLamports: number; last: number }>();
  const byDay = new Map<string, { day: string; claims: number; netLamports: number }>();
  const totals = { claims: 0, wallets: 0, netLamports: 0, feeLamports: 0, referralLamports: 0 };
  for (const c of claims) {
    totals.claims += 1;
    totals.netLamports += c.netLamports;
    totals.feeLamports += c.feeLamports;
    totals.referralLamports += c.referralLamports;
    const w = byWallet.get(c.wallet) ?? { wallet: c.wallet, claims: 0, netLamports: 0, feeLamports: 0, last: 0 };
    w.claims += 1;
    w.netLamports += c.netLamports;
    w.feeLamports += c.feeLamports;
    w.last = Math.max(w.last, c.time);
    byWallet.set(c.wallet, w);
    const day = new Date(c.time).toISOString().slice(0, 10);
    const d = byDay.get(day) ?? { day, claims: 0, netLamports: 0 };
    d.claims += 1;
    d.netLamports += c.netLamports;
    byDay.set(day, d);
  }
  totals.wallets = byWallet.size;
  return {
    totals,
    top: [...byWallet.values()].sort((a, b) => b.netLamports - a.netLamports).slice(0, 25),
    days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-30),
    recent: claims.slice(0, 12),
    analysed: claims.length,
    partial,
    updatedAt: Date.now(),
  };
}

export async function claimStats(force = false): Promise<ClaimStats> {
  if (!force && cached && Date.now() - cached.updatedAt < CACHE_MS && !cached.partial) return cached;
  running ??= compute()
    .then((s) => (cached = s))
    .finally(() => {
      running = null;
    });
  return running;
}
