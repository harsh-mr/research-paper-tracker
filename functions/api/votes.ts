import { isValidArxivId } from '../../shared/arxivFigures.ts';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = unknown>(): Promise<{ results?: T[] }>;
  run?(): Promise<unknown>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<Array<{ results?: T[] }>>;
}

export interface Env {
  DB?: D1DatabaseLike;
  VOTE_SIGNING_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
}

export interface PagesContextLike {
  request: Request;
  env: Env;
}

interface EngagementRow {
  arxiv_id: string;
  upvotes: number;
  saves: number;
}

interface BucketCountRow {
  cnt: number;
}

interface ActionPayload {
  arxivId?: unknown;
  action?: unknown;
  active?: unknown;
  clientId?: unknown;
  voterToken?: unknown;
  turnstileToken?: unknown;
}

export const MAX_VOTERS_PER_NET_PER_PAPER = 3;

const MAX_MINTS_PER_NET_WINDOW = 10;
const MINT_WINDOW_MS = 10 * 60 * 1000;
const MAX_ISOLATE_MAP_ENTRIES = 5000;

const CANONICAL_ARXIV_RE = /^[a-z0-9.\-/]{4,36}$/;
const SAFE_CLIENT_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;
const TOKEN_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;
const ISSUED_AT_RE = /^\d{1,15}$/;
const HMAC_HEX_RE = /^[0-9a-f]{64}$/i;
const VOTER_COOKIE_NAME = 'qf_voter';
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const isolateVoteBuckets = new Map<string, Set<string>>();
const isolateMintTimestamps = new Map<string, number[]>();
let ephemeralIsolateKey: CryptoKey | null = null;

export function _resetVoteRateLimitersForTest(): void {
  isolateVoteBuckets.clear();
  isolateMintTimestamps.clear();
  ephemeralIsolateKey = null;
}

function normalizeCanonicalArxivId(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/^arxiv:/, '')
    .replace(/v\d+$/, '');
  // Only real arXiv identifiers (YYMM.NNNNN or archive/NNNNNNN) can collect votes.
  return CANONICAL_ARXIV_RE.test(clean) && isValidArxivId(clean) ? clean : '';
}

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!HMAC_HEX_RE.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    out[i / 2] = Number.parseInt(hex.slice(i, i + 2), 16);
  }
  return out;
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(digest);
}

async function hashClientIdentity(rawClientId: string): Promise<string> {
  return sha256Hex(`offprint-v1:${rawClientId}`);
}

async function hashVoterIdentityV2(voterId: string): Promise<string> {
  return sha256Hex(`offprint-v2:${voterId}`);
}

async function importHmacKey(
  secret: string,
  usages: ('sign' | 'verify')[],
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    usages,
  );
}

