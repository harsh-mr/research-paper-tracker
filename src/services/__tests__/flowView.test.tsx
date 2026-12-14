import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Paper, TasteProfile, TasteSignalKind, TrendingPaper } from '../../types/paper';
import { createDefaultTasteProfile } from '../../data/seedData';
import { applyTasteSignal } from '../feedRanker';
import { FlowView, type BriefsChannel } from '../../components/FlowView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeMultiSlidePaper(
  overrides: Partial<TrendingPaper> & { arxivId: string; title: string; topic: string },
): TrendingPaper {
  return {
    abstract:
      'A detailed study of neural architectures showing consistent gains on reasoning benchmarks.',
    aiKeywords: [overrides.topic.toLowerCase(), 'inference', 'alignment'],
    authors: ['Alice Researcher', 'Bob Scientist'],
    publishedDate: '2026-12-10',
    upvotes: 20,
    numComments: 4,
    thumbnailUrl: '',
    mediaUrls: [],
    url: `https://arxiv.org/abs/${overrides.arxivId}`,
    pdfUrl: `https://arxiv.org/pdf/${overrides.arxivId}`,
    bullets: [],
    deck: {
      arxivId: overrides.arxivId,
      generatedAt: '2026-12-10T00:00:00Z',
      topic: overrides.topic,
      gist: `${overrides.title} concise gist.`,
      slides: [
        {
          type: 'cover',
          tag: overrides.topic,
          heading: `${overrides.title} Headline`,
        },
        {
          type: 'compare',
          tag: 'Problem',
          heading: 'Before vs After',
          before: { label: 'Before', text: 'Slow baseline method with high memory usage.' },
          after: { label: 'After', text: 'Fast approach that halves latency.' },
        },
        {
          type: 'steps',
          tag: 'Method',
          heading: 'How it works',
          steps: [
            { title: 'Step one', text: 'Encode inputs into compact tokens.' },
            { title: 'Step two', text: 'Route through sparse experts.' },
          ],
        },
        {
          type: 'outro',
          tag: 'Takeaways',
          heading: 'Why it matters',
          points: ['Practical drop-in speedup.', 'Open weights available.'],
        },
      ],
    },
    ...overrides,
  };
}

function mockBoxMetrics(el: HTMLElement, width: number, height: number) {
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: height });
  if (!el.scrollTo) {
    el.scrollTo = ((opts?: ScrollToOptions | number, y?: number) => {
      if (typeof opts === 'number') {
        el.scrollLeft = opts;
        if (typeof y === 'number') el.scrollTop = y;
      } else if (opts) {
        if (typeof opts.left === 'number') el.scrollLeft = opts.left;
        if (typeof opts.top === 'number') el.scrollTop = opts.top;
      }
    }) as HTMLElement['scrollTo'];
  } else {
    vi.spyOn(el, 'scrollTo').mockImplementation(((opts?: ScrollToOptions | number, y?: number) => {
      if (typeof opts === 'number') {
        el.scrollLeft = opts;
        if (typeof y === 'number') el.scrollTop = y;
      } else if (opts) {
        if (typeof opts.left === 'number') el.scrollLeft = opts.left;
        if (typeof opts.top === 'number') el.scrollTop = opts.top;
      }
    }) as HTMLElement['scrollTo']);
  }
}

