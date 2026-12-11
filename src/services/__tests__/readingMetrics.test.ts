import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeSessionMetricsSummary,
  getReadingMetricsSessionLog,
  isReadingMetricsEnabled,
  READING_METRICS_ENABLED_KEY,
  recordReadingMetric,
  resetReadingMetricsSession,
  sanitizeReadingMetric,
  setReadingMetricsEnabled,
  setReadingMetricsTransport,
} from '../readingMetrics';

beforeEach(() => {
  localStorage.clear();
  resetReadingMetricsSession();
  setReadingMetricsTransport(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetReadingMetricsSession();
  setReadingMetricsTransport(null);
});

describe('readingMetrics (Issue #29)', () => {
  it('defaults to disabled mode (false) and toggles cleanly via localStorage without throwing', () => {
    expect(isReadingMetricsEnabled()).toBe(false);
    expect(localStorage.getItem(READING_METRICS_ENABLED_KEY)).toBeNull();

    setReadingMetricsEnabled(true);
    expect(isReadingMetricsEnabled()).toBe(true);
    expect(localStorage.getItem(READING_METRICS_ENABLED_KEY)).toBe('true');

    setReadingMetricsEnabled(false);
    expect(isReadingMetricsEnabled()).toBe(false);
    expect(localStorage.getItem(READING_METRICS_ENABLED_KEY)).toBe('false');
  });

  it('sends and records nothing when disabled', () => {
    const transport = vi.fn();
    setReadingMetricsTransport(transport);

    const res = recordReadingMetric({
      event: 'discovery_entry',
      surface: 'feed',
      device: 'desktop',
      timestampMs: 1000,
    });

    expect(res).toBeNull();
    expect(getReadingMetricsSessionLog()).toEqual([]);
    expect(transport).not.toHaveBeenCalled();
  });

  it('strictly allowlists events, surfaces (excluding briefs), and strips unexpected personal/content keys', () => {
    expect(
      sanitizeReadingMetric({
        event: 'discovery_entry',
        surface: 'briefs',
        device: 'desktop',
      }),
    ).toBeNull();

    expect(
      sanitizeReadingMetric({
        event: 'unknown_event',
        surface: 'feed',
        device: 'desktop',
      }),
    ).toBeNull();

    const clean = sanitizeReadingMetric({
      event: 'no_results',
      surface: 'topics',
      device: 'mobile',
      inputType: 'arxiv_url',
      timestampMs: 2500,
      url: 'https://arxiv.org/abs/2612.17172',
      query: 'secret search query',
      notes: 'personal note',
      watchTerms: 'proprietary keywords',
      title: 'Paper Title',
      arxivId: '2612.17172',
      clientId: 'user-uuid-123',
      userId: 'u-999',
    });

    expect(clean).toEqual({
      event: 'no_results',
      surface: 'topics',
      device: 'mobile',
      inputType: 'arxiv_url',
      timestampMs: 2500,
    });
    expect(Object.keys(clean ?? {}).sort()).toEqual([
      'device',
      'event',
      'inputType',
      'surface',
      'timestampMs',
    ]);

    const invalidInputType = sanitizeReadingMetric({
      event: 'source_open',
      surface: 'shared_link',
      device: 'iPhone Mozilla/5.0',
      inputType: 'https://evil.example',
      timestampMs: 3000,
    });
    expect(invalidInputType).toEqual({
      event: 'source_open',
      surface: 'shared_link',
      device: 'desktop',
      timestampMs: 3000,
    });
  });

  it('deduplicates discovery_entry per surface/session, prevents duplicate saves, and never throws on transport errors', () => {
    setReadingMetricsEnabled(true);
    const transport = vi.fn(() => {
      throw new Error('network error');
    });
    setReadingMetricsTransport(transport);

    const e1 = recordReadingMetric({ event: 'discovery_entry', surface: 'feed', timestampMs: 100 });
    const e1Dup = recordReadingMetric({
      event: 'discovery_entry',
      surface: 'feed',
      timestampMs: 200,
    });
    const e2 = recordReadingMetric({ event: 'discovery_entry', surface: 'radar', timestampMs: 300 });

    expect(e1).not.toBeNull();
    expect(e1Dup).toBeNull();
    expect(e2).not.toBeNull();

    const s1 = recordReadingMetric(
      { event: 'save_success', surface: 'feed', timestampMs: 400 },
      { dedupeKey: '2612.17172' },
    );
    const s1Dup = recordReadingMetric(
      { event: 'save_success', surface: 'feed', timestampMs: 500 },
      { dedupeKey: ' 2612.17172 ' },
    );
    const s2 = recordReadingMetric(
      { event: 'save_success', surface: 'feed', timestampMs: 600 },
      { dedupeKey: '2612.17181' },
    );

    expect(s1).not.toBeNull();
    expect(s1Dup).toBeNull();
    expect(s2).not.toBeNull();

    const log = getReadingMetricsSessionLog();
    expect(log).toHaveLength(4);
    expect(transport).toHaveBeenCalledTimes(4);
    // Ephemeral in-memory log only: localStorage has only the boolean toggle key
    expect(Object.keys(localStorage)).toEqual([READING_METRICS_ENABLED_KEY]);
  });

  it('computes session metrics summary with hasUsefulAction, timeToFirstUsefulActionMs, and countsByEvent', () => {
    const empty = computeSessionMetricsSummary([]);
    expect(empty).toEqual({
      hasUsefulAction: false,
      timeToFirstUsefulActionMs: null,
      countsByEvent: {
        discovery_entry: 0,
        source_open: 0,
        code_open: 0,
        save_success: 0,
        explicit_follow: 0,
        no_results: 0,
        share_initiated: 0,
      },
    });

    const noUseful = computeSessionMetricsSummary([
      { event: 'discovery_entry', surface: 'feed', device: 'desktop', timestampMs: 1000 },
      { event: 'no_results', surface: 'feed', device: 'desktop', inputType: 'text', timestampMs: 2200 },
    ]);
    expect(noUseful.hasUsefulAction).toBe(false);
    expect(noUseful.timeToFirstUsefulActionMs).toBeNull();
    expect(noUseful.countsByEvent.discovery_entry).toBe(1);
    expect(noUseful.countsByEvent.no_results).toBe(1);

    const useful = computeSessionMetricsSummary([
      { event: 'save_success', surface: 'feed', device: 'mobile', timestampMs: 4500 },
      { event: 'discovery_entry', surface: 'feed', device: 'mobile', timestampMs: 1000 },
      { event: 'share_initiated', surface: 'feed', device: 'mobile', timestampMs: 6000 },
    ]);
    expect(useful.hasUsefulAction).toBe(true);
    expect(useful.timeToFirstUsefulActionMs).toBe(3500);
    expect(useful.countsByEvent.discovery_entry).toBe(1);
    expect(useful.countsByEvent.save_success).toBe(1);
    expect(useful.countsByEvent.share_initiated).toBe(1);
  });
});
