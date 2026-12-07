import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchCommunityCounts,
  normalizeCanonicalArxivId,
  postCommunityAction,
} from '../votesApi';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('votesApi', () => {
  it('normalizes canonical arXiv IDs by trimming, lowercasing, and stripping prefixes/versions', () => {
    expect(normalizeCanonicalArxivId('arXiv:2612.03822v3')).toBe('2612.03822');
    expect(normalizeCanonicalArxivId('  1706.03762v7 ')).toBe('1706.03762');
    expect(normalizeCanonicalArxivId('bad')).toBe('');
    expect(normalizeCanonicalArxivId('')).toBe('');
  });

  it('fetches batched community counts and falls back safely on error', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          enabled: true,
          counts: { '2612.03822': { upvotes: 12, saves: 4 } },
        }),
        { status: 200 },
      ),
    );

    const okResult = await fetchCommunityCounts(['2612.03822v1', '2612.03822']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/votes?ids=2612.03822');
    expect(okResult).toEqual({
      enabled: true,
      counts: { '2612.03822': { upvotes: 12, saves: 4 } },
    });

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('network down'));
    const failResult = await fetchCommunityCounts(['2612.03822']);
    expect(failResult).toEqual({ enabled: false, counts: {} });
  });

  it('posts community action payload with canonical ID and parses response', async () => {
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
    const parsedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(parsedBody.arxivId).toBe('2612.03822');
    expect(parsedBody.action).toBe('upvote');
    expect(parsedBody.active).toBe(true);
    expect(typeof parsedBody.clientId).toBe('string');
    expect((parsedBody.clientId as string).length).toBeGreaterThanOrEqual(8);
    expect(res).toEqual({
      enabled: true,
      arxivId: '2612.03822',
      upvotes: 3,
      saves: 1,
    });
  });
});
