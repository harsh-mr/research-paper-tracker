import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SharePostSheet } from '../../components/SharePostSheet';
import type { ShareablePost } from '../sharePost';
import {
  downloadResultCard,
  renderResultCardSvg,
  wrapCardLines,
} from '../shareCardCanvas';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;
const originalImage = globalThis.Image;
const originalNavigatorShare = navigator.share;
const originalClipboard = navigator.clipboard;

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.restoreAllMocks();
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
  globalThis.Image = originalImage;
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    writable: true,
    value: originalNavigatorShare,
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    writable: true,
    value: originalClipboard,
  });
});

describe('wrapCardLines', () => {
  it('wraps long academic titles without mid-word clipping or line overflow', () => {
    const title =
      'Fault Limits of Key-Bound Masked Publication for ML-DSA-44: Cross-ISA Counterexamples, Key Recovery, and a Hardened Release Decision';
    const lines = wrapCardLines(title, 34, 4);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.length).toBeLessThanOrEqual(4);
    for (const line of lines) {
      expect(Array.from(line).length).toBeLessThanOrEqual(34);
    }

    const capped = wrapCardLines(title, 30, 2);
    expect(capped).toHaveLength(2);
    expect(capped[1].endsWith('…')).toBe(true);
    expect(Array.from(capped[1]).length).toBeLessThanOrEqual(30);
    // Should not cut "ML-DSA-44:" or "Counterexamples" in half at word end
    expect(capped[0]).not.toMatch(/Publ$/);
  });

  it('handles non-ASCII accented Unicode, surrogate pairs, CJK, and long URLs cleanly', () => {
    const accented = 'Bielik 11B v3.2: Łukasz Flis, Asbjørn Munk & Amélie Royer — café naïve';
    const accentedLines = wrapCardLines(accented, 28, 4);
    for (const line of accentedLines) {
      expect(Array.from(line).length).toBeLessThanOrEqual(28);
    }
    expect(accentedLines.join(' ')).toContain('Łukasz');
    expect(accentedLines.join(' ')).toContain('Asbjørn');

    const cjk = '大規模言語モデルにおける推論時の計算スケーリングに関する包括的調査研究';
    const cjkLines = wrapCardLines(cjk, 12, 4);
    expect(cjkLines.length).toBeLessThanOrEqual(4);
    for (const line of cjkLines) {
      expect(Array.from(line).length).toBeLessThanOrEqual(12);
    }

    const url =
      'https://quantafeed.com/?paper=blog-cloudflare:blog-cloudflare-com-open-sourcing-infire&slide=3';
    const urlLines = wrapCardLines(url, 48, 2);
    expect(urlLines).toHaveLength(2);
    for (const line of urlLines) {
      expect(Array.from(line).length).toBeLessThanOrEqual(48);
    }
    expect(urlLines.join('')).toBe(url);
  });
});

