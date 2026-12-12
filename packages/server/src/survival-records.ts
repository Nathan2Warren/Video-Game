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

export interface SurvivalRecords {
  top(): Promise<SurvivalRecord[]>;
  save(record: SurvivalRecord): Promise<void>;
}

export const SURVIVAL_RECORD_LIMIT = 10;

// Stable sort preserves arrival order if two rooms finish with the same score in the same millisecond.
function best(rows: SurvivalRecord[]): SurvivalRecord[] {
  return rows.sort((a, b) => b.wave - a.wave || b.kills - a.kills || a.finishedAt - b.finishedAt).slice(0, SURVIVAL_RECORD_LIMIT);
}

export class MemorySurvivalRecords implements SurvivalRecords {
  private rows: SurvivalRecord[] = [];

  async top(): Promise<SurvivalRecord[]> {
    return structuredClone(this.rows);
  }

  async save(record: SurvivalRecord): Promise<void> {
    this.rows = best([...this.rows, structuredClone(record)]);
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

  async save(record: SurvivalRecord): Promise<void> {
    const run = structuredClone(record);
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
