/**
 * pump.fun reward accounts ("user volume accumulators").
 *
 * pump.fun and PumpSwap each create one account per wallet the first time it
 * trades there, paid for by the wallet. It tracks volume, PUMP token
 * incentives and cashback, and holds ~0.00135 SOL of rent. The program's own
 * close_user_volume_accumulator instruction (user = signer) closes it and
 * returns the lamports to the user; pump.fun re-creates it on the next trade.
 *
 * Safety: an account is only closable when nothing is left to claim in it:
 *   - no PUMP incentives pending (needs_claim false, total_unclaimed_tokens 0),
 *   - no volume counted toward the current period (current_sol_volume 0),
 *   - no unclaimed cashback (cashback_earned <= total_cashback_claimed, and the
 *     same for pump.fun's stable cashback),
 *   - PumpSwap only: the accumulator's own wrapped-SOL cashback account is empty.
 * Anything else is shown but can't be selected. Layout and instruction from the
 * official IDLs: github.com/pump-fun/pump-public-docs (idl/pump.json, idl/pump_amm.json).
 */
import { type Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { TOKEN_PROGRAM_ID, WSOL_MINT } from "./config";

export const PUMP_PROGRAM_ID = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
export const PUMP_AMM_PROGRAM_ID = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";

interface PumpProgram {
  id: string;
  label: string;
  /** Bytes the layout below needs (the live accounts are larger; the rest is unused). */
  minLength: number;
  stableCashback: boolean;
  wsolCashbackAccount: boolean;
}

const PROGRAMS: PumpProgram[] = [
  { id: PUMP_PROGRAM_ID, label: "pump.fun", minLength: 106, stableCashback: true, wsolCashbackAccount: false },
  { id: PUMP_AMM_PROGRAM_ID, label: "PumpSwap", minLength: 90, stableCashback: false, wsolCashbackAccount: true },
];

/** Anchor discriminators from the IDLs. */
const ACCUMULATOR_DISCRIMINATOR = Buffer.from([86, 255, 112, 14, 102, 53, 154, 250]);
const CLOSE_DISCRIMINATOR = Buffer.from([249, 69, 164, 218, 150, 103, 84, 138]);

export interface PumpRewardInfo {
  programId: string;
  /** "pump.fun" or "PumpSwap". */
  label: string;
}

export interface PumpRewardAccount {
  address: string;
  lamports: number;
  info: PumpRewardInfo;
  /** Why it can't be closed; empty when it can. */
  reasons: string[];
}

const accumulatorAddress = (owner: PublicKey, programId: string) =>
  PublicKey.findProgramAddressSync([Buffer.from("user_volume_accumulator"), owner.toBuffer()], new PublicKey(programId))[0];

const eventAuthority = (programId: string) =>
  PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], new PublicKey(programId))[0];

const wsolCashbackAddress = (accumulator: PublicKey) =>
  getAssociatedTokenAddressSync(new PublicKey(WSOL_MINT), accumulator, true, new PublicKey(TOKEN_PROGRAM_ID));

/**
 * Reasons this accumulator must not be closed (empty array = safe to close).
 * `wsolCashback` is the raw balance of PumpSwap's cashback token account
 * (0 or null when it doesn't exist).
 */
export function pumpCloseBlockers(
  data: Buffer,
  accountOwner: string,
  owner: PublicKey,
  program: PumpProgram,
  wsolCashback: bigint | null,
): string[] {
  if (accountOwner !== program.id) return ["Not a pump.fun account"];
  if (data.length < program.minLength || !data.subarray(0, 8).equals(ACCUMULATOR_DISCRIMINATOR)) return ["Unrecognised pump.fun account"];
  if (!new PublicKey(data.subarray(8, 40)).equals(owner)) return ["Belongs to another wallet"];
  const u64 = (o: number) => data.readBigUInt64LE(o);
  const reasons: string[] = [];
  if (data[40] !== 0 || u64(41) !== BigInt(0)) reasons.push(`Unclaimed PUMP rewards: claim them on ${program.label} first`);
  if (u64(57) !== BigInt(0)) reasons.push(`Trading volume still counting toward ${program.label} rewards`);
  if (u64(74) > u64(82)) reasons.push(`Unclaimed cashback: claim it on ${program.label} first`);
  if (program.stableCashback && u64(90) > u64(98)) reasons.push(`Unclaimed cashback: claim it on ${program.label} first`);
  if (program.wsolCashbackAccount && wsolCashback !== null && wsolCashback > BigInt(0)) {
    reasons.push(`Unclaimed cashback: claim it on ${program.label} first`);
  }
  return [...new Set(reasons)];
}

/** Read the wallet's pump.fun and PumpSwap reward accounts, if any. */
export async function fetchPumpRewards(connection: Connection, owner: PublicKey): Promise<PumpRewardAccount[]> {
  const pdas = PROGRAMS.map((p) => accumulatorAddress(owner, p.id));
  const ammIndex = PROGRAMS.findIndex((p) => p.wsolCashbackAccount);
  const wsolAccount = wsolCashbackAddress(pdas[ammIndex]!);
  const infos = await connection.getMultipleAccountsInfo([...pdas, wsolAccount], "confirmed");
  const wsolInfo = infos[PROGRAMS.length];
  // SPL token account: amount is a u64 at offset 64.
  const wsolBalance = wsolInfo && wsolInfo.data.length >= 72 ? wsolInfo.data.readBigUInt64LE(64) : null;

  const out: PumpRewardAccount[] = [];
  PROGRAMS.forEach((program, i) => {
    const info = infos[i];
    if (!info) return;
    out.push({
      address: pdas[i]!.toBase58(),
      lamports: info.lamports,
      info: { programId: program.id, label: program.label },
      reasons: pumpCloseBlockers(Buffer.from(info.data), info.owner.toBase58(), owner, program, wsolBalance),
    });
  });
  return out;
}

/**
 * Re-check, right before signing, that each selected reward account can still
 * be closed. Returns a reason per account that no longer can.
 */
export async function recheckPumpRewards(connection: Connection, owner: PublicKey, addresses: string[]): Promise<Map<string, string>> {
  const problems = new Map<string, string>();
  if (addresses.length === 0) return problems;
  const fresh = await fetchPumpRewards(connection, owner);
  for (const address of addresses) {
    const now = fresh.find((f) => f.address === address);
    if (!now) problems.set(address, "Account no longer exists (already closed?)");
    else if (now.reasons.length > 0) problems.set(address, now.reasons[0]!);
  }
  return problems;
}

/** pump.fun's close_user_volume_accumulator: closes the account, lamports to the user. */
export function createClosePumpRewardsInstruction(owner: PublicKey, address: string, info: PumpRewardInfo): TransactionInstruction {
  const program = PROGRAMS.find((p) => p.id === info.programId);
  if (!program) throw new Error("Unknown pump.fun program");
  const accumulator = accumulatorAddress(owner, program.id);
  if (accumulator.toBase58() !== address) throw new Error("pump.fun account does not belong to this wallet");
  const programId = new PublicKey(program.id);
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: accumulator, isSigner: false, isWritable: true },
      { pubkey: eventAuthority(program.id), isSigner: false, isWritable: false },
      { pubkey: programId, isSigner: false, isWritable: false },
    ],
    data: CLOSE_DISCRIMINATOR,
  });
}
