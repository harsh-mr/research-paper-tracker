import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  _resetVoterTokenFallbackForTest,
  fetchCommunityCounts,
  normalizeCanonicalArxivId,
  postCommunityAction,
} from '../votesApi';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  _resetVoterTokenFallbackForTest();
});

describe('votesApi', () => {
  it('normalizes canonical arXiv IDs by trimming, lowercasing, and stripping prefixes/versions', () => {
    expect(normalizeCanonicalArxivId('arXiv:2612.03822v3')).toBe('2612.03822');
    expect(normalizeCanonicalArxivId('  1706.03762v7 ')).toBe('1706.03762');
    expect(normalizeCanonicalArxivId('bad')).toBe('');
    expect(normalizeCanonicalArxivId('')).toBe('');
  });

  it('fetches batched community counts, stores voterToken, and falls back safely on error', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          enabled: true,
          counts: { '2612.03822': { upvotes: 12, saves: 4 } },
          voterToken: 'v2.abc-123.1700000000.deadbeef',
        }),
        { status: 200 },
      ),
    );

    const okResult = await fetchCommunityCounts(['2612.03822v1', '2612.03822']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/votes?ids=2612.03822');
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('same-origin');
    expect(localStorage.getItem('offprint_voter_token')).toBe(
      'v2.abc-123.1700000000.deadbeef',
    );
    expect(okResult).toEqual({
      enabled: true,
      counts: { '2612.03822': { upvotes: 12, saves: 4 } },
    });

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('network down'));
    const failResult = await fetchCommunityCounts(['2612.03822']);
    expect(failResult).toEqual({ enabled: false, counts: {} });
  });

  it('posts community action payload with canonical ID, credentials, and stored voterToken', async () => {
    localStorage.setItem('offprint_voter_token', 'v2.stored-token.1700000000.cafebabe');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          enabled: true,
          arxivId: '2612.03822',
          upvotes: 3,
          saves: 1,
        }),
        { status: 200 },
      ),
    );

    const res = await postCommunityAction('arXiv:2612.03822v2', 'upvote', true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.credentials).toBe('same-origin');
    const parsedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(parsedBody.arxivId).toBe('2612.03822');
    expect(parsedBody.action).toBe('upvote');
    expect(parsedBody.active).toBe(true);
    expect(typeof parsedBody.clientId).toBe('string');
    expect((parsedBody.clientId as string).length).toBeGreaterThanOrEqual(8);
    expect(parsedBody.voterToken).toBe('v2.stored-token.1700000000.cafebabe');
    expect(res).toEqual({
      enabled: true,
      arxivId: '2612.03822',
      upvotes: 3,
      saves: 1,
    });
  });

  it('mints a voterToken via GET /api/votes?mint=1 and retries once on 403 TOKEN_REQUIRED', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: 'Valid voter token required', code: 'TOKEN_REQUIRED' }),
          { status: 403 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            enabled: true,
            voterToken: 'v2.minted-1.1700000001.feedface',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            enabled: true,
            arxivId: '2612.03822',
            upvotes: 4,
            saves: 1,
          }),
          { status: 200 },
        ),
      );

    const res = await postCommunityAction('2612.03822', 'upvote', true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toBe('/api/votes?mint=1');
    expect(fetchMock.mock.calls[1][1]?.credentials).toBe('same-origin');
    const retryBody = JSON.parse(String(fetchMock.mock.calls[2][1]?.body)) as Record<
      string,
      unknown
    >;
    expect(retryBody.voterToken).toBe('v2.minted-1.1700000001.feedface');
    expect(localStorage.getItem('offprint_voter_token')).toBe(
      'v2.minted-1.1700000001.feedface',
    );
    expect(res).toEqual({
      enabled: true,
      arxivId: '2612.03822',
      upvotes: 4,
      saves: 1,
    });
  });

  it('does not mint or retry on non-TOKEN_REQUIRED 403 or 429 responses', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Verification failed' }), { status: 403 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: 'Vote limit reached', code: 'RATE_LIMITED' }),
          { status: 429 },
        ),
      );

    const res403 = await postCommunityAction('2612.03822', 'upvote', true);
    const res429 = await postCommunityAction('2612.03822', 'save', true);
    expect(res403).toBeNull();
    expect(res429).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses in-memory fallback for voterToken when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            enabled: true,
            counts: { '2612.03822': { upvotes: 1, saves: 0 } },
            voterToken: 'v2.mem-token.1700000002.12345678',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            enabled: true,
            arxivId: '2612.03822',
            upvotes: 2,
            saves: 0,
          }),
          { status: 200 },
        ),
      );

    await fetchCommunityCounts(['2612.03822']);
    const postRes = await postCommunityAction('2612.03822', 'upvote', true);
    const postBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as Record<
      string,
      unknown
    >;
    expect(postBody.voterToken).toBe('v2.mem-token.1700000002.12345678');
    expect(postRes?.upvotes).toBe(2);
  });

  it('fetches batch 1 before remaining batches on cold start so a single voterToken is stored', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `2612.${String(10000 + i)}`);
    const callOrder: string[] = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      const batchIds = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
      callOrder.push(`batch:${batchIds.length}:stored=${localStorage.getItem('offprint_voter_token') ?? ''}`);
      const counts = Object.fromEntries(batchIds.map((id) => [id, { upvotes: 1, saves: 0 }]));
      return new Response(
        JSON.stringify({
          enabled: true,
          counts,
          voterToken: 'v2.batch-one.1700000003.abcdef01',
        }),
        { status: 200 },
      );
    });

    const res = await fetchCommunityCounts(ids);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(callOrder).toEqual([
      'batch:100:stored=',
      'batch:20:stored=v2.batch-one.1700000003.abcdef01',
    ]);
    expect(Object.keys(res.counts)).toHaveLength(120);
  });
});
