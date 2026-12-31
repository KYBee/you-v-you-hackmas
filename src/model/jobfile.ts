// A model job is handed to scripts/run-job.mjs as a file. The file holds the
// tasks and the note, so its folder is removed after every run: answered,
// failed, refused or thrown.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function withJobFile<T>(job: string, run: (path: string) => T | Promise<T>, prefix = "job-", base = tmpdir()): Promise<T> {
  const dir = mkdtempSync(join(base, prefix));
  try {
    const path = join(dir, "job.json");
    writeFileSync(path, job);
    return await run(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
