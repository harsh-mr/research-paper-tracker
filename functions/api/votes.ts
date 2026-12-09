import { isValidArxivId } from '../../shared/arxivFigures.ts';

interface Env {
  DB?: D1Database;
}

interface EngagementRow {
  arxiv_id: string;
  upvotes: number;
  saves: number;
}

interface ActionPayload {
  arxivId?: unknown;
  action?: unknown;
  active?: unknown;
  clientId?: unknown;
}

const CANONICAL_ARXIV_RE = /^[a-z0-9.\-/]{4,36}$/;
const SAFE_CLIENT_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;
/** Distinct browser ids from one network that may upvote/save the same paper. */
const MAX_CLIENTS_PER_IP = 5;

function normalizeCanonicalArxivId(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/^arxiv:/, '')
    .replace(/v\d+$/, '');
  // Only real arXiv identifiers (YYMM.NNNNN or archive/NNNNNNN) can collect votes.
  return CANONICAL_ARXIV_RE.test(clean) && isValidArxivId(clean) ? clean : '';
}

function isMissingIpColumn(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /ip_hash/i.test(message);
}

async function hashClientIdentity(rawClientId: string, salt = 'offprint-v1'): Promise<string> {
  const encoded = new TextEncoder().encode(`${salt}:${rawClientId}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ enabled: false, counts: {} });
  }

  try {
    const incomingUrl = new URL(request.url);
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
        return jsonResponse({ enabled: true, counts: {} });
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

    return jsonResponse({ enabled: true, counts });
  } catch {
    return jsonResponse({ enabled: false, counts: {} });
  }
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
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

  try {
    const connectingIp = request.headers.get('CF-Connecting-IP')?.trim() || '';
    const rawClient =
      typeof body.clientId === 'string' && SAFE_CLIENT_ID_RE.test(body.clientId.trim())
        ? body.clientId.trim()
        : connectingIp || 'anonymous';
    const clientHash = await hashClientIdentity(rawClient);
    const ipHash = connectingIp ? await hashClientIdentity(connectingIp, 'offprint-ip-v1') : null;

    // The client id is browser-supplied, so a new one per request would be a new
    // voter. Cap distinct client ids per IP hash for each paper and action.
    const guardedInsert = env.DB.prepare(
      `INSERT OR IGNORE INTO paper_actions (arxiv_id, client_hash, action, ip_hash)
       SELECT ?, ?, ?, ?
       WHERE ? IS NULL OR (
         SELECT COUNT(*) FROM paper_actions
         WHERE arxiv_id = ? AND action = ? AND ip_hash = ? AND client_hash <> ?
       ) < ?`,
    ).bind(
      canonicalId,
      clientHash,
      action,
      ipHash,
      ipHash,
      canonicalId,
      action,
      ipHash,
      clientHash,
      MAX_CLIENTS_PER_IP,
    );
    const legacyInsert = env.DB.prepare(
      'INSERT OR IGNORE INTO paper_actions (arxiv_id, client_hash, action) VALUES (?, ?, ?)',
    ).bind(canonicalId, clientHash, action);

    const deleteAction = env.DB.prepare(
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

    let batchResults: D1Result[];
    if (!active) {
      batchResults = await env.DB.batch([deleteAction, syncAggregate, readAggregate]);
    } else {
      try {
        batchResults = await env.DB.batch([guardedInsert, syncAggregate, readAggregate]);
      } catch (err) {
        // Database not migrated yet (migrations/0002_vote_ip_guard.sql): fall back.
        if (!isMissingIpColumn(err)) throw err;
        batchResults = await env.DB.batch([legacyInsert, syncAggregate, readAggregate]);
      }
    }
    const selectRes = batchResults[2] as D1Result<{ upvotes: number; saves: number }>;
    const row = selectRes.results?.[0];

    return jsonResponse({
      enabled: true,
      arxivId: canonicalId,
      upvotes: Number(row?.upvotes ?? 0),
      saves: Number(row?.saves ?? 0),
    });
  } catch {
    return jsonResponse({ enabled: false, arxivId: canonicalId, upvotes: 0, saves: 0 });
  }
};
