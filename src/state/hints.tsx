import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  HINT_IDS,
  loadOnboarding,
  markHintLearned,
  type HintId,
  type LearnedHints,
} from '../services/onboarding';

/** Quiet gap after a hint is learned, so the next one never chases the last. */
const HINT_COOLDOWN_MS = 1400;

interface HintContextValue {
  activeId: HintId | null;
  learned: LearnedHints;
  request: (id: HintId) => void;
  withdraw: (id: HintId) => void;
  learn: (id: HintId) => void;
}

const HintContext = createContext<HintContextValue | null>(null);

/**
 * Coordinates first-run hints: at most one on screen, in HINT_IDS priority order,
 * with a short pause after each one is learned.
 */
export function HintProvider({ children }: { children: ReactNode }) {
  const [learned, setLearned] = useState<LearnedHints>(() => loadOnboarding().learned);
  const learnedRef = useRef(learned);
  learnedRef.current = learned;
  const [requested, setRequested] = useState<ReadonlySet<HintId>>(() => new Set());
  const [activeId, setActiveId] = useState<HintId | null>(null);
  const [coolingDown, setCoolingDown] = useState(false);

  const request = useCallback((id: HintId) => {
    setRequested((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, []);

  const withdraw = useCallback((id: HintId) => {
    setRequested((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const learn = useCallback((id: HintId) => {
    if (learnedRef.current[id]) return;
    const record = markHintLearned(id);
    learnedRef.current = record.learned;
    setLearned(record.learned);
  }, []);

  // Release the active hint once it is learned or no longer wanted.
  useEffect(() => {
    if (!activeId) return;
    if (learned[activeId]) {
      setActiveId(null);
      setCoolingDown(true);
    } else if (!requested.has(activeId)) {
      setActiveId(null);
    }
  }, [activeId, learned, requested]);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = window.setTimeout(() => setCoolingDown(false), HINT_COOLDOWN_MS);
    return () => window.clearTimeout(timer);
  }, [coolingDown]);

  // Promote the highest-priority waiting hint when the stage is free.
  useEffect(() => {
    if (activeId || coolingDown) return;
    const next = HINT_IDS.find((id) => requested.has(id) && !learned[id]);
    if (next) setActiveId(next);
  }, [activeId, coolingDown, requested, learned]);

  const value = useMemo<HintContextValue>(
    () => ({ activeId, learned, request, withdraw, learn }),
    [activeId, learned, request, withdraw, learn],
  );

  return <HintContext.Provider value={value}>{children}</HintContext.Provider>;
}

/**
 * Ask to show a hint while `eligible` holds. The request is only made after the
 * situation has held for `delayMs`, so a hint waits for a pause instead of
 * interrupting. Outside a HintProvider no hint ever shows.
 */
export function useHint(id: HintId, eligible: boolean, delayMs = 0): { visible: boolean } {
  const ctx = useContext(HintContext);
  const request = ctx?.request;
  const withdraw = ctx?.withdraw;
  const isLearned = ctx ? Boolean(ctx.learned[id]) : true;

  useEffect(() => {
    if (!request || !withdraw || !eligible || isLearned) return;
    const timer = window.setTimeout(() => request(id), delayMs);
    return () => {
      window.clearTimeout(timer);
      withdraw(id);
    };
  }, [request, withdraw, id, eligible, isLearned, delayMs]);

  return { visible: !isLearned && ctx?.activeId === id };
}

/** Record that a hint's gesture was performed, whether or not the hint was showing. */
export function useLearnHint(): (id: HintId) => void {
  const learn = useContext(HintContext)?.learn;
  return useCallback((id: HintId) => learn?.(id), [learn]);
}