describe('renderResultCardSvg', () => {
  it('renders a 1080x1350 self-contained SVG with BrandMark, XML escaping, metric, caveat, and slide URL', () => {
    const post: ShareablePost = {
      postId: '2612.14777',
      title: 'Agents <Work> & Eval: A "Fast" Study\'s View',
      summary: 'Full fallback summary',
      finding: 'Cuts cost by 2.4× & boosts pass@1 across benchmarks.',
      caveat: 'Evaluated on <synthetic> runs only.',
      metricValue: '69.6%',
      metricLabel: 'Pass@1 on Workday & Tool-Use',
      metricBaseline: 'vs 55.4% baseline',
      authorsLine: 'Asbjørn Munk, Łukasz Flis et al.',
      publishedDate: '2026-12-10',
      sourceLabel: 'arXiv:2612.14777',
      topic: 'Agents',
      slideIndex: 2,
      slideCount: 6,
      enableConciseCard: true,
    };

    const svg = renderResultCardSvg(post, 'https://quantafeed.com/?paper=2612.14777&slide=3');
    expect(svg).toContain('width="1080"');
    expect(svg).toContain('height="1350"');
    expect(svg).toContain('viewBox="0 0 1080 1350"');
    // Embedded Quanta Feed BrandMark SVG path
    expect(svg).toContain('M35.53 13.36');
    expect(svg).toContain('#D64218');
    // Zero external network fetches
    expect(svg).not.toMatch(/<image\b/i);
    expect(svg).not.toMatch(/@import/i);
    expect(svg).not.toContain('fonts.googleapis.com');
    // XML escaping
    expect(svg).toContain('Agents &lt;Work&gt; &amp; Eval: A &quot;Fast&quot; Study&apos;s View');
    expect(svg).toContain('Evaluated on &lt;synthetic&gt; runs only.');
    expect(svg).toContain('https://quantafeed.com/?paper=2612.14777&amp;slide=3');
    // Metric and caveat present
    expect(svg).toContain('69.6%');
    expect(svg).toContain('CAVEAT');
    expect(svg).toContain('KEY FINDING');
    // Parses cleanly as valid XML
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
  });

  it('omits metric box for surveys and metric-less posts without inventing a metric', () => {
    const surveyPost: ShareablePost = {
      postId: '2612.17181',
      title: '3D Coding: Foundations, Representations, Methods, Benchmarks, and Applications',
      summary: 'This 115-page survey unifies 3D coding across 500+ methods.',
      finding: 'This 115-page survey unifies 3D coding across 500+ methods.',
      caveat: 'Purposive survey; includes 2025–2026 preprints without kappa coding.',
      sourceLabel: 'arXiv:2612.17181',
      topic: 'Video & 3D',
      enableConciseCard: true,
    };

    const svg = renderResultCardSvg(surveyPost, 'https://quantafeed.com/?paper=2612.17181');
    expect(svg).toContain('3D Coding:');
    expect(svg).toContain('This 115-page survey');
    expect(svg).toContain('CAVEAT');
    // No dark metric box (only the top 10px bar, BrandMark rect, and topic pill use palette.deep)
    expect(svg).not.toContain('Pass@1');
    expect(svg).not.toContain('font-size="46"');
  });
});

describe('downloadResultCard', () => {
  it('falls back to downloading an SVG card when Canvas 2D or Image is unavailable', async () => {
    const createdBlobs: Blob[] = [];
    const clickedDownloads: string[] = [];

    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      createdBlobs.push(blob as Blob);
      return 'blob:quanta-svg-test';
    });
    URL.revokeObjectURL = vi.fn();

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        const anchor = el as HTMLAnchorElement;
        vi.spyOn(anchor, 'click').mockImplementation(() => {
          clickedDownloads.push(anchor.download);
        });
      }
      if (tagName.toLowerCase() === 'canvas') {
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(null);
      }
      return el;
    });

    const post: ShareablePost = {
      postId: '2612.17181',
      title: '3D Coding Survey',
      summary: 'Unifies 3D coding methods.',
      finding: 'Unifies 3D coding methods.',
      sourceLabel: 'arXiv:2612.17181',
      topic: 'Video & 3D',
    };

    const res = await downloadResultCard(post, 'https://quantafeed.com/?paper=2612.17181');
    expect(res).toEqual({ ok: true, format: 'svg' });
    expect(clickedDownloads).toEqual(['2612-17181-quanta.svg']);
    expect(createdBlobs[0]?.type).toContain('image/svg+xml');
  });

  it('downloads PNG when Canvas 2D rasterization and toBlob succeed', async () => {
    const clickedDownloads: string[] = [];
    URL.createObjectURL = vi.fn(() => 'blob:quanta-png-test');
    URL.revokeObjectURL = vi.fn();

    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image;

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        const anchor = el as HTMLAnchorElement;
        vi.spyOn(anchor, 'click').mockImplementation(() => {
          clickedDownloads.push(anchor.download);
        });
      }
      if (tagName.toLowerCase() === 'canvas') {
        const canvas = el as HTMLCanvasElement;
        vi.spyOn(canvas, 'getContext').mockReturnValue({
          drawImage: vi.fn(),
        } as unknown as CanvasRenderingContext2D);
        vi.spyOn(canvas, 'toBlob').mockImplementation((cb) => {
          cb(new Blob(['png-bytes'], { type: 'image/png' }));
        });
      }
      return el;
    });

    const post: ShareablePost = {
      postId: '2612.14777',
      title: 'Object Anchor',
      summary: 'Consistent video rendering.',
      metricValue: '71.3',
      sourceLabel: 'arXiv:2612.14777',
      topic: 'Video & 3D',
    };

    const res = await downloadResultCard(post, 'https://quantafeed.com/?paper=2612.14777');
    expect(res).toEqual({ ok: true, format: 'png' });
    expect(clickedDownloads).toEqual(['2612-14777-quanta.png']);
  });

  it('falls back to SVG when Image errors or canvas.toBlob returns null, and returns none when Blob URL is unavailable', async () => {
    const clickedDownloads: string[] = [];
    URL.createObjectURL = vi.fn(() => 'blob:quanta-fallback');
    URL.revokeObjectURL = vi.fn();

    class ErrorImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    globalThis.Image = ErrorImage as unknown as typeof Image;

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        const anchor = el as HTMLAnchorElement;
        vi.spyOn(anchor, 'click').mockImplementation(() => {
          clickedDownloads.push(anchor.download);
        });
      }
      if (tagName.toLowerCase() === 'canvas') {
        const canvas = el as HTMLCanvasElement;
        vi.spyOn(canvas, 'getContext').mockReturnValue({
          drawImage: vi.fn(),
        } as unknown as CanvasRenderingContext2D);
        vi.spyOn(canvas, 'toBlob').mockImplementation((cb) => cb(null));
      }
      return el;
    });

    const post: ShareablePost = {
      postId: 'hn:43210987',
      title: 'Fast Rust Server',
      summary: 'High throughput HTTP.',
      sourceLabel: 'Hacker News',
    };

    const res = await downloadResultCard(post, 'https://quantafeed.com/?paper=hn:43210987');
    expect(res).toEqual({ ok: true, format: 'svg' });
    expect(clickedDownloads).toEqual(['hn-43210987-quanta.svg']);

    URL.createObjectURL = undefined as unknown as typeof URL.createObjectURL;
    const failed = await downloadResultCard(post, 'https://quantafeed.com/?paper=hn:43210987');
    expect(failed).toEqual({ ok: false, format: 'none' });
  });
});

