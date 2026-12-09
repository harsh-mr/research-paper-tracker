import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultTasteProfile } from '../../data/seedData';
import type { TrendingPaper } from '../../types/paper';
import { applyTasteSignal } from '../feedRanker';
import {
  SWIPE_BATCH_SIZE,
  SWIPE_IGNORE_TARGET_SELECTOR,
  buildSwipeDeck,
  hasSavedFeedViewMode,
  loadFeedViewMode,
  loadPassedIds,
  loadSlideNavHintSeen,
  loadSwipeHintSeen,
  prunePassedIds,
  resolveSwipeIntent,
  saveFeedViewMode,
  savePassedIds,
  saveSlideNavHintSeen,
  saveSwipeHintSeen,
  sliceSwipeBatch,
  swipeIntentStrength,
} from '../swipeDeck';

describe('buildSwipeDeck', () => {
  const ordered = ['a', 'b', 'c', 'd', 'e'];

  it('keeps feed order and drops excluded ids', () => {
    expect(buildSwipeDeck({ orderedIds: ordered, excluded: new Set(['b', 'd']) })).toEqual([
      'a',
      'c',
      'e',
    ]);
  });

  it('pins the previous head so visible cards do not jump on re-rank', () => {
    const reranked = ['e', 'd', 'c', 'b', 'a'];
    expect(
      buildSwipeDeck({ orderedIds: reranked, excluded: new Set(), pinnedHead: ['a', 'b'] }),
    ).toEqual(['a', 'b', 'e', 'd', 'c']);
  });

  it('drops pinned ids that were decided or filtered out', () => {
    expect(
      buildSwipeDeck({
        orderedIds: ['c', 'd', 'e'],
        excluded: new Set(['a']),
        pinnedHead: ['a', 'b'],
      }),
    ).toEqual(['c', 'd', 'e']);
  });

  it('puts an undone card back on top', () => {
    expect(
      buildSwipeDeck({
        orderedIds: ordered,
        excluded: new Set(),
        pinnedHead: ['b', 'c'],
        restoredId: 'e',
      }),
    ).toEqual(['e', 'b', 'c', 'a', 'd']);
  });
});

describe('sliceSwipeBatch', () => {
  const deck = Array.from({ length: 40 }, (_, i) => `p${i}`);

  it('shows at most one batch of cards', () => {
    expect(sliceSwipeBatch(deck, 0, SWIPE_BATCH_SIZE)).toHaveLength(15);
  });

  it('shrinks as decisions are made and empties at the batch end', () => {
    expect(sliceSwipeBatch(deck, 10, 15)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    expect(sliceSwipeBatch(deck, 15, 15)).toEqual([]);
  });

  it('starts a fresh batch when the end moves on', () => {
    expect(sliceSwipeBatch(deck, 15, 30)).toHaveLength(15);
  });
});

describe('resolveSwipeIntent', () => {
  const width = 400;

  it('springs back on short drags', () => {
    expect(resolveSwipeIntent({ dx: 40, dy: 5, vx: 0.1, vy: 0, width })).toBeNull();
    expect(resolveSwipeIntent({ dx: -60, dy: 0, vx: -0.2, vy: 0, width })).toBeNull();
  });

  it('saves on a long right drag and passes on a long left drag', () => {
    expect(resolveSwipeIntent({ dx: 160, dy: 20, vx: 0.2, vy: 0, width })).toBe('save');
    expect(resolveSwipeIntent({ dx: -160, dy: -10, vx: -0.2, vy: 0, width })).toBe('pass');
  });

  it('accepts a short fast flick', () => {
    expect(resolveSwipeIntent({ dx: 70, dy: 4, vx: 0.9, vy: 0, width })).toBe('save');
    expect(resolveSwipeIntent({ dx: -70, dy: 4, vx: -0.9, vy: 0, width })).toBe('pass');
  });

  it('leaves vertical drags to page scroll: must read is a button, not a gesture', () => {
    expect(resolveSwipeIntent({ dx: 20, dy: -150, vx: 0, vy: -0.3, width })).toBeNull();
    expect(resolveSwipeIntent({ dx: 10, dy: -60, vx: 0, vy: -0.9, width })).toBeNull();
    expect(resolveSwipeIntent({ dx: 10, dy: 200, vx: 0, vy: 1, width })).toBeNull();
  });

  it('scales the distance threshold down on narrow cards', () => {
    expect(resolveSwipeIntent({ dx: 95, dy: 0, vx: 0.1, vy: 0, width: 320 })).toBe('save');
    expect(resolveSwipeIntent({ dx: 95, dy: 0, vx: 0.1, vy: 0, width: 600 })).toBeNull();
  });
});

describe('swipeIntentStrength', () => {
  it('reports one active intent at a time, capped at 1', () => {
    expect(swipeIntentStrength(300, 0, 400)).toEqual({ save: 1, pass: 0, must_read: 0 });
    expect(swipeIntentStrength(0, -300, 400)).toEqual({ save: 0, pass: 0, must_read: 0 });
    const half = swipeIntentStrength(-56, 0, 400);
    expect(half.pass).toBeCloseTo(0.5, 2);
    expect(half.save).toBe(0);
  });
});

describe('swipe persistence', () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it('round-trips the feed layout choice and supports a caller default', () => {
    expect(hasSavedFeedViewMode()).toBe(false);
    expect(loadFeedViewMode()).toBe('scroll');
    expect(loadFeedViewMode('snap')).toBe('snap');
    saveFeedViewMode('snap');
    expect(hasSavedFeedViewMode()).toBe(true);
    expect(loadFeedViewMode()).toBe('snap');
    saveFeedViewMode('swipe');
    expect(loadFeedViewMode('snap')).toBe('swipe');
  });

  it('expires passed ids after three weeks and ignores junk', () => {
    const now = Date.UTC(2026, 11, 7);
    savePassedIds({ fresh: now - 86_400_000, stale: now - 30 * 86_400_000 });
    expect(loadPassedIds(now)).toEqual({ fresh: now - 86_400_000 });

    window.localStorage.setItem('offprint.swipe.passed.v1', '{not json');
    expect(loadPassedIds(now)).toEqual({});
  });

  it('remembers that the first-run hints were dismissed', () => {
    expect(loadSwipeHintSeen()).toBe(false);
    saveSwipeHintSeen();
    expect(loadSwipeHintSeen()).toBe(true);

    expect(loadSlideNavHintSeen()).toBe(false);
    window.localStorage.setItem('quanta.slide.nav.hint.v1', 'true');
    expect(loadSlideNavHintSeen()).toBe(false);
    saveSlideNavHintSeen();
    expect(loadSlideNavHintSeen()).toBe(true);
  });

  it('keeps only the most recent passed ids', () => {
    const passed: Record<string, number> = {};
    for (let i = 0; i < 700; i += 1) passed[`id-${i}`] = i;
    const pruned = prunePassedIds(passed);
    expect(Object.keys(pruned)).toHaveLength(600);
    expect(pruned['id-699']).toBe(699);
    expect(pruned['id-0']).toBeUndefined();
  });
});

