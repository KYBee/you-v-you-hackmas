// Using one road (brief §4-2): fork from the clean checkpoint, check it,
// narrow its internet, and always delete it afterwards and confirm it is gone.

import { Sprites, type SpriteInfo } from "../sprites/api.ts";

export const SOURCE = "court-main";
export const CHECKPOINT = "road-base";
export const MODEL_HOSTS = ["api.anthropic.com"];
export const ROAD_SPEND_CENTS = 50;

export type Log = (step: string, detail?: unknown) => void;

export interface GateCheck {
  ok: boolean;
  problems: string[];
}

/** No automations, none of our services, private URL, no labels. */
export async function checkRoad(api: Sprites, name: string): Promise<GateCheck> {
  const problems: string[] = [];
  const info = await api.get(name);
  if (!info) return { ok: false, problems: ["sprite not found after fork"] };
  if (info.url_settings?.auth !== "sprite") problems.push(`url auth is ${info.url_settings?.auth}`);
  const labels = Array.isArray(info.labels) ? info.labels : Object.keys(info.labels ?? {});
  if (labels.length > 0) problems.push(`labels: ${labels.join(",")}`);
  const autos = await api.automations(name);
  if (autos.length > 0) problems.push(`${autos.length} automation(s)`);
  const services = await api.services(name);
  for (const [svc, s] of Array.isArray(services) ? services.map((x: any) => [String(x.name ?? "?"), x] as const) : Object.entries(services ?? {})) {
    // The image's default "http" endpoint has no process; anything with a process is ours.
    if (s.process && (s.process.argv?.length || s.process.shell)) problems.push(`service ${svc} runs a process`);
    if (s.exposure === "public") problems.push(`service ${svc} is public`);
  }
  return { ok: problems.length === 0, problems };
}

export async function narrowInternet(api: Sprites, name: string): Promise<void> {
  await api.setPolicy(
    name,
    MODEL_HOSTS.map((domain) => ({ domain, action: "allow" as const })),
  );
}

/** Retries while the sprite cold-restarts after its first network rule. */
export async function execWhenReady(
  api: Sprites,
  name: string,
  req: Parameters<Sprites["exec"]>[1],
  tries = 6,
): ReturnType<Sprites["exec"]> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await api.exec(name, req);
    } catch (e) {
      last = e;
      await sleep(5000);
    }
  }
  throw last;
}

/** Deletes and waits until the list (seen with this token) no longer has it. */
export async function destroyAndConfirm(api: Sprites, name: string, log: Log): Promise<boolean> {
  await api.destroy(name);
  for (let i = 0; i < 10; i++) {
    const listed = (await api.list(name)).some((s: SpriteInfo) => s.name === name);
    const got = await api.get(name);
    if (!listed && !got) {
      log("deleted", { name, checks: i + 1 });
      return true;
    }
    await sleep(i < 3 ? 3000 : 12_000);
  }
  log("delete-unconfirmed", { name });
  return false;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
