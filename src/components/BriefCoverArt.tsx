import { memo } from 'react';
import { hashString } from '../services/coverSeed';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const point = (x: number, y: number) => x.toFixed(1) + ' ' + y.toFixed(1);

// Sample the same height field along both axes. One path per direction keeps
// the SVG node count independent of the grid resolution.
function terrain(seed: number) {
  const n = 30;
  const offset = ((seed % 13) - 6) / 100;
  const profile = seed % 3;
  const grid = range(n + 1).map(i => range(n + 1).map(j => {
    const u = i / n + j / n - 1;
    const v = i / n - j / n;
    const hill = (x: number, y: number) =>
      Math.exp(-16 * (u - x) ** 2 - 10 * (v - y) ** 2);
    const z = profile === 0
      ? 87 * hill(offset, -0.05) + 25 * hill(0.49, 0.2)
      : profile === 1
        ? 83 * hill(-0.28, -0.15) + 50 * hill(0.35, 0.17 + offset)
        : 68 * hill(-0.38 + offset, 0.13) + 86 * hill(0.31 + offset, -0.12);
    return { x: 190 + u * 184, y: 119 + v * 62 - z, hidden: false };
  }));
  // Nearer grid points with the same i + j project onto the same x.
  // Cull the far side of the hills to keep the two peaks legible on phones.
  const skyline = Array<number>(2 * n + 1).fill(Infinity);
  for (let i = n; i >= 0; i--) {
    grid[i].forEach((p, j) => {
      p.hidden = p.y > skyline[i + j];
      skyline[i + j] = Math.min(skyline[i + j], p.y);
    });
  }
  const trace = (row: typeof grid[number]) => row.map((p, j) =>
    p.hidden ? '' : (j === 0 || row[j - 1].hidden ? 'M' : 'L') + point(p.x, p.y),
  ).join('');
  const across = grid.map(trace).join('');
  const down = grid.map((_, j) => trace(grid.map(row => row[j]))).join('');
  return <><path d={across} /><path d={down} opacity=".72" /></>;
}

function network(seed: number, agents: boolean) {
  const layers = agents ? [1, 3, 2, 4, 1] : [3, 6, 8, 6, 3];
  const columns = layers.map((count, i) => range(count).map(j => ({
    x: 34 + i * 78,
    y: 95 + (j - (count - 1) / 2) * (agents ? 41 : 20) + ((seed >>> (i * 4)) % 15) - 7,
  })));
  return columns.map((nodes, i) => (
    <g key={i}>
      <path opacity={agents ? 0.68 : 0.34} d={nodes.map(a =>
        (columns[i + 1] ?? []).map(b =>
          'M' + point(a.x, a.y) + 'C' + point(a.x + 40, a.y) + ' ' +
          point(b.x - 40, b.y) + ' ' + point(b.x, b.y),
        ).join(''),
      ).join('')} />
      {nodes.map(({ x, y }, j) => (
        <g key={j} fill="var(--deck-deep)">
          <circle cx={x} cy={y} r={agents ? 10 : 5} />
          <circle cx={x} cy={y} r={agents ? 4 : 1.5} fill="currentColor" />
        </g>
      ))}
    </g>
  ));
}

function planes(seed: number, vision: boolean) {
  const lines = range(9).map(i => 'M' + i * 10 + ' 0v80M0 ' + i * 10 + 'h80').join('');
  return range(4).map(i => (
    <g key={i} opacity={0.46 + i * 0.17}
      transform={vision
        ? 'translate(' + (72 + i * 81) + ' 94) scale(' + (1.5 - i * 0.27) + ') skewY(-17)'
        : 'translate(190 ' + (55 + 27 * i) + ') matrix(1.7 .54 -1.7 .54 0 0)'}>
      <g transform="translate(-40 -40)">
        <rect width="80" height="80" fill="var(--deck-deep)" />
        <path d={lines} opacity=".54" />
        <rect x={10 * ((seed + i * 3) % 7)} y={10 * ((seed + i) % 6)}
          width="10" height="10" fill="currentColor" />
      </g>
    </g>
  ));
}

function drawing(topic: string, seed: number) {
  switch (topic) {
    case 'Video & 3D': return terrain(seed);
    case 'LLMs': return network(seed, false);
    case 'Agents': return network(seed, true);
    case 'Systems': return planes(seed, false);
    case 'Vision': return planes(seed, true);
    case 'Robotics': {
      const angle = (seed % 21) - 10;
      return (
        <g strokeWidth="1.6" transform={'rotate(' + angle + ' 190 95)'}>
          <path d="M35 159H145L132 140H48ZM65 140L130 43L158 63L107 140Z
                   M145 34L275 71L266 95L136 66Z M272 76L320 46H346L354 54H325L290 83
                   M272 90L320 120H346L354 112H325L290 83" />
          <path d="M80 140L142 52L270 83H335" strokeDasharray="4 4" opacity=".5" />
          {[[92, 140, 19], [142, 52, 22], [270, 83, 16]].map(([x, y, r]) => (
            <g key={x} fill="var(--deck-deep)">
              <circle cx={x} cy={y} r={r} /><circle cx={x} cy={y} r={r - 5} />
              <circle cx={x} cy={y} r="4" fill="currentColor" />
            </g>
          ))}
        </g>
      );
    }
    default:
      return range(36).map(i => (
        <ellipse key={i} cx="190" cy="95" rx="164" ry={40 + seed % 16}
          transform={'rotate(' + (i - 17.5) * 1.25 + ' 190 95)'} opacity=".68" />
      ));
  }
}

/** Decorative only. No external assets, animation loops or generated SVG IDs. */
export const BriefCoverArt = memo(function BriefCoverArt({ topic, id }: { topic: string; id: string }) {
  return (
    <div className="brief-art" aria-hidden="true">
      <svg viewBox="0 0 380 190" fill="none" stroke="currentColor" strokeWidth=".95"
        strokeLinejoin="round" focusable="false">
        {drawing(topic, hashString(id))}
      </svg>
    </div>
  );
});
