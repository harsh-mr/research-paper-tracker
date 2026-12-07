import { useMemo, useState } from 'react';
import { GitFork, ZoomIn, ZoomOut } from 'lucide-react';
import {
  CITATION_RELATION_LABELS,
  STATUS_LABELS,
  type CitationLink,
  type Collection,
  type Paper,
  type ReadingStatus,
} from '../types/paper';

interface CitationGraphViewProps {
  papers: Paper[];
  links: CitationLink[];
  collections: Collection[];
  selectedPaperId: string | null;
  onSelectPaper: (paperId: string) => void;
}

const STATUS_NODE_COLORS: Record<ReadingStatus, { fill: string; stroke: string; text: string }> = {
  to_read: {
    fill: 'var(--status-to-read-bg)',
    stroke: 'var(--status-to-read-ink)',
    text: 'var(--status-to-read-ink)',
  },
  reading: {
    fill: 'var(--status-reading-bg)',
    stroke: 'var(--status-reading-ink)',
    text: 'var(--status-reading-ink)',
  },
  skimmed: {
    fill: 'var(--status-skimmed-bg)',
    stroke: 'var(--status-skimmed-ink)',
    text: 'var(--status-skimmed-ink)',
  },
  done: {
    fill: 'var(--status-done-bg)',
    stroke: 'var(--status-done-ink)',
    text: 'var(--status-done-ink)',
  },
};

function wrapTwoLines(text: string, maxChars: number): [string, string] {
  const words = text.trim().split(/\s+/);
  let line1 = '';
  let idx = 0;

  while (idx < words.length) {
    const next = line1 ? `${line1} ${words[idx]}` : words[idx];
    if (next.length > maxChars && line1) break;
    line1 = next;
    idx++;
  }

  if (idx >= words.length) return [line1, ''];

  let line2 = '';
  while (idx < words.length) {
    const next = line2 ? `${line2} ${words[idx]}` : words[idx];
    if (next.length > maxChars - 1 && line2) {
      line2 = `${line2}…`;
      break;
    }
    line2 = next;
    idx++;
  }
  if (idx < words.length && !line2.endsWith('…')) {
    line2 = `${line2.slice(0, maxChars - 1)}…`;
  }
  return [line1, line2];
}

