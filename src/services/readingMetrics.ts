export type ReadingMetricEventName =
  | 'discovery_entry'
  | 'source_open'
  | 'code_open'
  | 'save_success'
  | 'explicit_follow'
  | 'no_results'
  | 'share_initiated';

export type ReadingMetricSurface = 'feed' | 'topics' | 'radar' | 'library' | 'shared_link';

export type ReadingMetricDevice = 'mobile' | 'desktop';

export type ReadingMetricInputType =
  | 'text'
  | 'arxiv_id'
  | 'arxiv_url'
  | 'hf_url'
  | 'quanta_url'
  | 'doi'
  | 'url';

export interface ReadingMetricEvent {
  event: ReadingMetricEventName;
  surface: ReadingMetricSurface;
  device: ReadingMetricDevice;
  inputType?: ReadingMetricInputType;
  timestampMs: number;
}

export interface RecordReadingMetricOptions {
  dedupeKey?: string;
}

export type ReadingMetricTransport = (event: ReadingMetricEvent) => void;

export interface SessionMetricsSummary {
  hasUsefulAction: boolean;
  timeToFirstUsefulActionMs: number | null;
  countsByEvent: Record<ReadingMetricEventName, number>;
}

export const READING_METRICS_ENABLED_KEY = 'quanta.metrics_enabled';

const ALLOWED_EVENTS = new Set<ReadingMetricEventName>([
  'discovery_entry',
  'source_open',
  'code_open',
  'save_success',
  'explicit_follow',
  'no_results',
  'share_initiated',
]);

const ALLOWED_SURFACES = new Set<ReadingMetricSurface>([
  'feed',
  'topics',
  'radar',
  'library',
  'shared_link',
]);

const ALLOWED_DEVICES = new Set<ReadingMetricDevice>(['mobile', 'desktop']);

const ALLOWED_INPUT_TYPES = new Set<ReadingMetricInputType>([
  'text',
  'arxiv_id',
  'arxiv_url',
  'hf_url',
  'quanta_url',
  'doi',
  'url',
]);

const USEFUL_ACTION_EVENTS = new Set<ReadingMetricEventName>([
  'source_open',
  'code_open',
  'save_success',
  'explicit_follow',
  'share_initiated',
]);

const sessionEvents: ReadingMetricEvent[] = [];
const seenDiscoverySurfaces = new Set<ReadingMetricSurface>();
const seenSaveKeys = new Set<string>();
let activeTransport: ReadingMetricTransport | null = null;

function inferDefaultDevice(): ReadingMetricDevice {
  try {
    if (typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
      return window.innerWidth < 768 ? 'mobile' : 'desktop';
    }
  } catch {
    // ignore
  }
  return 'desktop';
}

export function isReadingMetricsEnabled(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(READING_METRICS_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setReadingMetricsEnabled(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(READING_METRICS_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors; never throw
  }
}

export function setReadingMetricsTransport(transport: ReadingMetricTransport | null): void {
  activeTransport = transport;
}

export function sanitizeReadingMetric(raw: unknown): ReadingMetricEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.event !== 'string' || !ALLOWED_EVENTS.has(obj.event as ReadingMetricEventName)) {
    return null;
  }
  if (
    typeof obj.surface !== 'string' ||
    !ALLOWED_SURFACES.has(obj.surface as ReadingMetricSurface)
  ) {
    return null;
  }

  const device: ReadingMetricDevice =
    typeof obj.device === 'string' && ALLOWED_DEVICES.has(obj.device as ReadingMetricDevice)
      ? (obj.device as ReadingMetricDevice)
      : inferDefaultDevice();

  const timestampMs =
    typeof obj.timestampMs === 'number' &&
    Number.isFinite(obj.timestampMs) &&
    obj.timestampMs >= 0
      ? obj.timestampMs
      : Date.now();

  const sanitized: ReadingMetricEvent = {
    event: obj.event as ReadingMetricEventName,
    surface: obj.surface as ReadingMetricSurface,
    device,
    timestampMs,
  };

  if (
    typeof obj.inputType === 'string' &&
    ALLOWED_INPUT_TYPES.has(obj.inputType as ReadingMetricInputType)
  ) {
    sanitized.inputType = obj.inputType as ReadingMetricInputType;
  }

  return sanitized;
}

export function recordReadingMetric(
  raw: Record<string, unknown>,
  options: RecordReadingMetricOptions = {},
): ReadingMetricEvent | null {
  try {
    if (!isReadingMetricsEnabled()) {
      return null;
    }

    const event = sanitizeReadingMetric(raw);
    if (!event) return null;

    if (event.event === 'discovery_entry') {
      if (seenDiscoverySurfaces.has(event.surface)) {
        return null;
      }
      seenDiscoverySurfaces.add(event.surface);
    }

    if (event.event === 'save_success') {
      const rawKey =
        typeof options.dedupeKey === 'string'
          ? options.dedupeKey
          : typeof raw.dedupeKey === 'string'
            ? raw.dedupeKey
            : '';
      const normalizedKey = rawKey.trim().toLowerCase();
      if (normalizedKey) {
        if (seenSaveKeys.has(normalizedKey)) {
          return null;
        }
        seenSaveKeys.add(normalizedKey);
      }
    }

    sessionEvents.push(event);

    if (activeTransport) {
      try {
        activeTransport({ ...event });
      } catch {
        // transport failures must never throw or block navigation
      }
    }

    return event;
  } catch {
    return null;
  }
}

export function getReadingMetricsSessionLog(): ReadingMetricEvent[] {
  return sessionEvents.map((e) => ({ ...e }));
}

export function resetReadingMetricsSession(): void {
  sessionEvents.length = 0;
  seenDiscoverySurfaces.clear();
  seenSaveKeys.clear();
}

export function computeSessionMetricsSummary(
  events: readonly ReadingMetricEvent[],
): SessionMetricsSummary {
  const countsByEvent: Record<ReadingMetricEventName, number> = {
    discovery_entry: 0,
    source_open: 0,
    code_open: 0,
    save_success: 0,
    explicit_follow: 0,
    no_results: 0,
    share_initiated: 0,
  };

  const validEvents: ReadingMetricEvent[] = [];
  for (const raw of events) {
    const clean = sanitizeReadingMetric(raw);
    if (!clean) continue;
    validEvents.push(clean);
    countsByEvent[clean.event]++;
  }

  if (validEvents.length === 0) {
    return {
      hasUsefulAction: false,
      timeToFirstUsefulActionMs: null,
      countsByEvent,
    };
  }

  const sorted = [...validEvents].sort((a, b) => a.timestampMs - b.timestampMs);
  const firstUseful = sorted.find((e) => USEFUL_ACTION_EVENTS.has(e.event));

  if (!firstUseful) {
    return {
      hasUsefulAction: false,
      timeToFirstUsefulActionMs: null,
      countsByEvent,
    };
  }

  const baselineEvent =
    sorted.find(
      (e) => e.event === 'discovery_entry' && e.timestampMs <= firstUseful.timestampMs,
    ) ?? sorted[0];

  return {
    hasUsefulAction: true,
    timeToFirstUsefulActionMs: Math.max(0, firstUseful.timestampMs - baselineEvent.timestampMs),
    countsByEvent,
  };
}
