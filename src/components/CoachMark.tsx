import { useEffect, useRef } from 'react';
import { ChevronsLeft, ChevronsUp } from 'lucide-react';

export type CoachGesture = 'swipe-left' | 'swipe-up';

interface CoachMarkProps {
  gesture: CoachGesture;
  label: string;
  /**
   * Elements to nudge in the gesture's direction, previewing what the swipe reveals
   * (the next slide, the next card). Touching their container stops the preview.
   */
  getPeekTargets?: () => HTMLElement[];
  /** Restart the preview when this changes (e.g. the card it is drawn on). */
  peekKey?: string;
}

const LOOP_TIMING: KeyframeAnimationOptions = {
  duration: 2400,
  delay: 250,
  iterations: 3,
  easing: 'ease-in-out',
};

/** How far the content tugs, previewing what the swipe reveals. */
const PEEK_OFFSET: Record<CoachGesture, string> = {
  'swipe-left': 'translateX(-56px)',
  'swipe-up': 'translateY(-64px)',
};

/** The ghost touch point travels further than the content, so the direction reads at a glance. */
const TOUCH_TRAVEL: Record<CoachGesture, [string, string]> = {
  'swipe-left': ['translateX(-128px)', 'translateX(-140px)'],
  'swipe-up': ['translateY(-118px)', 'translateY(-130px)'],
};

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * One-time gesture hint drawn over a card: a ghost touch point acts out the swipe
 * while the content tugs the same way, plus a short label. It never takes touches,
 * so doing the gesture straight through it is how it gets dismissed.
 */
export function CoachMark({ gesture, label, getPeekTargets, peekKey }: CoachMarkProps) {
  const touchRef = useRef<HTMLSpanElement | null>(null);
  const getPeekTargetsRef = useRef(getPeekTargets);
  getPeekTargetsRef.current = getPeekTargets;

  useEffect(() => {
    const touch = touchRef.current;
    if (!touch || typeof touch.animate !== 'function' || prefersReducedMotion()) return;

    // Started in one go so the touch point and the content it drags stay in step.
    const [travel, release] = TOUCH_TRAVEL[gesture];
    const animations: Animation[] = [
      touch.animate(
        [
          { opacity: 0, transform: 'scale(1.35)', offset: 0 },
          { opacity: 1, transform: 'scale(1)', offset: 0.12 },
          { opacity: 1, transform: `${travel} scale(1)`, offset: 0.42 },
          { opacity: 0, transform: `${release} scale(0.86)`, offset: 0.58 },
          { opacity: 0, transform: `${release} scale(0.86)`, offset: 1 },
        ],
        { ...LOOP_TIMING, fill: 'both' },
      ),
    ];

    const targets = getPeekTargetsRef.current?.() ?? [];
    const offset = PEEK_OFFSET[gesture];
    for (const el of targets) {
      animations.push(
        el.animate(
          [
            { transform: 'none', offset: 0 },
            { transform: 'none', offset: 0.12 },
            { transform: offset, offset: 0.42 },
            { transform: offset, offset: 0.6 },
            { transform: 'none', offset: 0.85 },
            { transform: 'none', offset: 1 },
          ],
          LOOP_TIMING,
        ),
      );
    }

    // Scroll snapping tracks snap areas as they move, so the container would follow the
    // tug and cancel it out. Hold snapping off on it until the preview ends.
    const root = targets[0]?.parentElement ?? null;
    const snapBefore = root?.style.scrollSnapType ?? '';
    if (root) root.style.scrollSnapType = 'none';
    let snapRestored = !root;
    const restoreSnap = () => {
      if (snapRestored || !root) return;
      snapRestored = true;
      root.style.scrollSnapType = snapBefore;
    };
    animations[animations.length - 1].addEventListener('finish', restoreSnap);

    // The moment someone reaches for the card, hand it back untouched.
    const stop = () => {
      animations.forEach((a) => a.cancel());
      restoreSnap();
    };
    root?.addEventListener('pointerdown', stop, { passive: true });
    root?.addEventListener('touchstart', stop, { passive: true });
    root?.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('keydown', stop);
    return () => {
      stop();
      root?.removeEventListener('pointerdown', stop);
      root?.removeEventListener('touchstart', stop);
      root?.removeEventListener('wheel', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [gesture, peekKey]);

  const Icon = gesture === 'swipe-up' ? ChevronsUp : ChevronsLeft;

  return (
    <div className={`coach-mark coach-mark--${gesture}`} role="status">
      <span ref={touchRef} className="coach-mark-touch" aria-hidden="true" />
      <span className="coach-mark-label">
        <Icon size={15} aria-hidden="true" />
        <span>{label}</span>
      </span>
    </div>
  );
}