describe('FlowView horizontal slide scrolling stability', () => {
  let container: HTMLDivElement;
  let root: Root;
  let rafQueue: FrameRequestCallback[];

  let origScrollTo: typeof HTMLElement.prototype.scrollTo | undefined;

  beforeEach(() => {
    document.body.innerHTML = '';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    rafQueue = [];
    origScrollTo = HTMLElement.prototype.scrollTo;
    HTMLElement.prototype.scrollTo = function (
      this: HTMLElement,
      opts?: ScrollToOptions | number,
      y?: number,
    ) {
      if (typeof opts === 'number') {
        this.scrollLeft = opts;
        if (typeof y === 'number') this.scrollTop = y;
      } else if (opts) {
        if (typeof opts.left === 'number') this.scrollLeft = opts.left;
        if (typeof opts.top === 'number') this.scrollTop = opts.top;
      }
    } as typeof HTMLElement.prototype.scrollTo;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    if (origScrollTo !== undefined) {
      HTMLElement.prototype.scrollTo = origScrollTo;
    } else {
      delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
    }
    vi.restoreAllMocks();
  });

  const flushRaf = async () => {
    await act(async () => {
      const pending = rafQueue.splice(0, rafQueue.length);
      for (const cb of pending) cb(performance.now());
    });
  };

  it('keeps the current paper in view when swiping past slide 2 triggers deep_swipe in For You', async () => {
    const paperA = makeMultiSlidePaper({
      arxivId: '2612.00001',
      title: 'Vision Foundation Model',
      topic: 'Vision',
      upvotes: 80,
      aiKeywords: ['vision', 'segmentation', 'ViT'],
    });
    const paperB = makeMultiSlidePaper({
      arxivId: '2612.00002',
      title: 'Autonomous Tool-Use Agents',
      topic: 'Agents',
      upvotes: 55,
      aiKeywords: ['agents', 'tool-use', 'planning'],
    });
    const paperC = makeMultiSlidePaper({
      arxivId: '2612.00003',
      title: 'Sparse Attention Kernel',
      topic: 'Systems',
      upvotes: 35,
      aiKeywords: ['kernels', 'cuda', 'flashattention'],
    });

    const signalSpy = vi.fn();

    function Harness() {
      const [taste, setTaste] = useState<TasteProfile>(() => createDefaultTasteProfile());
      const [channel, setChannel] = useState<BriefsChannel>('for-you');
      return (
        <FlowView
          items={[paperA, paperB, paperC]}
          papers={[]}
          watches={[]}
          tasteProfile={taste}
          savedArxivSet={new Set()}
          likedSet={new Set()}
          channel={channel}
          onChannelChange={setChannel}
          onSaveItem={() => ({ paper: {} as Paper, duplicate: false })}
          onToggleLike={() => {}}
          onTasteSignal={(item, kind) => {
            signalSpy(item.arxivId, kind);
            setTaste((prev) => applyTasteSignal(prev, item, kind));
          }}
          onOpenPaper={() => {}}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    const vScroller = container.querySelector<HTMLDivElement>('.briefs-v-scroller')!;
    mockBoxMetrics(vScroller, 400, 700);

    // Move vertically to the 2nd paper (paperB at index 1)
    await act(async () => {
      vScroller.scrollTop = 700;
      vScroller.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    await flushRaf();

    const currentBefore = container.querySelector<HTMLElement>('.briefs-v-item--current');
    expect(currentBefore?.dataset.briefId).toBe(paperB.arxivId);

    const hTrack = currentBefore!.querySelector<HTMLDivElement>('.briefs-h-track')!;
    mockBoxMetrics(hTrack, 400, 700);

    // Scroll left from slide 1 (0) -> slide 2 (1) -> slide 3 (2) -> slide 4 (3)
    for (const slideIdx of [1, 2, 3]) {
      await act(async () => {
        hTrack.scrollLeft = slideIdx * 400;
        hTrack.dispatchEvent(new Event('scroll', { bubbles: false }));
      });
      await flushRaf();

      const currentAfter = container.querySelector<HTMLElement>('.briefs-v-item--current');
      expect(currentAfter?.dataset.briefId).toBe(paperB.arxivId);
      expect(vScroller.scrollTop).toBe(700);
    }

    // deep_swipe should still be recorded for personalization, but only once per paper
    expect(signalSpy).toHaveBeenCalledTimes(1);
    expect(signalSpy).toHaveBeenCalledWith(paperB.arxivId, 'deep_swipe');
  });

  it('keeps the current paper in view on upvote and save, then applies new taste on channel switch', async () => {
    const paperA = makeMultiSlidePaper({
      arxivId: '2612.00010',
      title: 'Vision Encoder',
      topic: 'Vision',
      upvotes: 80,
      aiKeywords: ['vision', 'pixels', 'encoder'],
    });
    const paperB = makeMultiSlidePaper({
      arxivId: '2612.00011',
      title: 'Robotics Manipulation Policy',
      topic: 'Robotics',
      upvotes: 50,
      aiKeywords: ['robotics', 'manipulation', 'dexterous'],
    });

    function Harness() {
      const [taste, setTaste] = useState<TasteProfile>(() => createDefaultTasteProfile());
      const [liked, setLiked] = useState<Set<string>>(() => new Set());
      const [savedPapers, setSavedPapers] = useState<Paper[]>([]);
      const [channel, setChannel] = useState<BriefsChannel>('for-you');

      return (
        <FlowView
          items={[paperA, paperB]}
          papers={savedPapers}
          watches={[]}
          tasteProfile={taste}
          savedArxivSet={
            new Set(
              savedPapers
                .map((p) => p.arxivId?.toLowerCase())
                .filter((id): id is string => Boolean(id)),
            )
          }
          likedSet={liked}
          channel={channel}
          onChannelChange={setChannel}
          onSaveItem={(item) => {
            const created: Paper = {
              id: `saved-${item.arxivId}`,
              title: item.title,
              authors: item.authors,
              publishedDate: item.publishedDate,
              year: 2026,
              venue: 'arXiv',
              categories: [],
              arxivId: item.arxivId,
              doi: '',
              url: item.url,
              pdfUrl: item.pdfUrl,
              abstract: item.abstract,
              tags: [item.topic.toLowerCase()],
              collectionIds: [],
              status: 'to_read',
              priority: 'medium',
              rating: 5,
              notes: '',
              summary: '',
              takeaways: [],
              bibtexKey: 'paper2026',
              addedAt: '2026-12-10T00:00:00Z',
              updatedAt: '2026-12-10T00:00:00Z',
            };
            setSavedPapers((prev) => [...prev, created]);
            return { paper: created, duplicate: false };
          }}
          onToggleLike={(id) => {
            setLiked((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            });
          }}
          onTasteSignal={(item, kind: TasteSignalKind) => {
            setTaste((prev) => applyTasteSignal(prev, item, kind));
          }}
          onOpenPaper={() => {}}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    const vScroller = container.querySelector<HTMLDivElement>('.briefs-v-scroller')!;
    mockBoxMetrics(vScroller, 400, 700);

    // Scroll to paperB (index 1)
    await act(async () => {
      vScroller.scrollTop = 700;
      vScroller.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    await flushRaf();

    expect(container.querySelector<HTMLElement>('.briefs-v-item--current')?.dataset.briefId).toBe(
      paperB.arxivId,
    );

    // Upvote and Save paperB: must NOT teleport away from paperB
    const upvoteBtn = container.querySelector<HTMLButtonElement>(
      '.flow-actions-rail button[aria-label="Upvote"]',
    )!;
    const saveBtn = container.querySelector<HTMLButtonElement>(
      '.flow-actions-rail button[aria-label="Save paper"]',
    )!;

    await act(async () => {
      upvoteBtn.click();
    });
    expect(container.querySelector<HTMLElement>('.briefs-v-item--current')?.dataset.briefId).toBe(
      paperB.arxivId,
    );

    await act(async () => {
      saveBtn.click();
    });
    expect(container.querySelector<HTMLElement>('.briefs-v-item--current')?.dataset.briefId).toBe(
      paperB.arxivId,
    );

    // Switching Papers -> For You refreshes the ranking snapshot cleanly from the top
    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const papersTab = tabs.find((t) => t.textContent === 'Papers')!;
    const forYouTab = tabs.find((t) => t.textContent === 'For You')!;

    await act(async () => {
      papersTab.click();
    });
    await act(async () => {
      forYouTab.click();
    });

    // Now paperB (boosted by upvote + save + library match) should rank #1 at index 0
    expect(container.querySelector<HTMLElement>('.briefs-v-item--current')?.dataset.briefId).toBe(
      paperB.arxivId,
    );
    const orderedIds = Array.from(container.querySelectorAll<HTMLElement>('[data-brief-id]')).map(
      (el) => el.dataset.briefId,
    );
    expect(orderedIds.slice(0, 2)).toEqual([paperB.arxivId, paperA.arxivId]);
    expect(container.querySelector('.briefs-counter')).toBeNull();
  });

  it('anchors the active paper and slide if items refresh asynchronously in the background', async () => {
    const paperA = makeMultiSlidePaper({
      arxivId: '2612.00101',
      title: 'Existing Top Paper',
      topic: 'Vision',
      upvotes: 60,
    });
    const paperB = makeMultiSlidePaper({
      arxivId: '2612.00102',
      title: 'Currently Reading Paper',
      topic: 'Agents',
      upvotes: 45,
    });
    const freshTopPaper = makeMultiSlidePaper({
      arxivId: '2612.00199',
      title: 'Newly Fetched Viral Paper',
      topic: 'LLMs',
      upvotes: 400,
    });

    let pushFreshItems: (() => void) | null = null;
    let dropEarlierPaper: (() => void) | null = null;

    function Harness() {
      const [items, setItems] = useState<TrendingPaper[]>([paperA, paperB]);
      pushFreshItems = () => setItems([freshTopPaper, paperA, paperB]);
      dropEarlierPaper = () => setItems([paperB, freshTopPaper]);
      return (
        <FlowView
          items={items}
          papers={[]}
          watches={[]}
          tasteProfile={createDefaultTasteProfile()}
          savedArxivSet={new Set()}
          likedSet={new Set()}
          channel="for-you"
          onSaveItem={() => ({ paper: {} as Paper, duplicate: false })}
          onToggleLike={() => {}}
          onOpenPaper={() => {}}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    const vScroller = container.querySelector<HTMLDivElement>('.briefs-v-scroller')!;
    mockBoxMetrics(vScroller, 400, 700);

    // User scrolls to paperB (index 1) and swipes to slide 2 (index 1)
    await act(async () => {
      vScroller.scrollTop = 700;
      vScroller.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    await flushRaf();

    const currentCard = container.querySelector<HTMLElement>('.briefs-v-item--current')!;
    expect(currentCard.dataset.briefId).toBe(paperB.arxivId);

    const hTrack = currentCard.querySelector<HTMLDivElement>('.briefs-h-track')!;
    mockBoxMetrics(hTrack, 400, 700);
    await act(async () => {
      hTrack.scrollLeft = 400;
      hTrack.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    await flushRaf();

    // 1. Background refresh adds a higher-ranked paper: append-only order stability keeps
    // paperB at index 1 (zero DOM reorder, zero vertical jump) and appends freshTopPaper below.
    await act(async () => {
      pushFreshItems?.();
    });

    const afterAppendCard = container.querySelector<HTMLElement>('.briefs-v-item--current');
    expect(afterAppendCard?.dataset.briefId).toBe(paperB.arxivId);
    expect(vScroller.scrollTop).toBe(700);
    expect(afterAppendCard?.querySelector('.flow-dock-counter')?.textContent).toBe('2/4');
    expect(afterAppendCard?.querySelector<HTMLDivElement>('.briefs-h-track')?.scrollLeft).toBe(400);
    const orderedIds = Array.from(container.querySelectorAll<HTMLElement>('[data-brief-id]')).map(
      (el) => el.dataset.briefId,
    );
    expect(orderedIds).toEqual([paperA.arxivId, paperB.arxivId, freshTopPaper.arxivId]);

    // 2. If an earlier paper is removed (shifting paperB from index 1 -> 0) and the browser
    // resets hTrack.scrollLeft on DOM slot move, FlowView re-anchors both vertical and horizontal offsets.
    await act(async () => {
      hTrack.scrollLeft = 0;
      dropEarlierPaper?.();
    });

    const afterDropCard = container.querySelector<HTMLElement>('.briefs-v-item--current');
    expect(afterDropCard?.dataset.briefId).toBe(paperB.arxivId);
    expect(vScroller.scrollTop).toBe(0);
    expect(afterDropCard?.querySelector('.flow-dock-counter')?.textContent).toBe('2/4');
    expect(afterDropCard?.querySelector<HTMLDivElement>('.briefs-h-track')?.scrollLeft).toBe(400);
  });

  it('applies hydrated persisted tasteProfile once before user interaction, but not after', async () => {
    const paperA = makeMultiSlidePaper({
      arxivId: '2612.00201',
      title: 'Vision Paper',
      topic: 'Vision',
      upvotes: 80,
    });
    const paperB = makeMultiSlidePaper({
      arxivId: '2612.00202',
      title: 'Systems Paper',
      topic: 'Systems',
      upvotes: 50,
    });

    let hydrateTaste: ((t: TasteProfile) => void) | null = null;

    function Harness() {
      const [taste, setTaste] = useState<TasteProfile>(() => createDefaultTasteProfile());
      hydrateTaste = setTaste;
      return (
        <FlowView
          items={[paperA, paperB]}
          papers={[]}
          watches={[]}
          tasteProfile={taste}
          savedArxivSet={new Set()}
          likedSet={new Set()}
          channel="for-you"
          onSaveItem={() => ({ paper: {} as Paper, duplicate: false })}
          onToggleLike={() => {}}
          onOpenPaper={() => {}}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    expect(container.querySelector<HTMLElement>('.briefs-v-item--current')?.dataset.briefId).toBe(
      paperA.arxivId,
    );

    // Persisted workspace hydrates from IndexedDB before any user activity
    await act(async () => {
      hydrateTaste?.({
        ...createDefaultTasteProfile(),
        interactionCount: 6,
        topicWeights: { Systems: 20 },
      });
    });

    expect(container.querySelector<HTMLElement>('.briefs-v-item--current')?.dataset.briefId).toBe(
      paperB.arxivId,
    );

    // Subsequent live taste updates do NOT re-rank the active session
    await act(async () => {
      hydrateTaste?.({
        ...createDefaultTasteProfile(),
        interactionCount: 12,
        topicWeights: { Vision: 30 },
      });
    });

    expect(container.querySelector<HTMLElement>('.briefs-v-item--current')?.dataset.briefId).toBe(
      paperB.arxivId,
    );
  });

  it('does not re-rank on delayed hydration after the user has already started swiping slides', async () => {
    const paperA = makeMultiSlidePaper({
      arxivId: '2612.00211',
      title: 'Vision Paper',
      topic: 'Vision',
      upvotes: 80,
    });
    const paperB = makeMultiSlidePaper({
      arxivId: '2612.00212',
      title: 'Systems Paper',
      topic: 'Systems',
      upvotes: 50,
    });

    let hydrateTaste: ((t: TasteProfile) => void) | null = null;

    function Harness() {
      const [taste, setTaste] = useState<TasteProfile>(() => createDefaultTasteProfile());
      hydrateTaste = setTaste;
      return (
        <FlowView
          items={[paperA, paperB]}
          papers={[]}
          watches={[]}
          tasteProfile={taste}
          savedArxivSet={new Set()}
          likedSet={new Set()}
          channel="for-you"
          onSaveItem={() => ({ paper: {} as Paper, duplicate: false })}
          onToggleLike={() => {}}
          onOpenPaper={() => {}}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    const card = container.querySelector<HTMLElement>('.briefs-v-item--current')!;
    expect(card.dataset.briefId).toBe(paperA.arxivId);
    const hTrack = card.querySelector<HTMLDivElement>('.briefs-h-track')!;
    mockBoxMetrics(hTrack, 400, 700);

    // User immediately swipes to slide 2 before hydration completes
    await act(async () => {
      hTrack.scrollLeft = 400;
      hTrack.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    await flushRaf();

    // Delayed persisted taste arrives: must NOT swap paperA out from under the reader
    await act(async () => {
      hydrateTaste?.({
        ...createDefaultTasteProfile(),
        interactionCount: 6,
        topicWeights: { Systems: 25 },
      });
    });

    expect(container.querySelector<HTMLElement>('.briefs-v-item--current')?.dataset.briefId).toBe(
      paperA.arxivId,
    );
  });

  it('ignores intermediate scroll positions during programmatic smooth slide transitions', async () => {
    const paperA = makeMultiSlidePaper({
      arxivId: '2612.00301',
      title: 'Smooth Slide Test Paper',
      topic: 'LLMs',
      upvotes: 50,
    });

    await act(async () => {
      root.render(
        <FlowView
          items={[paperA]}
          papers={[]}
          watches={[]}
          tasteProfile={createDefaultTasteProfile()}
          savedArxivSet={new Set()}
          likedSet={new Set()}
          channel="for-you"
          onSaveItem={() => ({ paper: {} as Paper, duplicate: false })}
          onToggleLike={() => {}}
          onOpenPaper={() => {}}
        />,
      );
    });

    const card = container.querySelector<HTMLElement>('.briefs-v-item--current')!;
    const hTrack = card.querySelector<HTMLDivElement>('.briefs-h-track')!;
    mockBoxMetrics(hTrack, 400, 700);

    // Click next slide arrow (triggers smooth scroll to slide 2)
    const nextBtn = card.querySelector<HTMLButtonElement>('button[aria-label="Next slide"]')!;
    await act(async () => {
      nextBtn.click();
    });
    expect(card.querySelector('.flow-dock-counter')?.textContent).toBe('2/4');

    // Simulate intermediate browser scroll event still at 15% across slide 1
    await act(async () => {
      hTrack.scrollLeft = 60;
      hTrack.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
    await flushRaf();

    // Must NOT bounce back to slide 1 mid-animation
    expect(card.querySelector('.flow-dock-counter')?.textContent).toBe('2/4');
  });

  it('opens and closes the figure zoom lightbox on figure slides in Briefs', async () => {
    const paperWithFigure = makeMultiSlidePaper({
      arxivId: '2612.00401',
      title: 'Figure Zoom Paper',
      topic: 'Vision',
      upvotes: 60,
      deck: {
        arxivId: '2612.00401',
        generatedAt: '2026-12-10T00:00:00Z',
        topic: 'Vision',
        paperTitle: 'Figure Zoom Paper',
        kind: 'survey',
        gist: 'A paper with a zoomable overview figure.',
        builder: {
          code: 'Paper only',
          scope: 'Overview',
          baseline: 'Prior work',
          catch: 'Synthetic test',
        },
        slides: [
          { type: 'cover', tag: 'Vision', heading: 'Figure Zoom Paper' },
          {
            type: 'visual',
            tag: 'Figure 1',
            heading: 'Overview architecture diagram',
            mediaUrl: 'https://arxiv.org/html/2612.00401v1/fig1.png',
            mediaKind: 'image',
            caption: 'End-to-end architecture overview.',
            lookAt: 'Follow the left-to-right data flow.',
          },
          {
            type: 'outro',
            tag: 'Takeaways',
            heading: 'Why it matters',
            points: ['Clean visual overview.', 'Zoomable in Briefs.'],
          },
        ],
      },
    });

    await act(async () => {
      root.render(
        <FlowView
          items={[paperWithFigure]}
          papers={[]}
          watches={[]}
          tasteProfile={createDefaultTasteProfile()}
          savedArxivSet={new Set()}
          likedSet={new Set()}
          channel="for-you"
          onSaveItem={() => ({ paper: {} as Paper, duplicate: false })}
          onToggleLike={() => {}}
          onOpenPaper={() => {}}
        />,
      );
    });

    const card = container.querySelector<HTMLElement>('.briefs-v-item--current')!;
    const hTrack = card.querySelector<HTMLDivElement>('.briefs-h-track')!;
    mockBoxMetrics(hTrack, 400, 700);

    const nextBtn = card.querySelector<HTMLButtonElement>('button[aria-label="Next slide"]')!;
    await act(async () => {
      nextBtn.click();
    });

    const zoomBtn = card.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom figure: Overview architecture diagram"]',
    );
    expect(zoomBtn).not.toBeNull();

    await act(async () => {
      zoomBtn!.click();
    });
    expect(container.querySelector('.figure-lightbox-backdrop')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('.figure-lightbox-backdrop')).toBeNull();
  });

  it('uses balanced_v2 policy on cold start so Briefs For You mixes AI Papers and Tech in the top 3', async () => {
    const items: TrendingPaper[] = [
      makeMultiSlidePaper({
        arxivId: 'hn:90001',
        title: 'High-vote HN Systems Story',
        topic: 'Systems',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        upvotes: 1200,
        publishedDate: '2026-12-14',
      }),
      makeMultiSlidePaper({
        arxivId: 'hn:90002',
        title: 'High-vote HN Security Story',
        topic: 'Systems',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        upvotes: 980,
        publishedDate: '2026-12-14',
      }),
      makeMultiSlidePaper({
        arxivId: 'hn:90003',
        title: 'High-vote HN AI Story',
        topic: 'LLMs',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        upvotes: 850,
        publishedDate: '2026-12-14',
      }),
      makeMultiSlidePaper({
        arxivId: '2612.99001',
        title: 'Curated AI Paper Brief',
        topic: 'Agents',
        upvotes: 45,
        publishedDate: '2026-12-13',
      }),
    ];

    await act(async () => {
      root.render(
        <FlowView
          items={items}
          papers={[]}
          watches={[]}
          tasteProfile={createDefaultTasteProfile()}
          savedArxivSet={new Set()}
          likedSet={new Set()}
          channel="for-you"
          onSaveItem={() => ({ paper: {} as Paper, duplicate: false })}
          onToggleLike={() => {}}
          onOpenPaper={() => {}}
        />,
      );
    });

    const renderedIds = Array.from(container.querySelectorAll<HTMLElement>('[data-brief-id]')).map(
      (el) => el.getAttribute('data-brief-id') ?? '',
    );
    const top3 = renderedIds.slice(0, 3);
    expect(top3).toHaveLength(3);
    expect(top3.some((id) => id.startsWith('hn:'))).toBe(true);
    expect(top3.some((id) => !id.startsWith('hn:'))).toBe(true);
  });
});