describe('SharePostSheet', () => {
  it('supports concise format toggle, live share text preview with &slide=3, and lazy Download card', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    URL.createObjectURL = vi.fn(() => 'blob:mock-card');
    URL.revokeObjectURL = vi.fn();
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {});
      }
      if (tagName.toLowerCase() === 'canvas') {
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(null);
      }
      return el;
    });

    const onClose = vi.fn();
    const onNotify = vi.fn();
    const onShareAction = vi.fn();

    const target: ShareablePost = {
      postId: '2612.14777',
      title: 'Object Anchor for Video',
      summary: 'Fallback summary',
      finding: 'Improves instance identity across long video generations.',
      caveat: 'Indoor scenes only.',
      sourceLabel: 'arXiv:2612.14777',
      topic: 'Video & 3D',
      slideIndex: 2,
      slideCount: 5,
      enableConciseCard: true,
    };

    await act(async () => {
      root.render(
        createElement(SharePostSheet, {
          target,
          onClose,
          onNotify,
          onShareAction,
        }),
      );
    });

    const preview = container.querySelector('[data-testid="share-live-preview"]');
    expect(preview).not.toBeNull();
    expect(preview?.textContent).toContain('Improves instance identity across long video generations.');
    expect(preview?.textContent).toContain('Caveat: Indoor scenes only.');
    expect(preview?.textContent).toContain('Source: arXiv:2612.14777');

    // Toggle slide checkbox -> preview and permalink input immediately show &slide=3
    const slideCheckbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(slideCheckbox).not.toBeNull();
    await act(async () => {
      slideCheckbox!.click();
    });
    const urlInput = container.querySelector<HTMLInputElement>('#share-permalink-input');
    expect(urlInput?.value).toContain('&slide=3');
    expect(preview?.textContent).toContain('&slide=3');

    // Toggle to Standard and back to Concise
    const standardBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Standard',
    );
    expect(standardBtn).toBeDefined();
    await act(async () => {
      standardBtn!.click();
    });
    expect(preview?.textContent).toContain('Fallback summary');
    expect(preview?.textContent).not.toContain('Caveat: Indoor scenes only.');

    const conciseBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Concise',
    );
    await act(async () => {
      conciseBtn!.click();
    });
    expect(preview?.textContent).toContain('Caveat: Indoor scenes only.');

    // Click Download card -> dynamically loads shareCardCanvas & falls back to SVG in jsdom
    const downloadBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Download card'),
    );
    expect(downloadBtn).toBeDefined();
    await act(async () => {
      downloadBtn!.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onShareAction).toHaveBeenCalledWith('download_card');
    expect(onNotify).toHaveBeenCalledWith('Downloaded share card (SVG)');

    // Copy link & Copy + summary actions invoke onShareAction with exact channels
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: { writeText: writeTextSpy },
    });

    const copyLinkBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Copy link'),
    );
    const copySummaryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Copy + summary'),
    );
    await act(async () => {
      copyLinkBtn!.click();
      await Promise.resolve();
    });
    expect(onShareAction).toHaveBeenCalledWith('copy_link');
    expect(writeTextSpy).toHaveBeenCalledWith(urlInput?.value);

    await act(async () => {
      copySummaryBtn!.click();
      await Promise.resolve();
    });
    expect(onShareAction).toHaveBeenCalledWith('copy_summary');
    expect(writeTextSpy).toHaveBeenLastCalledWith(preview?.textContent);

    // Social channel links invoke onShareAction
    for (const label of ['WhatsApp', 'Post on X', 'LinkedIn', 'Email']) {
      const link = Array.from(container.querySelectorAll('a')).find((a) =>
        a.textContent?.includes(label),
      );
      expect(link).toBeDefined();
      await act(async () => {
        link!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
    }
    expect(onShareAction).toHaveBeenCalledWith('whatsapp');
    expect(onShareAction).toHaveBeenCalledWith('x');
    expect(onShareAction).toHaveBeenCalledWith('linkedin');
    expect(onShareAction).toHaveBeenCalledWith('email');

    await act(async () => {
      root.unmount();
    });
  });

  it('produces NO success toast and does NOT invoke onShareAction when native share is cancelled (AbortError)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: { writeText: writeTextSpy },
    });

    const shareSpy = vi
      .fn()
      .mockRejectedValue(new DOMException('Share canceled', 'AbortError'));
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: shareSpy,
    });

    const onClose = vi.fn();
    const onNotify = vi.fn();
    const onShareAction = vi.fn();

    await act(async () => {
      root.render(
        createElement(SharePostSheet, {
          target: {
            postId: '2612.14777',
            title: 'Object Anchor',
            summary: 'Consistent rendering.',
            sourceLabel: 'arXiv:2612.14777',
            enableConciseCard: true,
          },
          onClose,
          onNotify,
          onShareAction,
        }),
      );
    });

    const nativeBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Share via…'),
    );
    expect(nativeBtn).toBeDefined();

    await act(async () => {
      nativeBtn!.click();
      await Promise.resolve();
    });

    expect(shareSpy).toHaveBeenCalledTimes(1);
    expect(writeTextSpy).not.toHaveBeenCalled();
    expect(onNotify).not.toHaveBeenCalled();
    expect(onShareAction).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Verify native share success invokes onShareAction('native') and onClose
    shareSpy.mockResolvedValueOnce(undefined);
    await act(async () => {
      nativeBtn!.click();
      await Promise.resolve();
    });
    expect(onShareAction).toHaveBeenCalledWith('native');
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
  });

  it('keeps standard Briefs behavior unchanged when enableConciseCard is falsy', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(SharePostSheet, {
          target: {
            postId: '2612.14777',
            title: 'Object Anchor',
            summary: 'Standard summary text.',
            sourceLabel: 'arXiv:2612.14777',
            slideIndex: 1,
            slideCount: 4,
          },
          onClose: vi.fn(),
        }),
      );
    });

    expect(container.querySelector('[role="group"][aria-label="Share format"]')).toBeNull();
    expect(container.querySelector('[data-testid="share-live-preview"]')).toBeNull();
    expect(
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Download card'),
      ),
    ).toBeUndefined();
    expect(container.querySelector('.share-slide-toggle')?.textContent).toContain('Slide 2');

    await act(async () => {
      root.unmount();
    });
  });
});
