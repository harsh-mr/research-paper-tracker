import { afterEach, describe, expect, it } from 'vitest';
import { loadOnboarding, markHintLearned, resetOnboarding } from '../onboarding';
import { saveFeedViewMode, saveSlideNavHintSeen } from '../swipeDeck';

const KEY = 'quanta.onboarding.v1';

afterEach(() => {
  localStorage.clear();
});

describe('loadOnboarding', () => {
  it('starts a first-time visitor with nothing learned, and saves the record', () => {
    expect(loadOnboarding(1000)).toEqual({ learned: {} });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ learned: {} });
  });

  it('credits people who already paged through slides before hints existed', () => {
    saveSlideNavHintSeen();
    expect(loadOnboarding(1000).learned).toEqual({ 'cards-slide-swipe': 1000 });
  });

  it('credits people who already browse in Cards with the next-paper gesture', () => {
    saveFeedViewMode('snap');
    expect(loadOnboarding(1000).learned).toEqual({ 'cards-next-paper': 1000 });
  });

  it('does not credit the next-paper gesture to Scroll or Triage users', () => {
    saveFeedViewMode('scroll');
    expect(loadOnboarding(1000).learned).toEqual({});
    localStorage.clear();
    saveFeedViewMode('swipe');
    expect(loadOnboarding(1000).learned).toEqual({});
  });

  it('checks older flags only once, so first-run choices made later do not count', () => {
    loadOnboarding(1000);
    // The first-run layout sheet saves Cards after the record already exists.
    saveFeedViewMode('snap');
    expect(loadOnboarding(2000).learned).toEqual({});
  });

  it('recovers from a corrupted record and drops unknown hint ids', () => {
    localStorage.setItem(KEY, '{not json');
    expect(loadOnboarding(1000)).toEqual({ learned: {} });

    localStorage.setItem(
      KEY,
      JSON.stringify({ learned: { 'cards-slide-swipe': 5, 'retired-hint': 6, 'cards-next-paper': 'x' } }),
    );
    expect(loadOnboarding(1000).learned).toEqual({ 'cards-slide-swipe': 5 });
  });
});

describe('markHintLearned', () => {
  it('persists a learned hint and keeps the first time it was learned', () => {
    loadOnboarding(1000);
    expect(markHintLearned('cards-slide-swipe', 2000).learned).toEqual({
      'cards-slide-swipe': 2000,
    });
    expect(markHintLearned('cards-slide-swipe', 3000).learned).toEqual({
      'cards-slide-swipe': 2000,
    });
    expect(loadOnboarding(4000).learned).toEqual({ 'cards-slide-swipe': 2000 });
  });
});

describe('resetOnboarding', () => {
  it('makes every hint show again, ignoring older flags', () => {
    saveSlideNavHintSeen();
    loadOnboarding(1000);
    markHintLearned('cards-next-paper', 2000);
    expect(resetOnboarding()).toEqual({ learned: {} });
    expect(loadOnboarding(3000).learned).toEqual({});
  });
});
