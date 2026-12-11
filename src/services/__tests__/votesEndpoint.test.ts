import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  _resetVoteRateLimitersForTest,
  computeDailyNetworkBucket,
  mintVoterToken,
  onRequestGet,
  onRequestPost,
  verifyVoterToken,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type Env,
} from '../../../functions/api/votes';

interface ActionRow {
  arxiv_id: string;
  client_hash: string;
  action: 'upvote' | 'save';
}

interface EngagementRow {
  arxiv_id: string;
  upvotes: number;
  saves: number;
}

interface BucketRow {
  day: string;
  net_bucket: string;
  arxiv_id: string;
  action: 'upvote' | 'save';
  voter_hash: string;
}

interface MockDbOptions {
  hasBucketsTable?: boolean;
  seedActions?: ActionRow[];
  seedEngagement?: EngagementRow[];
  seedBuckets?: BucketRow[];
}

class MockD1Database implements D1DatabaseLike {
  readonly hasBucketsTable: boolean;
  readonly actions: ActionRow[];
  readonly engagement: Map<string, EngagementRow>;
  readonly buckets: BucketRow[];
  readonly boundCalls: Array<{ sql: string; args: unknown[] }> = [];

  constructor(options: MockDbOptions = {}) {
    this.hasBucketsTable = options.hasBucketsTable ?? true;
    this.actions = [...(options.seedActions ?? [])];
    this.engagement = new Map(
      (options.seedEngagement ?? []).map((row) => [row.arxiv_id, { ...row }]),
    );
    this.buckets = [...(options.seedBuckets ?? [])];
  }

  prepare(query: string): D1PreparedStatementLike {
    const db = this;
    const sql = query.replace(/\s+/g, ' ').trim();
    let boundArgs: unknown[] = [];

    const execute = async <T = unknown>(): Promise<{ results: T[] }> => {
      db.boundCalls.push({ sql, args: [...boundArgs] });

      if (sql.includes('paper_action_buckets') && !db.hasBucketsTable) {
        throw new Error('D1_ERROR: no such table: paper_action_buckets');
      }

      if (sql.startsWith('SELECT arxiv_id, upvotes, saves FROM paper_engagement WHERE arxiv_id IN')) {
        const ids = new Set(boundArgs.map(String));
        const results = Array.from(db.engagement.values()).filter((r) => ids.has(r.arxiv_id));
        return { results: results as T[] };
      }

      if (
        sql.startsWith(
          'SELECT arxiv_id, upvotes, saves FROM paper_engagement ORDER BY (upvotes + saves) DESC LIMIT 100',
        )
      ) {
        const results = Array.from(db.engagement.values())
          .sort((a, b) => b.upvotes + b.saves - (a.upvotes + a.saves))
          .slice(0, 100);
        return { results: results as T[] };
      }

      if (sql.startsWith('SELECT COUNT(DISTINCT voter_hash) AS cnt FROM paper_action_buckets')) {
        const [day, netBucket, arxivId, action, excludeHash] = boundArgs.map(String);
        const distinct = new Set(
          db.buckets
            .filter(
              (b) =>
                b.day === day &&
                b.net_bucket === netBucket &&
                b.arxiv_id === arxivId &&
                b.action === action &&
                b.voter_hash !== excludeHash,
            )
            .map((b) => b.voter_hash),
        );
        return { results: [{ cnt: distinct.size }] as T[] };
      }

      if (sql.startsWith('INSERT OR IGNORE INTO paper_actions')) {
        const [arxivId, clientHash, action] = boundArgs as [string, string, 'upvote' | 'save'];
        const exists = db.actions.some(
          (a) => a.arxiv_id === arxivId && a.client_hash === clientHash && a.action === action,
        );
        if (!exists) {
          db.actions.push({ arxiv_id: arxivId, client_hash: clientHash, action });
        }
        return { results: [] };
      }

      if (sql.startsWith('DELETE FROM paper_actions')) {
        const [arxivId, clientHash, action] = boundArgs as [string, string, 'upvote' | 'save'];
        for (let i = db.actions.length - 1; i >= 0; i--) {
          const row = db.actions[i];
          if (
            row.arxiv_id === arxivId &&
            row.client_hash === clientHash &&
            row.action === action
          ) {
            db.actions.splice(i, 1);
          }
        }
        return { results: [] };
      }

      if (sql.startsWith('INSERT INTO paper_engagement')) {
        const arxivId = String(boundArgs[0]);
        const upvotes = db.actions.filter(
          (a) => a.arxiv_id === arxivId && a.action === 'upvote',
        ).length;
        const saves = db.actions.filter(
          (a) => a.arxiv_id === arxivId && a.action === 'save',
        ).length;
        db.engagement.set(arxivId, { arxiv_id: arxivId, upvotes, saves });
        return { results: [] };
      }

      if (sql.startsWith('SELECT upvotes, saves FROM paper_engagement WHERE arxiv_id = ?')) {
        const arxivId = String(boundArgs[0]);
        const row = db.engagement.get(arxivId);
        return { results: row ? ([{ upvotes: row.upvotes, saves: row.saves }] as T[]) : [] };
      }

      if (sql.startsWith('INSERT OR IGNORE INTO paper_action_buckets')) {
        const [day, netBucket, arxivId, action, voterHash] = boundArgs as [
          string,
          string,
          string,
          'upvote' | 'save',
          string,
        ];
        const exists = db.buckets.some(
          (b) =>
            b.day === day &&
            b.net_bucket === netBucket &&
            b.arxiv_id === arxivId &&
            b.action === action &&
            b.voter_hash === voterHash,
        );
        if (!exists) {
          db.buckets.push({
            day,
            net_bucket: netBucket,
            arxiv_id: arxivId,
            action,
            voter_hash: voterHash,
          });
        }
        return { results: [] };
      }

      if (sql.startsWith('DELETE FROM paper_action_buckets')) {
        const [day, netBucket, arxivId, action, voterHash] = boundArgs as [
          string,
          string,
          string,
          'upvote' | 'save',
          string,
        ];
        for (let i = db.buckets.length - 1; i >= 0; i--) {
          const b = db.buckets[i];
          if (
            b.day === day &&
            b.net_bucket === netBucket &&
            b.arxiv_id === arxivId &&
            b.action === action &&
            b.voter_hash === voterHash
          ) {
            db.buckets.splice(i, 1);
          }
        }
        return { results: [] };
      }

      throw new Error(`Unexpected SQL in mock D1: ${sql}`);
    };

    const stmt: D1PreparedStatementLike = {
      bind(...values: unknown[]) {
        boundArgs = values;
        return stmt;
      },
      all<T = unknown>() {
        return execute<T>();
      },
      run() {
        return execute();
      },
    };

    return stmt;
  }

