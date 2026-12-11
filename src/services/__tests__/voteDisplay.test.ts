import { describe, expect, it } from 'vitest';
import type { TrendingPaper } from '../../types/paper';
import { formatVoteDisplay } from '../voteDisplay';

function makeItem(overrides: Partial<TrendingPaper> = {}): TrendingPaper {
  return {
    arxivId: '2612.17172',
    title: 'PyRUA-Coder 1.0',
    abstract: 'A robot-use agent.',
    aiKeywords: [],
    authors: ['Author A'],
    publishedDate: '2026-12-11',
    upvotes: 42,
    numComments: 3,
    thumbnailUrl: '',
    mediaUrls: [],
    url: 'https://arxiv.org/abs/2612.17172',
    pdfUrl: 'https://arxiv.org/pdf/2612.17172',
    topic: 'Robotics',
    bullets: [],
    ...overrides,
  };
}

describe('formatVoteDisplay (Issue #20)', () => {
  it('separates Hugging Face paper upvotes from Quanta Feed community counts without mutating item.upvotes', () => {
    const item = Object.freeze(makeItem({ upvotes: 42 }));
    const info = formatVoteDisplay({
      item,
      isLiked: false,
      communityCount: { upvotes: 7, saves: 3 },
      communityVotesEnabled: true,
    });

    expect(item.upvotes).toBe(42);
    expect(info.sourceKind).toBe('paper');
    expect(info.sourceName).toBe('Hugging Face');
    expect(info.sourceCount).toBe(42);
    expect(info.sourceBadgeText).toBe('42 HF');
    expect(info.sourceAriaLabel).toBe('42 upvotes on Hugging Face');

    expect(info.isLocalOnly).toBe(false);
    expect(info.quantaCount).toBe(7);
    expect(info.quantaSaveCount).toBe(3);
    expect(info.quantaButtonText).toBe('7');
    expect(info.quantaAriaLabel).toBe('Upvote on Quanta Feed (7 Quanta votes)');
  });

  it('handles zero remote Quanta votes with Upvote / Upvoted button label', () => {
    const item = makeItem({ upvotes: 0 });
    const unliked = formatVoteDisplay({
      item,
      isLiked: false,
      communityCount: { upvotes: 0, saves: 0 },
      communityVotesEnabled: true,
    });
    expect(unliked.sourceBadgeText).toBeNull();
    expect(unliked.sourceAriaLabel).toBe('0 upvotes on Hugging Face');
    expect(unliked.quantaCount).toBe(0);
    expect(unliked.quantaButtonText).toBe('Upvote');
    expect(unliked.quantaAriaLabel).toBe('Upvote on Quanta Feed (0 Quanta votes)');

    const liked = formatVoteDisplay({
      item,
      isLiked: true,
      communityCount: undefined,
      communityVotesEnabled: true,
    });
    expect(liked.quantaCount).toBe(0);
    expect(liked.quantaButtonText).toBe('Upvoted');
    expect(liked.quantaAriaLabel).toBe('Remove Quanta upvote (0 Quanta votes)');
  });

  it('keeps local-only paper reactions honest and never invents a remote count when community votes are disabled', () => {
    const item = makeItem({ upvotes: 19 });
    const unliked = formatVoteDisplay({
      item,
      isLiked: false,
      communityCount: { upvotes: 99, saves: 10 },
      communityVotesEnabled: false,
    });

    expect(unliked.sourceBadgeText).toBe('19 HF');
    expect(unliked.isLocalOnly).toBe(true);
    expect(unliked.quantaCount).toBeNull();
    expect(unliked.quantaSaveCount).toBeNull();
    expect(unliked.quantaButtonText).toBe('Upvote');
    expect(unliked.quantaAriaLabel).toBe('Upvote locally (saved on this device)');
    expect(unliked.quantaTitle).toBe('Saved reaction on this device (community totals unavailable)');

    const liked = formatVoteDisplay({
      item,
      isLiked: true,
      communityVotesEnabled: false,
    });
    expect(liked.isLocalOnly).toBe(true);
    expect(liked.quantaCount).toBeNull();
    expect(liked.quantaButtonText).toBe('Upvoted');
    expect(liked.quantaAriaLabel).toBe('Remove local upvote (saved on this device)');
  });

  it('formats Hacker News items with HN pts and forces local-only Quanta reactions even when communityVotesEnabled is true', () => {
    const item = makeItem({
      arxivId: 'hn:50843159',
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      upvotes: 318,
    });

    const info = formatVoteDisplay({
      item,
      isLiked: true,
      communityCount: { upvotes: 12, saves: 4 },
      communityVotesEnabled: true,
    });

    expect(info.sourceKind).toBe('hackernews');
    expect(info.sourceName).toBe('Hacker News');
    expect(info.sourceBadgeText).toBe('318 HN pts');
    expect(info.sourceAriaLabel).toBe('318 points on Hacker News');
    expect(info.isLocalOnly).toBe(true);
    expect(info.quantaCount).toBeNull();
    expect(info.quantaSaveCount).toBeNull();
    expect(info.quantaButtonText).toBe('Upvoted');
    expect(info.quantaTitle).toBe('Saved reaction on this device (community totals unavailable)');
  });

  it('formats Lab Blog items with publisher name and pts without HF/HN labels', () => {
    const namedBlog = makeItem({
      arxivId: 'blog-anthropic:claude',
      sourceKind: 'lab_blog',
      sourceName: 'Anthropic',
      upvotes: 25,
    });

    const info = formatVoteDisplay({
      item: namedBlog,
      isLiked: false,
      communityVotesEnabled: true,
    });

    expect(info.sourceKind).toBe('lab_blog');
    expect(info.sourceName).toBe('Anthropic');
    expect(info.sourceBadgeText).toBe('25 pts');
    expect(info.sourceAriaLabel).toBe('25 points on Anthropic');
    expect(info.sourceBadgeText).not.toMatch(/\b(HF|HN)\b/);
    expect(info.sourceAriaLabel).not.toMatch(/Hugging Face|Hacker News/);
    expect(info.isLocalOnly).toBe(true);
    expect(info.quantaCount).toBeNull();

    const fallbackBlog = makeItem({
      arxivId: 'blog-unknown:post',
      sourceKind: 'lab_blog',
      sourceName: '',
      upvotes: 0,
    });
    const fallbackInfo = formatVoteDisplay({
      item: fallbackBlog,
      isLiked: false,
      communityVotesEnabled: false,
    });
    expect(fallbackInfo.sourceName).toBe('Lab Blog');
    expect(fallbackInfo.sourceBadgeText).toBeNull();
    expect(fallbackInfo.sourceAriaLabel).toBe('0 points on Lab Blog');
  });
});
