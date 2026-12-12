import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { ZombieResult } from '@game/shared';

/** A finished run. Only the squad's public display names belong on the board. */
export interface SurvivalRecord extends ZombieResult {
  names: string[];
  /** Milliseconds since the epoch, set by the server. */
  finishedAt: number;
}

/** Private write input. A guest has no account, and a room alias never enters the record. */
export interface SurvivalFinish extends ZombieResult {
  accounts: (string | null)[];
  finishedAt: number;
}

/** Storage and display fallback. Only account-aware stores can resolve a current username. */
export function anonymousRecord({ wave, kills, players, finishedAt, accounts }: SurvivalFinish): SurvivalRecord {
  return { wave, kills, players, finishedAt, names: accounts.map((id) => id ? 'Former player' : 'Guest') };
}

export interface SurvivalRecords {
  top(): Promise<SurvivalRecord[]>;
  save(record: SurvivalFinish): Promise<void>;
}

export const SURVIVAL_RECORD_LIMIT = 10;

// Stable sort preserves arrival order if two rooms finish with the same score in the same millisecond.
function best<T extends SurvivalRecord>(rows: T[]): T[] {
  return rows.sort((a, b) => b.wave - a.wave || b.kills - a.kills || a.finishedAt - b.finishedAt).slice(0, SURVIVAL_RECORD_LIMIT);
}

export class MemorySurvivalRecords implements SurvivalRecords {
  private rows: (SurvivalRecord & { accounts: (string | null)[] })[] = [];

  constructor(private readonly username: (id: string) => string | null | undefined = () => null) {}

  async top(): Promise<SurvivalRecord[]> {
    return this.rows.map(({ accounts, names, ...run }) => ({
      ...run, names: accounts.map((id, i) => (id && this.username(id)) ?? names[i]!),
    }));
  }

  async save(record: SurvivalFinish): Promise<void> {
    const accounts = record.accounts.map((id) => id && this.username(id) ? id : null);
    this.rows = best([...this.rows, { ...anonymousRecord(record), accounts }]);
  }

  forgetAccount(id: string): void {
    for (const row of this.rows) row.accounts = row.accounts.map((account) => account === id ? null : account);
  }
}

/** Single-server fallback. All rooms share one writer. A reader sees a complete old or new board. */
export class FileSurvivalRecords implements SurvivalRecords {
  private pending = Promise.resolve();

  constructor(private readonly file: string) {}

  async top(): Promise<SurvivalRecord[]> {
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    // Refuse to silently replace a damaged board on the next save.
    const rows: SurvivalRecord[] = JSON.parse(text);
    if (!Array.isArray(rows) || !rows.every((r) => r && Number.isInteger(r.wave) && Number.isInteger(r.kills)
      && Number.isInteger(r.players) && Number.isSafeInteger(r.finishedAt)
      && Array.isArray(r.names) && r.names.every((n) => typeof n === 'string'))) {
      throw new Error('Invalid Zombie Survival records');
    }
    return best(rows);
  }

  async save(record: SurvivalFinish): Promise<void> {
    const run = anonymousRecord(record);
    const write = this.pending.then(async () => {
      const rows = best([...(await this.top()), run]);
      if (!rows.includes(run)) return;
      await mkdir(dirname(this.file), { recursive: true });
      const temp = `${this.file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temp, JSON.stringify(rows), { flag: 'wx', mode: 0o600 });
        await rename(temp, this.file);
      } catch (error) {
        await unlink(temp).catch(() => {});
        throw error;
      }
    });
    // Report failure to the caller, but keep the queue usable for the next room.
    this.pending = write.catch(() => {});
    return write;
  }
}