  async batch<T = unknown>(
    statements: D1PreparedStatementLike[],
  ): Promise<Array<{ results?: T[] }>> {
    const out: Array<{ results?: T[] }> = [];
    for (const stmt of statements) {
      out.push(await stmt.all<T>());
    }
    return out;
  }
}

async function legacyV1Hash(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`offprint-v1:${raw}`),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function assertNoRawOrReversibleIpInD1(db: MockD1Database, ips: string[]): Promise<void> {
  const forbidden = new Set<string>();
  for (const ip of ips) {
    forbidden.add(ip);
    forbidden.add(await legacyV1Hash(ip));
  }
  for (const call of db.boundCalls) {
    for (const arg of call.args) {
      if (typeof arg === 'string') {
        expect(forbidden.has(arg), `Forbidden IP/hash leaked into SQL bind: ${arg}`).toBe(
          false,
        );
      }
    }
  }
}

function makeGetRequest(
  path = 'https://example.test/api/votes',
  headers: Record<string, string> = {},
): Request {
  return new Request(path, { method: 'GET', headers });
}

function makePostRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request('https://example.test/api/votes', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  _resetVoteRateLimitersForTest();
});

const TEST_SECRET = 'test-signing-secret-0123456789abcdef';

describe('votes endpoint security & compatibility', () => {
  it('mints and constant-time verifies HMAC voter tokens and daily network buckets', async () => {
    const token = await mintVoterToken(TEST_SECRET, 1765490000);
    expect(token).toMatch(/^v2\.[0-9a-f-]{36}\.1765490000\.[0-9a-f]{64}$/);

    const verified = await verifyVoterToken(TEST_SECRET, token);
    expect(verified).not.toBeNull();
    expect(verified?.id).toBe(token.split('.')[1]);

    // Wrong secret, tampered payload, or truncated signature fail
    expect(await verifyVoterToken('wrong-secret', token)).toBeNull();
    const parts = token.split('.');
    expect(
      await verifyVoterToken(TEST_SECRET, `${parts[0]}.${parts[1]}.1765490001.${parts[3]}`),
    ).toBeNull();
    expect(await verifyVoterToken(TEST_SECRET, 'v1.abc.123.deadbeef')).toBeNull();

    // Daily network bucket is 16 hex chars, non-reversible, and rotates by UTC day
    const ip = '203.0.113.42';
    const bDay1 = await computeDailyNetworkBucket(TEST_SECRET, ip, '2026-12-11');
    const bDay2 = await computeDailyNetworkBucket(TEST_SECRET, ip, '2026-12-12');
    const bOtherIp = await computeDailyNetworkBucket(TEST_SECRET, '203.0.113.43', '2026-12-11');
    expect(bDay1).toMatch(/^[0-9a-f]{16}$/);
    expect(bDay1).not.toBe(bDay2);
    expect(bDay1).not.toBe(bOtherIp);
    expect(bDay1).not.toContain(ip);
    expect(bDay1).not.toBe((await legacyV1Hash(ip)).slice(0, 16));
  });

  it('onRequestGet sets HttpOnly cookie, reuses valid cookie, supports ?mint=1, and rate limits mint abuse', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));

    const db = new MockD1Database({
      seedEngagement: [{ arxiv_id: '2612.03822', upvotes: 5, saves: 2 }],
    });
    const env: Env = { DB: db, VOTE_SIGNING_SECRET: TEST_SECRET };
    const ip = '198.51.100.7';

    // Initial HTTPS GET mints token and sets Secure cookie
    const res1 = await onRequestGet({
      request: makeGetRequest('https://example.test/api/votes?ids=2612.03822', {
        'CF-Connecting-IP': ip,
      }),
      env,
    });
    expect(res1.status).toBe(200);
    const data1 = (await res1.json()) as {
      enabled: boolean;
      counts: Record<string, { upvotes: number; saves: number }>;
      voterToken: string;
    };
    expect(data1.enabled).toBe(true);
    expect(data1.counts['2612.03822']).toEqual({ upvotes: 5, saves: 2 });
    expect(data1.voterToken).toMatch(/^v2\./);

    const setCookie1 = res1.headers.get('set-cookie') ?? '';
    expect(setCookie1).toContain(`qf_voter=${data1.voterToken}`);
    expect(setCookie1).toContain('HttpOnly');
    expect(setCookie1).toContain('SameSite=Lax');
    expect(setCookie1).toContain('Path=/api/votes');
    expect(setCookie1).toContain('Max-Age=31536000');
    expect(setCookie1).toContain('Secure');

    // HTTP local request omits Secure flag
    const httpRes = await onRequestGet({
      request: makeGetRequest('http://localhost:8788/api/votes?mint=1', {
        'CF-Connecting-IP': '198.51.100.8',
      }),
      env,
    });
    expect(httpRes.status).toBe(200);
    expect(httpRes.headers.get('set-cookie')).not.toContain('Secure');

    // Subsequent GETs with valid qf_voter cookie reuse the same token without consuming mint quota
    for (let i = 0; i < 15; i++) {
      const reuseRes = await onRequestGet({
        request: makeGetRequest('https://example.test/api/votes?mint=1', {
          'CF-Connecting-IP': ip,
          Cookie: `qf_voter=${data1.voterToken}`,
        }),
        env,
      });
      expect(reuseRes.status).toBe(200);
      const reuseData = (await reuseRes.json()) as { enabled: boolean; voterToken: string };
      expect(reuseData.voterToken).toBe(data1.voterToken);
    }

    // ?mint=1 works even without env.DB without touching engagement tables
    const noDbMintRes = await onRequestGet({
      request: makeGetRequest('https://example.test/api/votes?mint=1'),
      env: { VOTE_SIGNING_SECRET: TEST_SECRET },
    });
    expect(noDbMintRes.status).toBe(200);
    const noDbMintData = (await noDbMintRes.json()) as { enabled: boolean; voterToken: string };
    expect(noDbMintData.enabled).toBe(false);
    expect(noDbMintData.voterToken).toMatch(/^v2\./);

    // Minting repeatedly without cookie from same IP hits 429 after 10 total mints (1 already used above + 9 more)
    for (let i = 0; i < 9; i++) {
      const okMint = await onRequestGet({
        request: makeGetRequest('https://example.test/api/votes?mint=1', {
          'CF-Connecting-IP': ip,
        }),
        env,
      });
      expect(okMint.status).toBe(200);
    }
    const blockedMint = await onRequestGet({
      request: makeGetRequest('https://example.test/api/votes?mint=1', {
        'CF-Connecting-IP': ip,
      }),
      env,
    });
    expect(blockedMint.status).toBe(429);
    const blockedData = (await blockedMint.json()) as { code: string };
    expect(blockedData.code).toBe('RATE_LIMITED');

    // Advancing past the mint window restores minting
    vi.advanceTimersByTime(10 * 60 * 1000 + 1);
    const afterWindowMint = await onRequestGet({
      request: makeGetRequest('https://example.test/api/votes?mint=1', {
        'CF-Connecting-IP': ip,
      }),
      env,
    });
    expect(afterWindowMint.status).toBe(200);
    await assertNoRawOrReversibleIpInD1(db, [ip, '198.51.100.8']);
  });

  it('blocks rotating clientId scripts and enforces per-network cap in post-migration Case A (even across isolate restarts)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T15:00:00Z'));

    const db = new MockD1Database({ hasBucketsTable: true });
    const env: Env = { DB: db, VOTE_SIGNING_SECRET: TEST_SECRET };
    const attackerIp = '203.0.113.99';

    // 1. Missing or forged voterToken is rejected with 403 TOKEN_REQUIRED even with rotating clientId
    const missingTokenRes = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: true, clientId: 'rotated-id-0001' },
        { 'CF-Connecting-IP': attackerIp },
      ),
      env,
    });
    expect(missingTokenRes.status).toBe(403);
    expect(await missingTokenRes.json()).toEqual({
      error: 'Valid voter token required',
      code: 'TOKEN_REQUIRED',
    });

    const forgedTokenRes = await onRequestPost({
      request: makePostRequest(
        {
          arxivId: '2612.03822',
          action: 'upvote',
          active: true,
          clientId: 'rotated-id-0002',
          voterToken: 'v2.00000000-0000-4000-8000-000000000000.1765490000.' + 'a'.repeat(64),
        },
        { 'CF-Connecting-IP': attackerIp },
      ),
      env,
    });
    expect(forgedTokenRes.status).toBe(403);

    // 2. Mint 4 distinct valid tokens from the same IP and try to upvote the same paper
    const tokens: string[] = [];
    for (let i = 0; i < 4; i++) {
      tokens.push(await mintVoterToken(TEST_SECRET));
    }

    for (let i = 0; i < 3; i++) {
      const res = await onRequestPost({
        request: makePostRequest(
          {
            arxivId: '2612.03822',
            action: 'upvote',
            active: true,
            clientId: `rotated-id-${i}-00000000`,
            voterToken: tokens[i],
          },
          { 'CF-Connecting-IP': attackerIp },
        ),
        env,
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as { upvotes: number; saves: number };
      expect(data.upvotes).toBe(i + 1);
    }

    // 4th distinct token from the same IP is blocked with 429
    const fourthRes = await onRequestPost({
      request: makePostRequest(
        {
          arxivId: '2612.03822',
          action: 'upvote',
          active: true,
          clientId: 'rotated-id-3-00000000',
          voterToken: tokens[3],
        },
        { 'CF-Connecting-IP': attackerIp },
      ),
      env,
    });
    expect(fourthRes.status).toBe(429);
    expect(await fourthRes.json()).toEqual({
      error: 'Vote limit reached for this network',
      code: 'RATE_LIMITED',
    });

    // Simulate cold isolate restart (in-memory Map cleared): D1 paper_action_buckets STILL blocks 4th voter!
    _resetVoteRateLimitersForTest();
    const coldRestartRes = await onRequestPost({
      request: makePostRequest(
        {
          arxivId: '2612.03822',
          action: 'upvote',
          active: true,
          voterToken: tokens[3],
        },
        { 'CF-Connecting-IP': attackerIp },
      ),
      env,
    });
    expect(coldRestartRes.status).toBe(429);

    // Same 1st voter can still un-upvote (using cookie auth) and save works independently
    const unvoteRes = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: false },
        { 'CF-Connecting-IP': attackerIp, Cookie: `qf_voter=${tokens[0]}` },
      ),
      env,
    });
    expect(unvoteRes.status).toBe(200);
    expect((await unvoteRes.json()) as { upvotes: number }).toMatchObject({ upvotes: 2 });

    // Save action has its own independent cap of 3
    const saveRes = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'save', active: true, voterToken: tokens[3] },
        { 'CF-Connecting-IP': attackerIp },
      ),
      env,
    });
    expect(saveRes.status).toBe(200);
    expect((await saveRes.json()) as { upvotes: number; saves: number }).toMatchObject({
      upvotes: 2,
      saves: 1,
    });

    await assertNoRawOrReversibleIpInD1(db, [attackerIp]);
  });

  it('works cleanly in pre-migration D1 (missing paper_action_buckets) while enforcing HMAC + isolate cap', async () => {
    const db = new MockD1Database({ hasBucketsTable: false });
    const env: Env = { DB: db, VOTE_SIGNING_SECRET: TEST_SECRET };
    const ip = '192.0.2.55';

    const t1 = await mintVoterToken(TEST_SECRET);
    const t2 = await mintVoterToken(TEST_SECRET);
    const t3 = await mintVoterToken(TEST_SECRET);
    const t4 = await mintVoterToken(TEST_SECRET);

    // Upvote + save + un-upvote + un-save all work even though paper_action_buckets throws "no such table"
    const r1 = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: true, voterToken: t1 },
        { 'CF-Connecting-IP': ip },
      ),
      env,
    });
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({
      enabled: true,
      arxivId: '2612.03822',
      upvotes: 1,
      saves: 0,
    });

    const s1 = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'save', active: true, voterToken: t1 },
        { 'CF-Connecting-IP': ip },
      ),
      env,
    });
    expect(s1.status).toBe(200);
    expect(await s1.json()).toEqual({
      enabled: true,
      arxivId: '2612.03822',
      upvotes: 1,
      saves: 1,
    });

    const s1Off = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'save', active: false, voterToken: t1 },
        { 'CF-Connecting-IP': ip },
      ),
      env,
    });
    expect(s1Off.status).toBe(200);
    expect(await s1Off.json()).toEqual({
      enabled: true,
      arxivId: '2612.03822',
      upvotes: 1,
      saves: 0,
    });

    // t2 and t3 succeed; t4 is blocked at 429 by isolate cap
    expect(
      (
        await onRequestPost({
          request: makePostRequest(
            { arxivId: '2612.03822', action: 'upvote', active: true, voterToken: t2 },
            { 'CF-Connecting-IP': ip },
          ),
          env,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await onRequestPost({
          request: makePostRequest(
            { arxivId: '2612.03822', action: 'upvote', active: true, voterToken: t3 },
            { 'CF-Connecting-IP': ip },
          ),
          env,
        })
      ).status,
    ).toBe(200);

    const blocked4 = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: true, voterToken: t4 },
        { 'CF-Connecting-IP': ip },
      ),
      env,
    });
    expect(blocked4.status).toBe(429);

    await assertNoRawOrReversibleIpInD1(db, [ip]);
  });

  it('rejects missing/invalid clientId in Case B without IP fallback and blocks clientId rotation via ephemeral key', async () => {
    const db = new MockD1Database({ hasBucketsTable: false });
    const env: Env = { DB: db };
    const ip = '198.51.100.222';

    // Missing clientId -> 400 (NEVER falls back to CF-Connecting-IP!)
    const missingClientRes = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: true },
        { 'CF-Connecting-IP': ip },
      ),
      env,
    });
    expect(missingClientRes.status).toBe(400);
    expect(await missingClientRes.json()).toEqual({ error: 'Valid clientId required' });
    expect(db.boundCalls).toHaveLength(0);

    // Invalid clientId -> 400
    const badClientRes = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: true, clientId: 'short' },
        { 'CF-Connecting-IP': ip },
      ),
      env,
    });
    expect(badClientRes.status).toBe(400);
    expect(db.boundCalls).toHaveLength(0);

    // Normal single-user upvote, un-upvote, save, un-save work cleanly
    const cid1 = 'valid-client-id-0001';
    expect(
      (
        await onRequestPost({
          request: makePostRequest(
            { arxivId: '2612.03822', action: 'upvote', active: true, clientId: cid1 },
            { 'CF-Connecting-IP': ip },
          ),
          env,
        })
      ).status,
    ).toBe(200);

    const unvote = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: false, clientId: cid1 },
        { 'CF-Connecting-IP': ip },
      ),
      env,
    });
    expect(unvote.status).toBe(200);
    expect(await unvote.json()).toEqual({
      enabled: true,
      arxivId: '2612.03822',
      upvotes: 0,
      saves: 0,
    });

    // Rotating clientId from the same IP is capped at 3 distinct clientId hashes
    for (let i = 1; i <= 3; i++) {
      const ok = await onRequestPost({
        request: makePostRequest(
          { arxivId: '2612.03822', action: 'upvote', active: true, clientId: `rotator-client-${i}` },
          { 'CF-Connecting-IP': ip },
        ),
        env,
      });
      expect(ok.status).toBe(200);
    }

    const blockedRotator = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: true, clientId: 'rotator-client-4' },
        { 'CF-Connecting-IP': ip },
      ),
      env,
    });
    expect(blockedRotator.status).toBe(429);
    expect(await blockedRotator.json()).toEqual({
      error: 'Vote limit reached for this network',
      code: 'RATE_LIMITED',
    });

    await assertNoRawOrReversibleIpInD1(db, [ip]);
  });

  it('preserves pre-existing paper_actions and paper_engagement rows when adding v2 votes', async () => {
    const legacyHash1 = await legacyV1Hash('existing-client-1');
    const legacyHash2 = await legacyV1Hash('existing-client-2');
    const db = new MockD1Database({
      hasBucketsTable: true,
      seedActions: [
        { arxiv_id: '2612.03822', client_hash: legacyHash1, action: 'upvote' },
        { arxiv_id: '2612.03822', client_hash: legacyHash2, action: 'upvote' },
        { arxiv_id: '2612.03822', client_hash: legacyHash1, action: 'save' },
        { arxiv_id: '1706.03762', client_hash: legacyHash1, action: 'upvote' },
      ],
      seedEngagement: [
        { arxiv_id: '2612.03822', upvotes: 2, saves: 1 },
        { arxiv_id: '1706.03762', upvotes: 1, saves: 0 },
      ],
    });
    const env: Env = { DB: db, VOTE_SIGNING_SECRET: TEST_SECRET };
    const token = await mintVoterToken(TEST_SECRET);

    const voteRes = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: true, voterToken: token },
        { 'CF-Connecting-IP': '203.0.113.10' },
      ),
      env,
    });
    expect(voteRes.status).toBe(200);
    expect(await voteRes.json()).toEqual({
      enabled: true,
      arxivId: '2612.03822',
      upvotes: 3,
      saves: 1,
    });

    // Unrelated paper engagement row remains untouched
    const getRes = await onRequestGet({
      request: makeGetRequest('https://example.test/api/votes?ids=2612.03822,1706.03762'),
      env,
    });
    const getData = (await getRes.json()) as {
      counts: Record<string, { upvotes: number; saves: number }>;
    };
    expect(getData.counts).toEqual({
      '2612.03822': { upvotes: 3, saves: 1 },
      '1706.03762': { upvotes: 1, saves: 0 },
    });

    await assertNoRawOrReversibleIpInD1(db, ['203.0.113.10']);
  });

  it('enforces Turnstile verification when TURNSTILE_SECRET_KEY is configured', async () => {
    const db = new MockD1Database({ hasBucketsTable: true });
    const env: Env = {
      DB: db,
      VOTE_SIGNING_SECRET: TEST_SECRET,
      TURNSTILE_SECRET_KEY: 'turnstile-secret-xyz',
    };
    const token = await mintVoterToken(TEST_SECRET);

    // 1. Missing turnstileToken -> 403 without hitting siteverify or DB
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const missingTsRes = await onRequestPost({
      request: makePostRequest(
        { arxivId: '2612.03822', action: 'upvote', active: true, voterToken: token },
        { 'CF-Connecting-IP': '203.0.113.15' },
      ),
      env,
    });
    expect(missingTsRes.status).toBe(403);
    expect(await missingTsRes.json()).toEqual({ error: 'Verification failed' });
    expect(fetchSpy).not.toHaveBeenCalled();

    // 2. Failed Turnstile verification -> 403
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false }), { status: 200 }),
    );
    const failedTsRes = await onRequestPost({
      request: makePostRequest(
        {
          arxivId: '2612.03822',
          action: 'upvote',
          active: true,
          voterToken: token,
          turnstileToken: 'bad-turnstile-token',
        },
        { 'CF-Connecting-IP': '203.0.113.15' },
      ),
      env,
    });
    expect(failedTsRes.status).toBe(403);
    expect(await failedTsRes.json()).toEqual({ error: 'Verification failed' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
    );

    // 3. Valid Turnstile verification -> 200
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), { status: 200 }),
    );
    const okTsRes = await onRequestPost({
      request: makePostRequest(
        {
          arxivId: '2612.03822',
          action: 'upvote',
          active: true,
          voterToken: token,
          turnstileToken: 'good-turnstile-token',
        },
        { 'CF-Connecting-IP': '203.0.113.15' },
      ),
      env,
    });
    expect(okTsRes.status).toBe(200);
    expect(await okTsRes.json()).toEqual({
      enabled: true,
      arxivId: '2612.03822',
      upvotes: 1,
      saves: 0,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    await assertNoRawOrReversibleIpInD1(db, ['203.0.113.15']);
  });

  it('validates POST payloads, handles missing CF-Connecting-IP, and enforces GET limits', async () => {
    const db = new MockD1Database({
      seedActions: [
        { arxiv_id: '2612.00002', client_hash: 'h1', action: 'upvote' },
        { arxiv_id: '2612.00002', client_hash: 'h2', action: 'upvote' },
        { arxiv_id: '2612.00002', client_hash: 'h3', action: 'upvote' },
        { arxiv_id: '2612.00002', client_hash: 'h1', action: 'save' },
      ],
      seedEngagement: [
        { arxiv_id: '2612.00001', upvotes: 10, saves: 5 },
        { arxiv_id: '2612.00002', upvotes: 3, saves: 1 },
      ],
    });
    const env: Env = { DB: db, VOTE_SIGNING_SECRET: TEST_SECRET };

    // Bad JSON -> 400
    const badJsonRes = await onRequestPost({
      request: new Request('https://example.test/api/votes', {
        method: 'POST',
        body: '{not-json',
      }),
      env,
    });
    expect(badJsonRes.status).toBe(400);

    // Invalid arXiv ID (impossible month), invalid action, invalid active -> 400
    expect(
      (
        await onRequestPost({
          request: makePostRequest({ arxivId: '9999.99999', action: 'upvote', active: true }),
          env,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await onRequestPost({
          request: makePostRequest({ arxivId: '2612.03822', action: 'downvote', active: true }),
          env,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await onRequestPost({
          request: makePostRequest({ arxivId: '2612.03822', action: 'upvote', active: 'yes' }),
          env,
        })
      ).status,
    ).toBe(400);

    // Default GET without ?ids= returns sorted top engagements + voterToken
    const topRes = await onRequestGet({
      request: makeGetRequest('https://example.test/api/votes'),
      env,
    });
    expect(topRes.status).toBe(200);
    const topData = (await topRes.json()) as {
      enabled: boolean;
      counts: Record<string, { upvotes: number; saves: number }>;
      voterToken: string;
    };
    expect(topData.enabled).toBe(true);
    expect(topData.counts['2612.00001']).toEqual({ upvotes: 10, saves: 5 });

    // ?ids= with >100 IDs binds at most 100 IDs
    const over100 = Array.from({ length: 120 }, (_, i) => `2612.${String(10000 + i)}`).join(',');
    const callsBefore = db.boundCalls.length;
    await onRequestGet({
      request: makeGetRequest(`https://example.test/api/votes?ids=${over100}`, {
        Cookie: `qf_voter=${topData.voterToken}`,
      }),
      env,
    });
    expect(db.boundCalls[callsBefore].args).toHaveLength(100);

    // POST without CF-Connecting-IP works when valid voterToken is supplied
    const noIpRes = await onRequestPost({
      request: makePostRequest({
        arxivId: '2612.00002',
        action: 'save',
        active: true,
        voterToken: topData.voterToken,
      }),
      env,
    });
    expect(noIpRes.status).toBe(200);
    expect(await noIpRes.json()).toEqual({
      enabled: true,
      arxivId: '2612.00002',
      upvotes: 3,
      saves: 2,
    });

    // Turnstile fetch rejection fails closed with 403
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('network error'));
    const tsErrRes = await onRequestPost({
      request: makePostRequest({
        arxivId: '2612.00002',
        action: 'upvote',
        active: true,
        voterToken: topData.voterToken,
        turnstileToken: 'tok',
      }),
      env: { ...env, TURNSTILE_SECRET_KEY: 'ts-secret' },
    });
    expect(tsErrRes.status).toBe(403);
  });
});