async function getEphemeralIsolateKey(): Promise<CryptoKey> {
  if (ephemeralIsolateKey) return ephemeralIsolateKey;
  const randomKey = crypto.getRandomValues(new Uint8Array(32));
  ephemeralIsolateKey = await crypto.subtle.importKey(
    'raw',
    randomKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return ephemeralIsolateKey;
}

export async function mintVoterToken(
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string> {
  if (!secret) {
    throw new Error('Signing secret is required');
  }
  const id = crypto.randomUUID();
  const issuedAtSec = Math.floor(nowSec);
  const payload = `qf-voter-v2:${id}:${issuedAtSec}`;
  const key = await importHmacKey(secret, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return `v2.${id}.${issuedAtSec}.${bytesToHex(sig)}`;
}

export async function verifyVoterToken(
  secret: string,
  token: string,
): Promise<{ id: string } | null> {
  if (!secret || typeof token !== 'string') return null;
  const trimmed = token.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) return null;

  const [version, id, issuedAtStr, hmacHex] = parts;
  if (version !== 'v2') return null;
  if (!TOKEN_ID_RE.test(id)) return null;
  if (!ISSUED_AT_RE.test(issuedAtStr)) return null;

  const sigBytes = hexToBytes(hmacHex);
  if (!sigBytes) return null;

  try {
    const key = await importHmacKey(secret, ['verify']);
    const payload = `qf-voter-v2:${id}:${issuedAtStr}`;
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      new TextEncoder().encode(payload),
    );
    return valid ? { id } : null;
  } catch {
    return null;
  }
}

export async function computeDailyNetworkBucket(
  secret: string,
  ip: string,
  utcDay: string,
): Promise<string> {
  const key = await importHmacKey(secret, ['sign']);
  const payload = `qf-net-v1:${utcDay}:${ip}`;
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return bytesToHex(sig).slice(0, 16);
}

async function computeEphemeralNetworkBucket(ip: string, utcDay: string): Promise<string> {
  const key = await getEphemeralIsolateKey();
  const payload = `qf-ephemeral-net-v1:${utcDay}:${ip}`;
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return bytesToHex(sig).slice(0, 16);
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key !== name) continue;
    const rawValue = part.slice(eqIdx + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

function buildVoterCookieHeader(token: string, requestUrl: string): string {
  let isHttps = false;
  try {
    isHttps = new URL(requestUrl).protocol === 'https:';
  } catch {
    isHttps = false;
  }
  const attrs = [
    `${VOTER_COOKIE_NAME}=${token}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/api/votes',
    'Max-Age=31536000',
  ];
  if (isHttps) {
    attrs.push('Secure');
  }
  return attrs.join('; ');
}

function pruneMapIfFull<V>(map: Map<string, V>): void {
  if (map.size < MAX_ISOLATE_MAP_ENTRIES) return;
  const firstKey = map.keys().next().value;
  if (firstKey !== undefined) {
    map.delete(firstKey);
  }
}

function checkAndRecordMintRateLimit(mintKey: string, nowMs = Date.now()): boolean {
  const cutoff = nowMs - MINT_WINDOW_MS;
  const recent = (isolateMintTimestamps.get(mintKey) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= MAX_MINTS_PER_NET_WINDOW) {
    isolateMintTimestamps.set(mintKey, recent);
    return false;
  }
  recent.push(nowMs);
  pruneMapIfFull(isolateMintTimestamps);
  isolateMintTimestamps.set(mintKey, recent);
  return true;
}

async function verifyTurnstileToken(secret: string, token: unknown): Promise<boolean> {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 4096) return false;

  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        secret,
        response: trimmed,
      }).toString(),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: unknown };
    return data?.success === true;
  } catch {
    return false;
  }
}

async function executeStatement(stmt: D1PreparedStatementLike): Promise<void> {
  if (typeof stmt.run === 'function') {
    await stmt.run();
  } else {
    await stmt.all();
  }
}

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

export async function onRequestGet({ request, env }: PagesContextLike): Promise<Response> {
  const incomingUrl = new URL(request.url);
  const mintOnly = incomingUrl.searchParams.get('mint') === '1';
  const signingSecret = env.VOTE_SIGNING_SECRET?.trim() || '';

  let voterToken: string | undefined;
  let setCookieHeader: string | undefined;

  if (signingSecret) {
    const existingCookieToken = readCookie(request, VOTER_COOKIE_NAME);
    const verifiedCookie = existingCookieToken
      ? await verifyVoterToken(signingSecret, existingCookieToken)
      : null;

    if (verifiedCookie && existingCookieToken) {
      voterToken = existingCookieToken;
    } else {
      const clientIp = request.headers.get('CF-Connecting-IP')?.trim() || '';
      if (clientIp) {
        const utcDay = new Date().toISOString().slice(0, 10);
        const netBucket = await computeDailyNetworkBucket(signingSecret, clientIp, utcDay);
        const allowed = checkAndRecordMintRateLimit(`${utcDay}:${netBucket}`);
        if (!allowed) {
          return jsonResponse({ error: 'Too many token requests', code: 'RATE_LIMITED' }, 429);
        }
      }
      voterToken = await mintVoterToken(signingSecret);
    }

    setCookieHeader = buildVoterCookieHeader(voterToken, request.url);
  }

  const cookieHeaders = setCookieHeader ? { 'set-cookie': setCookieHeader } : undefined;

  if (mintOnly) {
    return jsonResponse(
      {
        enabled: Boolean(env.DB),
        ...(voterToken ? { voterToken } : {}),
      },
      200,
      cookieHeaders,
    );
  }

  if (!env.DB) {
    return jsonResponse({ enabled: false, counts: {} });
  }

  try {
    const rawIds = incomingUrl.searchParams.get('ids');
    let rows: EngagementRow[] = [];

    if (rawIds !== null) {
      const validIds = Array.from(
        new Set(
          rawIds
            .split(',')
            .map((part) => normalizeCanonicalArxivId(part))
            .filter(Boolean),
        ),
      ).slice(0, 100);

      if (validIds.length === 0) {
        return jsonResponse(
          {
            enabled: true,
            counts: {},
            ...(voterToken ? { voterToken } : {}),
          },
          200,
          cookieHeaders,
        );
      }

      const placeholders = validIds.map(() => '?').join(', ');
      const result = await env.DB.prepare(
        `SELECT arxiv_id, upvotes, saves FROM paper_engagement WHERE arxiv_id IN (${placeholders})`,
      )
        .bind(...validIds)
        .all<EngagementRow>();
      rows = result.results ?? [];
    } else {
      const result = await env.DB.prepare(
        'SELECT arxiv_id, upvotes, saves FROM paper_engagement ORDER BY (upvotes + saves) DESC LIMIT 100',
      ).all<EngagementRow>();
      rows = result.results ?? [];
    }

    const counts: Record<string, { upvotes: number; saves: number }> = {};
    for (const row of rows) {
      counts[row.arxiv_id] = {
        upvotes: Number(row.upvotes ?? 0),
        saves: Number(row.saves ?? 0),
      };
    }

    return jsonResponse(
      {
        enabled: true,
        counts,
        ...(voterToken ? { voterToken } : {}),
      },
      200,
      cookieHeaders,
    );
  } catch {
    return jsonResponse({ enabled: false, counts: {} });
  }
}

export async function onRequestPost({ request, env }: PagesContextLike): Promise<Response> {
  let rawBody: unknown = null;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return jsonResponse({ error: 'Invalid request body' }, 400);
  }

  const body = rawBody as ActionPayload;
  const canonicalId =
    typeof body.arxivId === 'string' ? normalizeCanonicalArxivId(body.arxivId) : '';
  const action = body.action;
  const active = body.active;

  if (!canonicalId) {
    return jsonResponse({ error: 'Invalid arXiv ID' }, 400);
  }
  if (action !== 'upvote' && action !== 'save') {
    return jsonResponse({ error: 'Invalid action' }, 400);
  }
  if (typeof active !== 'boolean') {
    return jsonResponse({ error: 'Invalid active flag' }, 400);
  }

  if (!env.DB) {
    return jsonResponse({ enabled: false, arxivId: canonicalId, upvotes: 0, saves: 0 });
  }

  const turnstileSecret = env.TURNSTILE_SECRET_KEY?.trim() || '';
  if (turnstileSecret) {
    const turnstileOk = await verifyTurnstileToken(turnstileSecret, body.turnstileToken);
    if (!turnstileOk) {
      return jsonResponse({ error: 'Verification failed' }, 403);
    }
  }

  const signingSecret = env.VOTE_SIGNING_SECRET?.trim() || '';
  const clientIp = request.headers.get('CF-Connecting-IP')?.trim() || '';
  const utcDay = new Date().toISOString().slice(0, 10);

  let clientHash = '';
  let netBucket = '';
  let usePersistedBuckets = false;

  if (signingSecret) {
    const bodyToken = typeof body.voterToken === 'string' ? body.voterToken.trim() : '';
    const cookieToken = readCookie(request, VOTER_COOKIE_NAME) ?? '';

    const verifiedBody = bodyToken ? await verifyVoterToken(signingSecret, bodyToken) : null;
    const verifiedCookie =
      !verifiedBody && cookieToken ? await verifyVoterToken(signingSecret, cookieToken) : null;
    const verified = verifiedBody ?? verifiedCookie;

    if (!verified) {
      return jsonResponse(
        { error: 'Valid voter token required', code: 'TOKEN_REQUIRED' },
        403,
      );
    }

    clientHash = await hashVoterIdentityV2(verified.id);
    if (clientIp) {
      netBucket = await computeDailyNetworkBucket(signingSecret, clientIp, utcDay);
      usePersistedBuckets = true;
    }
  } else {
    const rawClientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
    if (!SAFE_CLIENT_ID_RE.test(rawClientId)) {
      return jsonResponse({ error: 'Valid clientId required' }, 400);
    }
    clientHash = await hashClientIdentity(rawClientId);
    if (clientIp) {
      netBucket = await computeEphemeralNetworkBucket(clientIp, utcDay);
    }
  }

  const bucketKey = netBucket ? `${utcDay}:${netBucket}:${canonicalId}:${action}` : '';
  let reservedBucketSet: Set<string> | null = null;
  let wasAlreadyInIsolateSet = false;

  if (active && bucketKey) {
    const existingSet = isolateVoteBuckets.get(bucketKey);
    if (
      existingSet &&
      !existingSet.has(clientHash) &&
      existingSet.size >= MAX_VOTERS_PER_NET_PER_PAPER
    ) {
      return jsonResponse(
        { error: 'Vote limit reached for this network', code: 'RATE_LIMITED' },
        429,
      );
    }

    if (usePersistedBuckets) {
      try {
        const countRes = await env.DB.prepare(
          `SELECT COUNT(DISTINCT voter_hash) AS cnt
           FROM paper_action_buckets
           WHERE day = ? AND net_bucket = ? AND arxiv_id = ? AND action = ? AND voter_hash != ?`,
        )
          .bind(utcDay, netBucket, canonicalId, action, clientHash)
          .all<BucketCountRow>();
        const existingOtherVoters = Number(countRes.results?.[0]?.cnt ?? 0);
        if (existingOtherVoters >= MAX_VOTERS_PER_NET_PER_PAPER) {
          return jsonResponse(
            { error: 'Vote limit reached for this network', code: 'RATE_LIMITED' },
            429,
          );
        }
      } catch {
        // Pre-migration D1 compatibility: skip bucket table query if table does not exist yet.
      }
    }

    const latestSet = isolateVoteBuckets.get(bucketKey);
    if (
      latestSet &&
      !latestSet.has(clientHash) &&
      latestSet.size >= MAX_VOTERS_PER_NET_PER_PAPER
    ) {
      return jsonResponse(
        { error: 'Vote limit reached for this network', code: 'RATE_LIMITED' },
        429,
      );
    }

    reservedBucketSet = latestSet ?? new Set<string>();
    if (!latestSet) {
      pruneMapIfFull(isolateVoteBuckets);
      isolateVoteBuckets.set(bucketKey, reservedBucketSet);
    }
    wasAlreadyInIsolateSet = reservedBucketSet.has(clientHash);
    reservedBucketSet.add(clientHash);
  }

  try {
    const mutateAction = active
      ? env.DB.prepare(
          'INSERT OR IGNORE INTO paper_actions (arxiv_id, client_hash, action) VALUES (?, ?, ?)',
        ).bind(canonicalId, clientHash, action)
      : env.DB.prepare(
          'DELETE FROM paper_actions WHERE arxiv_id = ? AND client_hash = ? AND action = ?',
        ).bind(canonicalId, clientHash, action);

    const syncAggregate = env.DB.prepare(
      `INSERT INTO paper_engagement (arxiv_id, upvotes, saves, updated_at)
       VALUES (
         ?,
         (SELECT COUNT(*) FROM paper_actions WHERE arxiv_id = ? AND action = 'upvote'),
         (SELECT COUNT(*) FROM paper_actions WHERE arxiv_id = ? AND action = 'save'),
         datetime('now')
       )
       ON CONFLICT(arxiv_id) DO UPDATE SET
         upvotes = excluded.upvotes,
         saves = excluded.saves,
         updated_at = excluded.updated_at`,
    ).bind(canonicalId, canonicalId, canonicalId);

    const readAggregate = env.DB.prepare(
      'SELECT upvotes, saves FROM paper_engagement WHERE arxiv_id = ?',
    ).bind(canonicalId);

    const batchResults = await env.DB.batch([mutateAction, syncAggregate, readAggregate]);
    const selectRes = batchResults[2];
    const row = selectRes?.results?.[0] as { upvotes?: number; saves?: number } | undefined;

    if (!active && bucketKey) {
      isolateVoteBuckets.get(bucketKey)?.delete(clientHash);
    }

    if (usePersistedBuckets && netBucket) {
      try {
        const bucketStmt = active
          ? env.DB.prepare(
              `INSERT OR IGNORE INTO paper_action_buckets (day, net_bucket, arxiv_id, action, voter_hash)
               VALUES (?, ?, ?, ?, ?)`,
            ).bind(utcDay, netBucket, canonicalId, action, clientHash)
          : env.DB.prepare(
              `DELETE FROM paper_action_buckets
               WHERE day = ? AND net_bucket = ? AND arxiv_id = ? AND action = ? AND voter_hash = ?`,
            ).bind(utcDay, netBucket, canonicalId, action, clientHash);
        await executeStatement(bucketStmt);
      } catch {
        // Pre-migration D1 compatibility: skip bucket table write if table does not exist yet.
      }
    }

    return jsonResponse({
      enabled: true,
      arxivId: canonicalId,
      upvotes: Number(row?.upvotes ?? 0),
      saves: Number(row?.saves ?? 0),
    });
  } catch {
    if (reservedBucketSet && !wasAlreadyInIsolateSet) {
      reservedBucketSet.delete(clientHash);
    }
    return jsonResponse({ enabled: false, arxivId: canonicalId, upvotes: 0, saves: 0 });
  }
}
