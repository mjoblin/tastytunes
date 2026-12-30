// Outbound-request log for the diagnostics drawer's Requests console. Every
// external fetch in the main process goes through loggedFetch: one push when
// the request starts (pending) and one when it settles — the renderer upserts
// by id. Bounded ring; no payloads, just method/url/status/timing.
import { webContents } from "electron";
import { NET_RING_SIZE, type NetRequestEntry } from "@shared/model";
import { REPO_URL } from "@shared/ipc";
import { version } from "../../package.json";
import { SERVICES, type ServiceId } from "@shared/services";

/**
 * The identifying User-Agent every external service sees (MusicBrainz
 * declines absent or mismatched ones outright). ONE string (2026-08-16):
 * mb, radio-browser and lrclib each built their own copy — identical by
 * discipline, not by construction.
 */
export const USER_AGENT = `TastyTunes/${version} (${REPO_URL})`;

/** What a request is sent with: to a service beyond the local network, always the app's name
 *  (0.20.0: a caller that forgot it went out as the runtime's own, which ListenBrainz may turn
 *  away unsaid). */
function named(service: ServiceId, init?: RequestInit): RequestInit | undefined {
  if (SERVICES[service].where === "lan") return init;
  const headers = new Headers(init?.headers);
  if (!headers.has("user-agent")) headers.set("user-agent", USER_AGENT);
  return { ...init, headers };
}

let nextId = 1;
const entries: NetRequestEntry[] = [];

/** Query parameters that carry a key or a token: blanked in what the log keeps (0.13.0 round 11,
 *  a fanart.tv key rides its request's URL), so the Requests console and anything copied from it
 *  never show one. */
const SECRET_PARAMS = /^(api_?key|client_?key|key|token|access_token|auth)$/i;

/** A URL as the log keeps it: every key or token parameter's value blanked. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    let changed = false;
    for (const name of [...u.searchParams.keys()])
      if (SECRET_PARAMS.test(name)) {
        u.searchParams.set(name, "REDACTED");
        changed = true;
      }
    return changed ? u.toString() : url;
  } catch {
    return url;
  }
}

function broadcast(entry: NetRequestEntry): void {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send("tt:push", { kind: "netRequest", entry: { ...entry } });
  }
}

export function getNetRequests(): NetRequestEntry[] {
  return entries;
}

/** fetch, with the request visible in the Requests console. Rethrows as fetch does. The service
 *  is one of shared/services' list, so no request goes out unlisted (0.15.0). */
export async function loggedFetch(
  service: ServiceId,
  url: string | URL,
  init?: RequestInit,
): Promise<Response> {
  const entry: NetRequestEntry = {
    id: nextId++,
    at: Date.now(),
    service,
    method: init?.method ?? "GET",
    url: redactUrl(String(url)),
    status: null,
    ms: null,
    error: false,
  };
  entries.push(entry);
  if (entries.length > NET_RING_SIZE) entries.shift();
  broadcast(entry);

  const started = Date.now();
  try {
    const res = await fetch(url, named(service, init));
    entry.status = res.status;
    entry.ms = Date.now() - started;
    broadcast(entry);
    return res;
  } catch (err) {
    entry.error = true;
    entry.ms = Date.now() - started;
    broadcast(entry);
    throw err;
  }
}

/**
 * A request made elsewhere, put in the log as it ends: the update check (electron-updater's,
 * app/updater). The requests console lists every request to the internet (0.16.0 missed it).
 */
export function noteRequest(
  service: ServiceId,
  url: string,
  outcome: { status: number | null; ms: number | null; error: boolean },
  method = "GET",
): void {
  const entry: NetRequestEntry = {
    id: nextId++,
    at: Date.now(),
    service,
    method,
    url: redactUrl(url),
    ...outcome,
  };
  entries.push(entry);
  if (entries.length > NET_RING_SIZE) entries.shift();
  broadcast(entry);
}
