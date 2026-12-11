import { memo } from 'react';
import type { CoverMotif } from '../services/deckBuilder';

interface DeckCoverArtProps {
  motif: CoverMotif;
  seedKey: string;
}

/**
 * Luminous procedural cover artwork rendered in the upper band of deep cover slides.
 * Uses each paper's `--deck-glow` and `--deck-deep` tokens so every deck feels vivid
 * and distinct in both Light and Dark modes without raster asset weight.
 */
export const DeckCoverArt = memo(function DeckCoverArt({ motif, seedKey }: DeckCoverArtProps) {
  const safeId = seedKey.replace(/[^a-zA-Z0-9]/g, '');
  const fadeId = `cover-fade-${safeId}`;
  const glowId = `cover-glow-${safeId}`;

  return (
    <svg
      className="post-cover-art"
      viewBox="0 0 400 280"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={glowId} cx="76%" cy="28%" r="58%">
          <stop offset="0%" stopColor="var(--deck-glow)" stopOpacity="0.42" />
          <stop offset="45%" stopColor="var(--deck-glow)" stopOpacity="0.14" />
          <stop offset="100%" stopColor="var(--deck-glow)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--deck-deep)" stopOpacity="0.06" />
          <stop offset="58%" stopColor="var(--deck-deep)" stopOpacity="0.56" />
          <stop offset="100%" stopColor="var(--deck-deep)" stopOpacity="1" />
        </linearGradient>
      </defs>

      <rect width="400" height="280" fill={`url(#${glowId})`} />

      {motif === 'orbit' && (
        <g fill="none" stroke="var(--deck-glow)">
          <ellipse
            cx="286"
            cy="96"
            rx="56"
            ry="34"
            transform="rotate(-14 286 96)"
            strokeWidth="1.2"
            strokeOpacity="0.38"
          />
          <ellipse
            cx="286"
            cy="96"
            rx="112"
            ry="66"
            transform="rotate(-14 286 96)"
            strokeWidth="1"
            strokeDasharray="4 6"
            strokeOpacity="0.28"
          />
          <ellipse
            cx="286"
            cy="96"
            rx="174"
            ry="102"
            transform="rotate(-14 286 96)"
            strokeWidth="0.9"
            strokeOpacity="0.18"
          />
          <circle cx="286" cy="96" r="34" fill={`url(#${glowId})`} stroke="none" />
          <circle cx="234" cy="134" r="4.5" fill="var(--deck-glow)" fillOpacity="0.72" stroke="none" />
          <circle cx="352" cy="70" r="3.4" fill="var(--deck-glow)" fillOpacity="0.55" stroke="none" />
          <circle cx="156" cy="108" r="2.8" fill="var(--deck-glow)" fillOpacity="0.42" stroke="none" />
        </g>
      )}

      {motif === 'grid' && (
        <g stroke="var(--deck-glow)" strokeOpacity="0.2" fill="none">
          {[0, 1, 2, 3, 4].map((row) =>
            [0, 1, 2, 3, 4, 5, 6].map((col) => {
              const x = 64 + col * 52;
              const y = -8 + row * 52;
              const mode = (row * 3 + col * 5) % 4;
              return (
                <g key={`${row}-${col}`}>
                  <rect x={x} y={y} width="52" height="52" strokeWidth="0.75" />
                  {mode === 0 && (
                    <path
                      d={`M ${x} ${y + 52} A 52 52 0 0 1 ${x + 52} ${y} L ${x + 52} ${y + 52} Z`}
                      stroke="none"
                      fill="var(--deck-glow)"
                      fillOpacity="0.22"
                    />
                  )}
                  {mode === 2 && (
                    <path
                      d={`M ${x} ${y} A 52 52 0 0 1 ${x + 52} ${y + 52} L ${x} ${y + 52} Z`}
                      stroke="none"
                      fill="var(--deck-glow)"
                      fillOpacity="0.12"
                    />
                  )}
                </g>
              );
            }),
          )}
        </g>
      )}

      {motif === 'halftone' && (
        <g fill="var(--deck-glow)">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((row) =>
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((col) => {
              const cx = 42 + col * 34;
              const cy = 16 + row * 28;
              const dist = Math.hypot(cx - 332, cy - 72);
              const r = Math.max(1.1, 6.8 - dist / 46);
              const opacity = Math.max(0.05, 0.54 - dist / 520);
              return <circle key={`${row}-${col}`} cx={cx} cy={cy} r={r} fillOpacity={opacity} />;
            }),
          )}
        </g>
      )}

      {motif === 'contour' && (
        <g fill="none" stroke="var(--deck-glow)">
          <path d="M -20 26 C 95 104, 215 12, 420 84" strokeWidth="1.35" strokeOpacity="0.34" />
          <path d="M -20 58 C 100 138, 224 44, 420 118" strokeWidth="1.2" strokeOpacity="0.27" />
          <path d="M -20 92 C 105 170, 232 78, 420 152" strokeWidth="1.1" strokeOpacity="0.21" />
          <path d="M -20 128 C 110 202, 240 114, 420 188" strokeWidth="0.95" strokeOpacity="0.15" />
          <path d="M -20 166 C 118 236, 250 152, 420 224" strokeWidth="0.85" strokeOpacity="0.1" />
        </g>
      )}

      {motif === 'strata' && (
        <g fill="var(--deck-glow)">
          {[0, 1, 2, 3, 4, 5, 6].map((band) => {
            const y = 14 + band * 34;
            const h = Math.max(8, 26 - band * 2.5);
            const op = Math.max(0.05, 0.24 - band * 0.028);
            const offset = (band % 2) * 36;
            return (
              <rect
                key={band}
                x={offset}
                y={y}
                width={400 - offset * 0.5}
                height={h}
                rx="2"
                fillOpacity={op}
              />
            );
          })}
        </g>
      )}

      <rect width="400" height="280" fill={`url(#${fadeId})`} />
    </svg>
  );
});