describe('swipe taste signals', () => {
  const item = {
    arxivId: '2612.00001',
    title: 'Diffusion Agents',
    aiKeywords: ['diffusion'],
    authors: ['A'],
    topic: 'Agents',
    mediaUrls: [],
  } as unknown as TrendingPaper;
  const base = createDefaultTasteProfile();

  it('a pass barely touches the broad topic and lands on the paper itself', () => {
    const passed = applyTasteSignal(base, item, 'swipe_pass');
    expect(passed.topicWeights.Agents).toBeCloseTo(-0.5, 5);
    expect(passed.keywordWeights.diffusion).toBeCloseTo(-1.5, 5);
    expect(passed.creatorWeights.a).toBeCloseTo(-1.5, 5);
    expect(passed.mutedArxivIds).toEqual([]);
    expect(passed.interactionCount).toBe(base.interactionCount + 1);
  });

  it('four passes in one topic leave it far above a single mute', () => {
    let profile = base;
    for (let i = 0; i < 4; i += 1) profile = applyTasteSignal(profile, item, 'swipe_pass');
    expect(profile.topicWeights.Agents).toBeCloseTo(-2, 5);
    expect(profile.topicWeights.Agents).toBeGreaterThan(
      applyTasteSignal(base, item, 'mute').topicWeights.Agents ?? 0,
    );
  });

  it('must read is one signal worth a save plus an upvote', () => {
    const must = applyTasteSignal(base, item, 'must_read');
    expect(must.topicWeights.Agents).toBeCloseTo(6.5, 5);
    expect(must.interactionCount).toBe(base.interactionCount + 1);
  });
});

describe('SWIPE_IGNORE_TARGET_SELECTOR', () => {
  it('allows tapping and dragging on inline demo videos without native controls', () => {
    const stage = document.createElement('div');
    const demoVideo = document.createElement('video');
    const muteBtn = document.createElement('button');
    const controlledVideo = document.createElement('video');
    controlledVideo.controls = true;
    const link = document.createElement('a');
    const hint = document.createElement('div');
    hint.setAttribute('data-no-drag', '');

    stage.append(demoVideo, muteBtn, controlledVideo, link, hint);

    expect(demoVideo.closest(SWIPE_IGNORE_TARGET_SELECTOR)).toBeNull();
    expect(muteBtn.closest(SWIPE_IGNORE_TARGET_SELECTOR)).toBe(muteBtn);
    expect(controlledVideo.closest(SWIPE_IGNORE_TARGET_SELECTOR)).toBe(controlledVideo);
    expect(link.closest(SWIPE_IGNORE_TARGET_SELECTOR)).toBe(link);
    expect(hint.closest(SWIPE_IGNORE_TARGET_SELECTOR)).toBe(hint);
  });
});
