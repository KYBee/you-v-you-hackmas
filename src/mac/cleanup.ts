// Cleanup after a failed or timed-out run deletes only the roads this run named,
// never other Sprites whose names also start with "road-".

export interface CleanupDeps {
  list: () => Promise<string[]>;
  destroy: (name: string) => Promise<unknown>;
  sleep: (ms: number) => Promise<void>;
}

/** Two passes, a minute apart: a fork still in flight at the time limit is caught by the second pass. */
export async function cleanupOwnRoads(names: string[], d: CleanupDeps, passes = 2, gapMs = 60_000): Promise<void> {
  const own = new Set(names);
  for (let pass = 0; pass < passes; pass++) {
    for (const n of await d.list()) if (own.has(n)) await d.destroy(n);
    if (pass < passes - 1) await d.sleep(gapMs);
  }
}
