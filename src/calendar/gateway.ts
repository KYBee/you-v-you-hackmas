// Reads the Demo calendar through the Sprites connector gateway. The Demo
// calendar is PUBLIC (fictional events); this sprite only sees the gateway URL.

export const CONNECTOR_NAME = "demo-calendar";
export const ICS_PATH = "/basic.ics";

interface GatewayConnection {
  id?: string;
  display_name?: string;
  provider_account_name?: string;
  gateway_base_url?: string;
}

export async function calendarBaseUrl(): Promise<string | null> {
  const list = (await (await fetch("http://sprite.internal/v1/gateway/list", { signal: AbortSignal.timeout(30_000) })).json()) as { connections?: GatewayConnection[] };
  const c = (list.connections ?? []).find(
    (x) => (x.display_name === CONNECTOR_NAME || x.provider_account_name === CONNECTOR_NAME) && x.gateway_base_url,
  );
  return c ? c.gateway_base_url!.replace(/\/$/, "") : null;
}

export async function fetchIcs(): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  let base: string | null;
  try {
    base = await calendarBaseUrl();
  } catch (e) {
    return { ok: false, error: `connector list unreadable: ${String(e).slice(0, 100)}` };
  }
  if (!base) return { ok: false, error: `no connector named ${CONNECTOR_NAME} for this sprite` };
  let res: Response;
  try {
    res = await fetch(`${base}${ICS_PATH}`, { signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    return { ok: false, error: `gateway unreachable: ${String(e).slice(0, 100)}` };
  }
  if (!res.ok) return { ok: false, error: `gateway answered ${res.status}` };
  let text: string;
  try {
    text = await res.text();
  } catch (e) {
    return { ok: false, error: `calendar read stopped: ${String(e).slice(0, 100)}` };
  }
  if (!text.startsWith("BEGIN:VCALENDAR")) return { ok: false, error: "answer is not iCal" };
  return { ok: true, text };
}
