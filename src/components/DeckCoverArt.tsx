import type { CoverMotif } from '../services/deckBuilder';

interface DeckCoverArtProps {
  motif: CoverMotif;
  seedKey: string;
}

export function DeckCoverArt({ motif, seedKey }: DeckCoverArtProps) {
  const gradId = `cover-fade-${seedKey.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <svg
      className="post-cover-art"
      viewBox="0 0 400 320"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={gradId} cx="80%" cy="16%" r="70%">
          <stop offset="0%" stopColor="var(--deck-accent)" stopOpacity="0.14" />
          <stop offset="55%" stopColor="var(--deck-accent)" stopOpacity="0.03" />
          <stop offset="100%" stopColor="var(--deck-accent)" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="400" height="320" fill={`url(#${gradId})`} />

      {motif === 'orbit' && (
        <g fill="none" stroke="var(--deck-accent)" strokeOpacity="0.15">
          <circle cx="315" cy="70" r="46" strokeWidth="1" />
          <circle cx="315" cy="70" r="88" strokeWidth="1" strokeDasharray="3 5" />
          <circle cx="315" cy="70" r="136" strokeWidth="0.9" />
          <circle cx="315" cy="70" r="188" strokeWidth="0.7" strokeOpacity="0.09" />
          <circle cx="248" cy="126" r="4" fill="var(--deck-accent)" fillOpacity="0.38" stroke="none" />
          <circle cx="362" cy="148" r="3" fill="var(--deck-accent)" fillOpacity="0.28" stroke="none" />
        </g>
      )}

      {motif === 'grid' && (
        <g stroke="var(--deck-accent)" strokeOpacity="0.13" fill="none">
          {[0, 1, 2, 3, 4].map((row) =>
            [0, 1, 2, 3, 4, 5].map((col) => {
              const x = 130 + col * 48;
              const y = -10 + row * 48;
              const filled = (row + col) % 3 === 0;
              return (
                <g key={`${row}-${col}`}>
                  <rect x={x} y={y} width="48" height="48" strokeWidth="0.75" />
                  {filled && (
                    <path
                      d={`M ${x} ${y + 48} A 48 48 0 0 1 ${x + 48} ${y}`}
                      strokeWidth="1"
                      fill="var(--deck-accent)"
                      fillOpacity="0.06"
                    />
                  )}
                </g>
              );
            }),
          )}
        </g>
      )}

      {motif === 'halftone' && (
        <g fill="var(--deck-accent)">
          {[0, 1, 2, 3, 4, 5, 6].map((row) =>
            [0, 1, 2, 3, 4, 5, 6, 7, 8].map((col) => {
              const cx = 140 + col * 32;
              const cy = 14 + row * 28;
              const dist = Math.hypot(cx - 320, cy - 48);
              const r = Math.max(0.8, 4.6 - dist / 54);
              const opacity = Math.max(0.03, 0.22 - dist / 640);
              return <circle key={`${row}-${col}`} cx={cx} cy={cy} r={r} fillOpacity={opacity} />;
            }),
          )}
        </g>
      )}

      {motif === 'contour' && (
        <g fill="none" stroke="var(--deck-accent)" strokeOpacity="0.14">
          <path d="M 110 -10 C 175 55, 255 15, 410 72" strokeWidth="1" />
          <path d="M 90 22 C 170 96, 265 44, 410 108" strokeWidth="1" />
          <path d="M 70 58 C 165 132, 270 76, 410 144" strokeWidth="1" />
          <path d="M 55 98 C 162 170, 276 112, 410 182" strokeWidth="0.85" strokeOpacity="0.1" />
          <path d="M 45 142 C 160 208, 285 152, 410 222" strokeWidth="0.7" strokeOpacity="0.07" />
        </g>
      )}
    </svg>
  );
}