export function CitationGraphView({
  papers,
  links,
  collections,
  selectedPaperId,
  onSelectPaper,
}: CitationGraphViewProps) {
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<ReadingStatus | 'all'>('all');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  const visiblePapers = useMemo(() => {
    return papers.filter((p) => {
      if (collectionFilter !== 'all' && !p.collectionIds.includes(collectionFilter)) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
  }, [papers, collectionFilter, statusFilter]);

  const visibleSet = useMemo(() => new Set(visiblePapers.map((p) => p.id)), [visiblePapers]);

  const visibleLinks = useMemo(
    () => links.filter((l) => visibleSet.has(l.fromPaperId) && visibleSet.has(l.toPaperId)),
    [links, visibleSet],
  );

  const CARD_W = 178;
  const CARD_H = 66;

  // Chronological layered layout: earlier years on left, newer papers on right
  const layout = useMemo(() => {
    const years = Array.from(new Set(visiblePapers.map((p) => p.year))).sort((a, b) => a - b);
    const colGap = 215;
    const width = Math.max(960, years.length * colGap + 110);
    const maxPerYear = Math.max(
      1,
      ...years.map((y) => visiblePapers.filter((p) => p.year === y).length),
    );
    const height = Math.max(500, maxPerYear * 124 + 120);

    const positions = new Map<string, { x: number; y: number }>();

    years.forEach((yr, colIdx) => {
      const colPapers = visiblePapers
        .filter((p) => p.year === yr)
        .sort((a, b) => a.title.localeCompare(b.title));

      const x =
        years.length === 1
          ? width / 2
          : 125 + (colIdx / (years.length - 1)) * (width - 250);
      const stepY = height / (colPapers.length + 1);
      // Gentle stagger when each column only has 1 paper so horizontal edges have clear breathing room
      const singleRowStagger = colPapers.length === 1 ? ((colIdx % 2) === 0 ? -34 : 34) : 0;

      colPapers.forEach((p, rowIdx) => {
        positions.set(p.id, {
          x,
          y: stepY * (rowIdx + 1) + singleRowStagger,
        });
      });
    });

    return { width, height, years, positions };
  }, [visiblePapers]);

  const connectedToHovered = useMemo(() => {
    if (!hoveredId) return null;
    const set = new Set<string>([hoveredId]);
    for (const l of visibleLinks) {
      if (l.fromPaperId === hoveredId) set.add(l.toPaperId);
      if (l.toPaperId === hoveredId) set.add(l.fromPaperId);
    }
    return set;
  }, [hoveredId, visibleLinks]);

  return (
    <div className="main-scroll">
      <div className="filter-strip">
        <div className="graph-legend">
          {(Object.keys(STATUS_LABELS) as ReadingStatus[]).map((st) => (
            <span key={st} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span
                className="watch-dot"
                style={{
                  backgroundColor: STATUS_NODE_COLORS[st].fill,
                  border: `2px solid ${STATUS_NODE_COLORS[st].stroke}`,
                  width: 10,
                  height: 10,
                }}
              />
              <span>{STATUS_LABELS[st]}</span>
            </span>
          ))}
        </div>

        <div className="filter-controls">
          <select
            className="select-inline"
            aria-label="Filter graph by collection"
            value={collectionFilter}
            onChange={(e) => setCollectionFilter(e.target.value)}
          >
            <option value="all">All Collections</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            className="select-inline"
            aria-label="Filter graph by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ReadingStatus | 'all')}
          >
            <option value="all">All Statuses</option>
            {(Object.keys(STATUS_LABELS) as ReadingStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out"
          >
            <ZoomOut size={14} strokeWidth={1.75} />
          </button>
          <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={() => setZoom((z) => Math.min(1.75, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in"
          >
            <ZoomIn size={14} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {visiblePapers.length === 0 ? (
        <div className="empty-state">
          <GitFork size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            No papers in this graph filter
          </h2>
          <p style={{ fontSize: '0.9rem' }}>
            Reset the collection or status filters above, or import papers to build your citation network.
          </p>
        </div>
      ) : (
        <div className="graph-canvas-wrap" style={{ overflow: 'auto' }}>
          <svg
            className="graph-svg"
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            preserveAspectRatio="xMidYMid meet"
            style={{
              width: `${zoom * 100}%`,
              height: `${Math.max(510, Math.round(510 * zoom))}px`,
              display: 'block',
            }}
            role="img"
            aria-label="Chronological citation relationship graph"
          >
            <defs>
              <marker
                id="graph-arrow-teal"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0,0 L8,4 L0,8 Z" fill="var(--accent)" />
              </marker>
              <marker
                id="graph-arrow-muted"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0,0 L8,4 L0,8 Z" fill="var(--ink-muted)" />
              </marker>
            </defs>

            {/* Year axis baseline guides */}
            {layout.years.map((yr, idx) => {
              const x =
                layout.years.length === 1
                  ? layout.width / 2
                  : 125 + (idx / (layout.years.length - 1)) * (layout.width - 250);
              return (
                <g key={yr}>
                  <line
                    x1={x}
                    y1={36}
                    x2={x}
                    y2={layout.height - 20}
                    stroke="var(--border)"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={x}
                    y={24}
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="600"
                    fill="var(--ink-muted)"
                    fontFamily="var(--font-mono)"
                  >
                    {yr}
                  </text>
                </g>
              );
            })}

            {/* Citation Edges */}
            {visibleLinks.map((link, linkIdx) => {
              const fromPos = layout.positions.get(link.fromPaperId);
              const toPos = layout.positions.get(link.toPaperId);
              if (!fromPos || !toPos) return null;

              const isHighlighted =
                !connectedToHovered ||
                (connectedToHovered.has(link.fromPaperId) &&
                  connectedToHovered.has(link.toPaperId));

              const goingLeft = toPos.x < fromPos.x;
              const startX = goingLeft ? fromPos.x - CARD_W / 2 : fromPos.x + CARD_W / 2;
              const endX = goingLeft ? toPos.x + CARD_W / 2 : toPos.x - CARD_W / 2;
              const span = Math.abs(endX - startX);
              const arcLift = span > 350 ? (linkIdx % 2 === 0 ? 52 : -52) : 0;

              const cx1 = startX + (endX - startX) * 0.45;
              const cx2 = endX - (endX - startX) * 0.45;

              const pathD = `M ${startX} ${fromPos.y} C ${cx1} ${fromPos.y + arcLift}, ${cx2} ${toPos.y + arcLift}, ${endX} ${toPos.y}`;
              const midX = (startX + endX) / 2;
              const midY = (fromPos.y + toPos.y) / 2 + arcLift * 0.72;

              const strokeDasharray =
                link.relation === 'extends' || link.relation === 'contrasts'
                  ? '5 4'
                  : link.relation === 'related'
                    ? '2 3'
                    : undefined;

              return (
                <g key={link.id} opacity={isHighlighted ? 1 : 0.22}>
                  <path
                    d={pathD}
                    fill="none"
                    stroke={isHighlighted ? 'var(--accent)' : 'var(--border-strong)'}
                    strokeWidth={isHighlighted ? 1.8 : 1.2}
                    strokeDasharray={strokeDasharray}
                    markerEnd={
                      isHighlighted ? 'url(#graph-arrow-teal)' : 'url(#graph-arrow-muted)'
                    }
                  />
                  <rect
                    x={midX - 28}
                    y={midY - 9}
                    width="56"
                    height="18"
                    rx="9"
                    fill="var(--surface)"
                    stroke="var(--border)"
                  />
                  <text
                    x={midX}
                    y={midY + 4}
                    textAnchor="middle"
                    fontSize="9.5"
                    fill="var(--ink-secondary)"
                    fontFamily="var(--font-mono)"
                  >
                    {CITATION_RELATION_LABELS[link.relation].split(' ')[0].toLowerCase()}
                  </text>
                </g>
              );
            })}

            {/* Paper Nodes */}
            {visiblePapers.map((paper) => {
              const pos = layout.positions.get(paper.id);
              if (!pos) return null;
              const palette = STATUS_NODE_COLORS[paper.status];
              const isSelected = selectedPaperId === paper.id;
              const isDimmed = Boolean(connectedToHovered && !connectedToHovered.has(paper.id));
              const [line1, line2] = wrapTwoLines(paper.title, 23);

              return (
                <g
                  key={paper.id}
                  transform={`translate(${pos.x - CARD_W / 2}, ${pos.y - CARD_H / 2})`}
                  opacity={isDimmed ? 0.28 : 1}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoveredId(paper.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => onSelectPaper(paper.id)}
                >
                  <rect
                    width={CARD_W}
                    height={CARD_H}
                    rx="6"
                    fill={isSelected ? 'var(--rail-bg)' : palette.fill}
                    stroke={isSelected ? 'var(--accent)' : palette.stroke}
                    strokeWidth={isSelected ? 2.2 : 1.4}
                  />
                  <text
                    x="10"
                    y="19"
                    fontSize="10"
                    fontWeight="600"
                    fill={isSelected ? 'var(--accent)' : palette.text}
                    fontFamily="var(--font-mono)"
                  >
                    {paper.bibtexKey.slice(0, 21)}
                  </text>
                  <text
                    x="10"
                    y="37"
                    fontSize="11.5"
                    fontWeight="600"
                    fill={isSelected ? 'var(--rail-ink)' : 'var(--ink)'}
                    fontFamily="var(--font-serif)"
                  >
                    {line1}
                  </text>
                  {line2 && (
                    <text
                      x="10"
                      y="53"
                      fontSize="11.2"
                      fill={isSelected ? 'var(--rail-muted)' : 'var(--ink-secondary)'}
                      fontFamily="var(--font-serif)"
                    >
                      {line2}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {visiblePapers.length > 0 && visibleLinks.length === 0 && (
        <p style={{ marginTop: 10, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
          Click any paper node above and open its <strong>Citations</strong> tab to connect papers with{' '}
          <code>cites</code>, <code>extends</code>, <code>contrasts</code>, or <code>related</code> edges.
        </p>
      )}
    </div>
  );
}
