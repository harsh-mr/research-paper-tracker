/**
 * Serves a JSON file committed to GitHub (`data/*.json` on `main`) from a Pages Function.
 *
 * - The upstream fetch uses Cloudflare's edge cache, so raw.githubusercontent.com is hit
 *   at most once per 5 minutes per colo instead of on every request.
 * - Every good copy is also kept in the Cache API as a "last good" snapshot. When GitHub
 *   is slow or down, that snapshot is served instead of an empty payload.
 * - With no snapshot either, the response is a 503 (not an empty 200), so clients can
 *   tell an outage apart from "no decks today" and keep what they already have.
 */
export interface EdgeJsonOptions {
  rawUrl: string;
  /** Stable name for the last-good snapshot, e.g. "daily-decks". */
  snapshotName: string;
  /** Body sent with the 503 when nothing usable is available. */
  emptyPayload: string;
  /** True when the parsed payload has real content worth serving and snapshotting. */
  isUsable: (data: unknown) => boolean;
  /** Optional edge transform (e.g. pagination/filtering) applied after snapshotting the full payload. */
  transform?: (data: unknown) => unknown;
  timeoutMs?: number;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface LoadedGithubJson<T> {
  data: T;
  rawBody: string;
  stale: boolean;
}

export const FRESH_TTL_SECONDS = 300;
const SNAPSHOT_TTL_SECONDS = 7 * 24 * 60 * 60;
const SNAPSHOT_CACHE = 'quanta-last-good-json';
const SNAPSHOT_ORIGIN = 'https://quantafeed.com/__last-good/';

export function jsonHeaders(cacheControl: string, extra: Record<string, string> = {}): Headers {
  return new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': cacheControl,
    ...extra,
  });
}

async function openSnapshotCache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(SNAPSHOT_CACHE);
  } catch {
    return null;
  }
}

async function readSnapshot(name: string): Promise<string | null> {
  const cache = await openSnapshotCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(new Request(`${SNAPSHOT_ORIGIN}${name}.json`));
    return hit ? await hit.text() : null;
  } catch {
    return null;
  }
}

async function writeSnapshot(name: string, body: string): Promise<void> {
  const cache = await openSnapshotCache();
  if (!cache) return;
  try {
    await cache.put(
      new Request(`${SNAPSHOT_ORIGIN}${name}.json`),
      new Response(body, { headers: jsonHeaders(`public, max-age=${SNAPSHOT_TTL_SECONDS}`) }),
    );
  } catch {
    // Snapshot is best-effort.
  }
}

export async function loadGithubJson<T>(
  options: EdgeJsonOptions,
): Promise<LoadedGithubJson<T> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8_000);

  try {
    const init = {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': 'QuantaFeed/1.0 (+https://quantafeed.com)',
        Accept: 'application/json',
      },
      // Cloudflare edge cache; ignored outside Workers.
      cf: { cacheTtl: FRESH_TTL_SECONDS, cacheEverything: true },
    } as RequestInit;
    const upstream = await fetch(options.rawUrl, init);
    if (upstream.ok) {
      const body = await upstream.text();
      const parsed: unknown = JSON.parse(body);
      if (options.isUsable(parsed)) {
        const save = writeSnapshot(options.snapshotName, body);
        if (options.waitUntil) options.waitUntil(save);
        else await save;
        return { data: parsed as T, rawBody: body, stale: false };
      }
    }
  } catch {
    // Fall through to the snapshot.
  } finally {
    clearTimeout(timer);
  }

  const snapshot = await readSnapshot(options.snapshotName);
  if (snapshot) {
    try {
      const parsed: unknown = JSON.parse(snapshot);
      if (options.isUsable(parsed)) {
        return { data: parsed as T, rawBody: snapshot, stale: true };
      }
    } catch {
      // Ignore corrupt snapshot.
    }
  }

  return null;
}

export async function serveGithubJson(options: EdgeJsonOptions): Promise<Response> {
  const loaded = await loadGithubJson<unknown>(options);
  if (loaded) {
    let outBody = loaded.rawBody;
    if (options.transform) {
      try {
        outBody = JSON.stringify(options.transform(loaded.data));
      } catch {
        outBody = loaded.rawBody;
      }
    }
    return new Response(outBody, {
      status: 200,
      headers: loaded.stale
        ? jsonHeaders('public, max-age=60', { 'x-quanta-stale': '1' })
        : jsonHeaders(`public, max-age=${FRESH_TTL_SECONDS}`),
    });
  }

  return new Response(options.emptyPayload, {
    status: 503,
    headers: jsonHeaders('no-store', { 'retry-after': '60' }),
  });
}
