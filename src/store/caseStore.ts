// One case = one folder of JSON files (brief §6). Files are written once,
// through a temporary name and a rename, and never changed afterwards.
// A per-case lock keeps a second run from doing anything (brief §4-2).

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export const FORMAT_VERSION = 1;
export const LOCK_TTL_MS = 60 * 60 * 1000;

export interface Stored<T> {
  format: number;
  kind: string;
  savedAt: string;
  data: T;
}

export class CaseStore {
  readonly root: string;
  constructor(root: string) {
    this.root = root;
  }

  dir(caseId: string): string {
    if (!/^\d{4}-\d{2}-\d{2}(\/attempt-\d+)?$/.test(caseId)) throw new Error(`bad case id: ${caseId}`);
    return join(this.root, "cases", caseId);
  }

  /** A record file inside the case folder; names like "02-exhibits" only, so nothing lands outside it. */
  file(caseId: string, name: string): string {
    if (!/^[0-9]{2}-[a-z]+$/.test(name)) throw new Error(`bad record name: ${name}`);
    return join(this.dir(caseId), `${name}.json`);
  }

  has(caseId: string, name: string): boolean {
    return existsSync(this.file(caseId, name));
  }

  read<T>(caseId: string, name: string): Stored<T> | null {
    const p = this.file(caseId, name);
    if (!existsSync(p)) return null;
    return JSON.parse(readFileSync(p, "utf8")) as Stored<T>;
  }

  /** Writes a file once. If it is already there, the stored copy wins and is returned. */
  writeOnce<T>(caseId: string, name: string, kind: string, data: T, validate?: (d: T) => void): Stored<T> {
    const existing = this.read<T>(caseId, name);
    if (existing) return existing;
    validate?.(data);
    const dir = this.dir(caseId);
    mkdirSync(dir, { recursive: true });
    const doc: Stored<T> = { format: FORMAT_VERSION, kind, savedAt: new Date().toISOString(), data };
    const tmp = join(dir, `.${name}.${randomUUID()}.tmp`);
    writeFileSync(tmp, JSON.stringify(doc, null, 2) + "\n", { flag: "wx" });
    const target = this.file(caseId, name);
    if (existsSync(target)) {
      rmSync(tmp);
      return this.read<T>(caseId, name)!;
    }
    renameSync(tmp, target);
    return doc;
  }

  /** Takes the case lock, or returns null if another live run holds it. */
  lock(caseId: string, now = Date.now()): (() => void) | null {
    const dir = this.dir(caseId);
    mkdirSync(dir, { recursive: true });
    const p = join(dir, "run.lock");
    if (existsSync(p) && now - statSync(p).mtimeMs > LOCK_TTL_MS) rmSync(p, { force: true });
    try {
      const fd = openSync(p, "wx");
      writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date(now).toISOString() }));
      closeSync(fd);
    } catch {
      return null;
    }
    return () => rmSync(p, { force: true });
  }
}
