/**
 * SOUL B1: In-process Echo store backed by shared/echoes.ts pure rules.
 * Skips guests (no accountId), enforces 14-day TTL expiry, caps Last Pack value at 180,
 * and caps returned echoes per floor to ECHO_MAX_PER_FLOOR (2).
 */

import { ECHO_MAX_PER_FLOOR, capEchoLootValue, pruneEchoes, type EchoRecord } from "@stratum/shared";

const MAX_ECHOES_PER_ACCOUNT = 24;

export class EchoStore {
  private readonly byAccount = new Map<string, EchoRecord[]>();

  recordDeath(accountId: string | undefined, entry: EchoRecord, nowMs = Date.now()): EchoRecord | null {
    if (!accountId) return null; // guests never persist echoes
    const clean: EchoRecord = {
      ...entry,
      value: entry.value !== undefined ? capEchoLootValue(entry.value) : undefined,
    };
    const existing = pruneEchoes(this.byAccount.get(accountId) ?? [], nowMs);
    existing.unshift(clean);
    this.byAccount.set(accountId, existing.slice(0, MAX_ECHOES_PER_ACCOUNT));
    return clean;
  }

  forFloor(accountId: string | undefined, floor: number, nowMs = Date.now()): EchoRecord[] {
    if (!accountId) return [];
    const alive = pruneEchoes(this.byAccount.get(accountId) ?? [], nowMs);
    this.byAccount.set(accountId, alive);
    return alive.filter((e) => e.floor === floor).slice(0, ECHO_MAX_PER_FLOOR);
  }

  all(accountId: string | undefined, nowMs = Date.now()): EchoRecord[] {
    if (!accountId) return [];
    const alive = pruneEchoes(this.byAccount.get(accountId) ?? [], nowMs);
    this.byAccount.set(accountId, alive);
    return alive;
  }
}
