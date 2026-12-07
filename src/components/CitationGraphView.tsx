import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  GitFork,
  Link2,
  ListTree,
  Maximize2,
  Network,
  Plus,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { discoverSuggestedLinks } from '../services/citationLinker';
import {
  CITATION_RELATION_LABELS,
  STATUS_LABELS,
  type CitationLink,
  type CitationRelation,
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
  onAddLink: (
    fromPaperId: string,
    toPaperId: string,
    relation: CitationRelation,
    note?: string,
  ) => boolean;
  onRemoveLink: (linkId: string) => void;
  onNotify?: (message: string) => void;
  onOpenFeed?: () => void;
  onOpenImport?: () => void;
  onLoadSampleLibrary?: () => void;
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

const RELATION_STYLE: Record<
  CitationRelation,
  {
    color: string;
    dash?: string;
    markerId: string;
    shortLabel: string;
    incomingLabel: string;
  }
> = {
  cites: {
    color: 'var(--accent)',
    markerId: 'graph-arrow-cites',
    shortLabel: 'cites',
    incomingLabel: 'cited by',
  },
  extends: {
    color: 'var(--status-done-ink)',
    markerId: 'graph-arrow-extends',
    shortLabel: 'extends',
    incomingLabel: 'extended by',
  },
  contrasts: {
    color: 'var(--status-skimmed-ink)',
    dash: '6 4',
    markerId: 'graph-arrow-contrasts',
    shortLabel: 'contrasts',
    incomingLabel: 'contrasted by',
  },
  related: {
    color: 'var(--ink-muted)',
    dash: '3 3',
    markerId: 'graph-arrow-related',
    shortLabel: 'related',
    incomingLabel: 'related to',
  },
};

interface NodeLayoutMeta {
  x: number;
  y: number;
  colIdx: number;
  rowIdx: number;
  colCount: number;
}

interface RoutedEdge {
  link: CitationLink;
  pathD: string;
  midX: number;
  midY: number;
  label: string;
  pillWidth: number;
}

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

function formatAuthorsShort(authors: string[]): string {
  if (authors.length === 0) return 'Unknown author';
  const first = authors[0].trim();
  const parts = first.split(/\s+/);
  const last = parts[parts.length - 1] || first;
  return authors.length > 1 ? `${last} et al.` : first;
}

function formatCardFooter(paper: Paper): string {
  const authorPart = formatAuthorsShort(paper.authors);
  const venuePart = paper.venue?.trim() || `${paper.year}`;
  const combined = `${authorPart} · ${venuePart}`;
  return combined.length > 29 ? `${combined.slice(0, 28)}…` : combined;
}

const CARD_W = 208;
const CARD_H = 86;
const COL_GAP = 272;
const ROW_GAP = 26;
const PAD_X = 28;

const P_PAD_X = 8;
const P_TOP_PAD = 14;
const P_BOTTOM_PAD = 16;
const P_CARD_W = 224;
const P_CARD_H = 84;
const P_ROW_GAP = 16;
const P_CARD_RIGHT = P_PAD_X + P_CARD_W;
const P_BASE_LANE_X = P_CARD_RIGHT + 26;
const P_LANE_STEP = 25;

interface SimpleRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectsOverlap(a: SimpleRect, b: SimpleRect, pad = 3): boolean {
  return !(
    a.x + a.width + pad <= b.x ||
    b.x + b.width + pad <= a.x ||
    a.y + a.height + pad <= b.y ||
    b.y + b.height + pad <= a.y
  );
}

export function CitationGraphView({
  papers,
  links,
  collections,
  selectedPaperId,
  onSelectPaper,
  onAddLink,
  onRemoveLink,
  onNotify,
  onOpenFeed,
  onOpenImport,
  onLoadSampleLibrary,
}: CitationGraphViewProps) {
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false,
  );
  const [viewMode, setViewMode] = useState<'map' | 'lineage'>('map');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<ReadingStatus | 'all'>('all');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);

  const [connectOpen, setConnectOpen] = useState(false);
  const [connectFromId, setConnectFromId] = useState('');
  const [connectToId, setConnectToId] = useState('');
  const [connectRelation, setConnectRelation] = useState<CitationRelation>('cites');
  const [connectNote, setConnectNote] = useState('');

  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const hasAutoFitRef = useRef(false);
  const panStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia('(max-width: 767px)');
    const handleChange = (e: MediaQueryListEvent) => {
      setIsMobileViewport(e.matches);
      if (e.matches) {
        setZoom(1);
        hasAutoFitRef.current = false;
      }
    };
    setIsMobileViewport(mql.matches);
    mql.addEventListener('change', handleChange);
    return () => mql.removeEventListener('change', handleChange);
  }, []);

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

  const paperMap = useMemo(() => {
    const map = new Map<string, Paper>();
    for (const p of papers) map.set(p.id, p);
    return map;
  }, [papers]);

  const linkCountsByPaper = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of visibleLinks) {
      counts.set(l.fromPaperId, (counts.get(l.fromPaperId) ?? 0) + 1);
      counts.set(l.toPaperId, (counts.get(l.toPaperId) ?? 0) + 1);
    }
    return counts;
  }, [visibleLinks]);

  const activeSelectedLink = useMemo(
    () => visibleLinks.find((l) => l.id === selectedLinkId) ?? null,
    [visibleLinks, selectedLinkId],
  );

  const layout = useMemo(() => {
    const years = Array.from(new Set(visiblePapers.map((p) => p.year))).sort((a, b) => a - b);
    const colCount = years.length;

    const papersByCol = years.map((yr) =>
      visiblePapers
        .filter((p) => p.year === yr)
        .sort((a, b) => a.title.localeCompare(b.title)),
    );

    const maxPerYear = Math.max(1, ...papersByCol.map((list) => list.length));
    const gridHeight = maxPerYear * CARD_H + Math.max(0, maxPerYear - 1) * ROW_GAP;

    const hasSameColLinks = visibleLinks.some((l) => {
      const f = paperMap.get(l.fromPaperId);
      const t = paperMap.get(l.toPaperId);
      return f && t && f.year === t.year;
    });

    const rightPad = hasSameColLinks ? PAD_X + 76 : PAD_X;
    const width =
      colCount <= 1
        ? Math.max(520, PAD_X + CARD_W + rightPad)
        : PAD_X + (colCount - 1) * COL_GAP + CARD_W + rightPad;

    const getColX = (colIdx: number) =>
      colCount <= 1 ? PAD_X + CARD_W / 2 : PAD_X + CARD_W / 2 + colIdx * COL_GAP;

    // Partition skip-column edges into top vs bottom tracks first so margins fit tightly
    const skipTopLinks: CitationLink[] = [];
    const skipBottomLinks: CitationLink[] = [];

    const tempMeta = new Map<string, { colIdx: number; rowIdx: number; colLen: number }>();
    papersByCol.forEach((colPapers, colIdx) => {
      colPapers.forEach((p, rowIdx) => {
        tempMeta.set(p.id, { colIdx, rowIdx, colLen: colPapers.length });
      });
    });

    visibleLinks.forEach((link) => {
      const mFrom = tempMeta.get(link.fromPaperId);
      const mTo = tempMeta.get(link.toPaperId);
      if (!mFrom || !mTo) return;
      const span = Math.abs(mFrom.colIdx - mTo.colIdx);
      if (span >= 2) {
        const fromBottomHalf = mFrom.colLen > 1 && mFrom.rowIdx === mFrom.colLen - 1;
        const fromTopHalf = mFrom.colLen > 1 && mFrom.rowIdx === 0;
        if (fromBottomHalf) {
          skipBottomLinks.push(link);
        } else if (fromTopHalf) {
          skipTopLinks.push(link);
        } else if (skipTopLinks.length <= skipBottomLinks.length) {
          skipTopLinks.push(link);
        } else {
          skipBottomLinks.push(link);
        }
      }
    });

    const topMargin = skipTopLinks.length > 0 ? 58 + skipTopLinks.length * 40 : 60;
    const bottomMargin = skipBottomLinks.length > 0 ? 32 + skipBottomLinks.length * 40 : 32;
    const height = Math.max(296, topMargin + gridHeight + bottomMargin);
    const verticalOffset =
      topMargin + gridHeight + bottomMargin < 296
        ? (296 - (topMargin + gridHeight + bottomMargin)) / 2
        : 0;

    const gridTop = topMargin + verticalOffset;
    const positions = new Map<string, NodeLayoutMeta>();

    papersByCol.forEach((colPapers, colIdx) => {
      const colHeight = colPapers.length * CARD_H + Math.max(0, colPapers.length - 1) * ROW_GAP;
      const startY = gridTop + (gridHeight - colHeight) / 2;
      const x = getColX(colIdx);

      colPapers.forEach((p, rowIdx) => {
        positions.set(p.id, {
          x,
          y: startY + rowIdx * (CARD_H + ROW_GAP) + CARD_H / 2,
          colIdx,
          rowIdx,
          colCount: colPapers.length,
        });
      });
    });

    const topTrackIdx = new Map<string, number>();
    skipTopLinks.forEach((l, i) => topTrackIdx.set(l.id, i));
    const bottomTrackIdx = new Map<string, number>();
    skipBottomLinks.forEach((l, i) => bottomTrackIdx.set(l.id, i));

    const sameColPairCount = new Map<string, number>();
    const adjacentPairCount = new Map<string, number>();

    const routedEdges: RoutedEdge[] = [];
    for (const link of visibleLinks) {
      const fromPos = positions.get(link.fromPaperId);
      const toPos = positions.get(link.toPaperId);
      if (!fromPos || !toPos) continue;

      const label = RELATION_STYLE[link.relation].shortLabel;
      const pillWidth = Math.max(52, Math.round(label.length * 6.4 + 16));
      const colSpan = Math.abs(fromPos.colIdx - toPos.colIdx);

      let pathD = '';
      let midX = 0;
      let midY = 0;

      if (colSpan === 0) {
        // Same-year column: tidy vertical arc along right edge
        const pairKey = [link.fromPaperId, link.toPaperId].sort().join('::');
        const seq = sameColPairCount.get(pairKey) ?? 0;
        sameColPairCount.set(pairKey, seq + 1);

        const startX = fromPos.x + CARD_W / 2;
        const startY = fromPos.y;
        const endX = toPos.x + CARD_W / 2;
        const endY = toPos.y;
        const bulge = 52 + seq * 28;
        const cx1 = startX + bulge;
        const cx2 = endX + bulge;

        pathD = `M ${startX} ${startY} C ${cx1} ${startY}, ${cx2} ${endY}, ${endX} ${endY}`;
        midX = 0.125 * startX + 0.375 * cx1 + 0.375 * cx2 + 0.125 * endX;
        midY = 0.5 * (startY + endY);
      } else if (colSpan === 1) {
        // Adjacent columns: direct clean cubic Bezier in 72px horizontal gap
        const pairKey = [link.fromPaperId, link.toPaperId].sort().join('::');
        const seq = adjacentPairCount.get(pairKey) ?? 0;
        adjacentPairCount.set(pairKey, seq + 1);

        const goingLeft = toPos.x < fromPos.x;
        const startX = goingLeft ? fromPos.x - CARD_W / 2 : fromPos.x + CARD_W / 2;
        const endX = goingLeft ? toPos.x + CARD_W / 2 : toPos.x - CARD_W / 2;
        const staggerY = seq === 0 ? 0 : seq % 2 === 1 ? -14 : 14;
        const startY = fromPos.y + staggerY * 0.4;
        const endY = toPos.y + staggerY * 0.4;
        const cx1 = startX + (endX - startX) * 0.48;
        const cx2 = endX - (endX - startX) * 0.48;

        pathD = `M ${startX} ${startY} C ${cx1} ${startY + staggerY}, ${cx2} ${endY + staggerY}, ${endX} ${endY}`;
        midX = (startX + endX) / 2;
        midY = 0.5 * (startY + endY) + 0.75 * staggerY;
      } else if (topTrackIdx.has(link.id)) {
        // Skip-column arch overhead
        const trackIdx = topTrackIdx.get(link.id) ?? 0;
        const portSpread = ((trackIdx % 3) - 1) * 14;
        const goingLeft = toPos.x < fromPos.x;

        const useSideFrom = fromPos.colCount > 1 && fromPos.rowIdx > 0;
        const useSideTo = toPos.colCount > 1 && toPos.rowIdx > 0;

        const startX = useSideFrom
          ? goingLeft
            ? fromPos.x - CARD_W / 2
            : fromPos.x + CARD_W / 2
          : fromPos.x + portSpread;
        const startY = useSideFrom ? fromPos.y - 10 : fromPos.y - CARD_H / 2;

        const endX = useSideTo
          ? goingLeft
            ? toPos.x + CARD_W / 2
            : toPos.x - CARD_W / 2
          : toPos.x + portSpread;
        const endY = useSideTo ? toPos.y - 10 : toPos.y - CARD_H / 2;

        const targetApexY = gridTop - 30 - trackIdx * 40;
        const cY = (targetApexY - 0.125 * (startY + endY)) / 0.75;
        const cx1 = useSideFrom ? startX + (endX - startX) * 0.16 : startX;
        const cx2 = useSideTo ? endX - (endX - startX) * 0.16 : endX;

        pathD = `M ${startX} ${startY} C ${cx1} ${cY}, ${cx2} ${cY}, ${endX} ${endY}`;
        midX = 0.125 * startX + 0.375 * cx1 + 0.375 * cx2 + 0.125 * endX;
        midY = targetApexY;
      } else {
        // Skip-column arch underneath
        const trackIdx = bottomTrackIdx.get(link.id) ?? 0;
        const portSpread = ((trackIdx % 3) - 1) * 14;
        const goingLeft = toPos.x < fromPos.x;

        const useSideFrom = fromPos.colCount > 1 && fromPos.rowIdx < fromPos.colCount - 1;
        const useSideTo = toPos.colCount > 1 && toPos.rowIdx < toPos.colCount - 1;

        const startX = useSideFrom
          ? goingLeft
            ? fromPos.x - CARD_W / 2
            : fromPos.x + CARD_W / 2
          : fromPos.x + portSpread;
        const startY = useSideFrom ? fromPos.y + 10 : fromPos.y + CARD_H / 2;

        const endX = useSideTo
          ? goingLeft
            ? toPos.x + CARD_W / 2
            : toPos.x - CARD_W / 2
          : toPos.x + portSpread;
        const endY = useSideTo ? toPos.y + 10 : toPos.y + CARD_H / 2;

        const targetApexY = gridTop + gridHeight + 30 + trackIdx * 40;
        const cY = (targetApexY - 0.125 * (startY + endY)) / 0.75;
        const cx1 = useSideFrom ? startX + (endX - startX) * 0.16 : startX;
        const cx2 = useSideTo ? endX - (endX - startX) * 0.16 : endX;

        pathD = `M ${startX} ${startY} C ${cx1} ${cY}, ${cx2} ${cY}, ${endX} ${endY}`;
        midX = 0.125 * startX + 0.375 * cx1 + 0.375 * cx2 + 0.125 * endX;
        midY = targetApexY;
      }

      routedEdges.push({
        link,
        pathD,
        midX,
        midY,
        label,
        pillWidth,
      });
    }

    return { width, height, years, positions, routedEdges, getColX };
  }, [visiblePapers, visibleLinks, paperMap]);

  useEffect(() => {
    if (isMobileViewport || hasAutoFitRef.current || viewMode !== 'map') return;
    const wrapWidth = canvasWrapRef.current?.clientWidth ?? 0;
    if (wrapWidth >= 768 && layout.width > wrapWidth) {
      hasAutoFitRef.current = true;
      const fitted = Math.max(
        0.78,
        Math.min(1, Number(((wrapWidth - 8) / layout.width).toFixed(2))),
      );
      setZoom(fitted);
    } else if (wrapWidth > 0) {
      hasAutoFitRef.current = true;
    }
  }, [isMobileViewport, viewMode, layout.width]);

  const portraitLayout = useMemo(() => {
    const sortedPapers = [...visiblePapers].sort(
      (a, b) =>
        b.year - a.year ||
        b.publishedDate.localeCompare(a.publishedDate) ||
        a.title.localeCompare(b.title),
    );

    const rowIndexById = new Map<string, number>();
    const positions = new Map<string, { x: number; y: number; rowIdx: number }>();
    const cardRects: SimpleRect[] = [];

    sortedPapers.forEach((p, idx) => {
      const centerY = P_TOP_PAD + idx * (P_CARD_H + P_ROW_GAP) + P_CARD_H / 2;
      const centerX = P_PAD_X + P_CARD_W / 2;
      rowIndexById.set(p.id, idx);
      positions.set(p.id, { x: centerX, y: centerY, rowIdx: idx });
      cardRects.push({
        x: P_PAD_X,
        y: centerY - P_CARD_H / 2,
        width: P_CARD_W,
        height: P_CARD_H,
      });
    });

    const linkItems: Array<{
      link: CitationLink;
      fromRow: number;
      toRow: number;
      minRow: number;
      maxRow: number;
      span: number;
    }> = [];

    for (const link of visibleLinks) {
      const fromRow = rowIndexById.get(link.fromPaperId);
      const toRow = rowIndexById.get(link.toPaperId);
      if (fromRow === undefined || toRow === undefined || fromRow === toRow) continue;
      linkItems.push({
        link,
        fromRow,
        toRow,
        minRow: Math.min(fromRow, toRow),
        maxRow: Math.max(fromRow, toRow),
        span: Math.abs(toRow - fromRow),
      });
    }

    linkItems.sort((a, b) => a.span - b.span || a.minRow - b.minRow);

    const laneIntervals: Array<Array<{ min: number; max: number }>> = [];
    const laneByLinkId = new Map<string, number>();

    for (const item of linkItems) {
      let assignedLane = -1;
      for (let l = 0; l < laneIntervals.length; l += 1) {
        const busy = laneIntervals[l].some(
          (occ) => occ.min < item.maxRow && item.minRow < occ.max,
        );
        if (!busy) {
          assignedLane = l;
          break;
        }
      }
      if (assignedLane === -1) {
        assignedLane = laneIntervals.length;
        laneIntervals.push([]);
      }
      laneIntervals[assignedLane].push({ min: item.minRow, max: item.maxRow });
      laneByLinkId.set(item.link.id, assignedLane);
    }

    const maxLane = laneIntervals.length > 0 ? laneIntervals.length - 1 : 0;
    const width = Math.max(364, P_BASE_LANE_X + maxLane * P_LANE_STEP + 28);
    const height = Math.max(
      200,
      P_TOP_PAD +
        sortedPapers.length * P_CARD_H +
        Math.max(0, sortedPapers.length - 1) * P_ROW_GAP +
        P_BOTTOM_PAD,
    );

    const portsByRow = new Map<
      number,
      Array<{ linkId: string; role: 'from' | 'to'; otherRow: number; laneIdx: number }>
    >();
    for (const item of linkItems) {
      const laneIdx = laneByLinkId.get(item.link.id) ?? 0;
      const fromList = portsByRow.get(item.fromRow) ?? [];
      fromList.push({ linkId: item.link.id, role: 'from', otherRow: item.toRow, laneIdx });
      portsByRow.set(item.fromRow, fromList);

      const toList = portsByRow.get(item.toRow) ?? [];
      toList.push({ linkId: item.link.id, role: 'to', otherRow: item.fromRow, laneIdx });
      portsByRow.set(item.toRow, toList);
    }

    const portY = new Map<string, number>();
    for (const [row, list] of portsByRow.entries()) {
      list.sort((a, b) => {
        const dirA = a.otherRow > row ? 1 : -1;
        const dirB = b.otherRow > row ? 1 : -1;
        const keyA = dirA > 0 ? 1000 - a.laneIdx : -(1000 - a.laneIdx);
        const keyB = dirB > 0 ? 1000 - b.laneIdx : -(1000 - b.laneIdx);
        if (keyA !== keyB) return keyA - keyB;
        return a.otherRow - b.otherRow;
      });
      const centerY = P_TOP_PAD + row * (P_CARD_H + P_ROW_GAP) + P_CARD_H / 2;
      if (list.length === 1) {
        portY.set(`${list[0].linkId}:${list[0].role}`, centerY);
      } else {
        const spanHalf = Math.min(22, (list.length - 1) * 9);
        list.forEach((entry, idx) => {
          const offset = -spanHalf + (idx / (list.length - 1)) * (spanHalf * 2);
          portY.set(`${entry.linkId}:${entry.role}`, centerY + offset);
        });
      }
    }

    const tCandidates = [0.5, 0.4, 0.6, 0.32, 0.68, 0.24, 0.76, 0.18, 0.82];
    const placedPillRects: SimpleRect[] = [];
    const routedEdges: RoutedEdge[] = [];

    for (const item of linkItems) {
      const laneIdx = laneByLinkId.get(item.link.id) ?? 0;
      const startY = portY.get(`${item.link.id}:from`) ?? positions.get(item.link.fromPaperId)!.y;
      const endY = portY.get(`${item.link.id}:to`) ?? positions.get(item.link.toPaperId)!.y;
      const laneX = P_BASE_LANE_X + laneIdx * P_LANE_STEP;
      const ctrlX = P_CARD_RIGHT + (laneX - P_CARD_RIGHT) / 0.75;
      const pathD = `M ${P_CARD_RIGHT} ${startY} C ${ctrlX} ${startY}, ${ctrlX} ${endY}, ${P_CARD_RIGHT} ${endY}`;

      const label = RELATION_STYLE[item.link.relation].shortLabel;
      const pillWidth = Math.max(42, Math.round(label.length * 5.6 + 12));
      const pillHeight = 17;

      let chosenX = laneX;
      let chosenY = (startY + endY) / 2;
      let foundSpot = false;

      for (const padTry of [3, 1]) {
        if (foundSpot) break;
        for (const t of tCandidates) {
          const mt = 1 - t;
          const bx =
            mt * mt * mt * P_CARD_RIGHT +
            3 * mt * mt * t * ctrlX +
            3 * mt * t * t * ctrlX +
            t * t * t * P_CARD_RIGHT;
          const by =
            mt * mt * mt * startY +
            3 * mt * mt * t * startY +
            3 * mt * t * t * endY +
            t * t * t * endY;
          const px = Math.max(
            P_CARD_RIGHT + 4 + pillWidth / 2,
            Math.min(width - 4 - pillWidth / 2, bx),
          );
          const candidate: SimpleRect = {
            x: px - pillWidth / 2,
            y: by - pillHeight / 2,
            width: pillWidth,
            height: pillHeight,
          };
          const overlapsCard = cardRects.some((r) => rectsOverlap(candidate, r, padTry));
          const overlapsPill = placedPillRects.some((r) => rectsOverlap(candidate, r, padTry));
          if (!overlapsCard && !overlapsPill) {
            chosenX = px;
            chosenY = by;
            placedPillRects.push(candidate);
            foundSpot = true;
            break;
          }
        }
      }

      if (!foundSpot) {
        chosenX = Math.max(
          P_CARD_RIGHT + 4 + pillWidth / 2,
          Math.min(width - 4 - pillWidth / 2, laneX),
        );
        chosenY = (startY + endY) / 2;
        placedPillRects.push({
          x: chosenX - pillWidth / 2,
          y: chosenY - pillHeight / 2,
          width: pillWidth,
          height: pillHeight,
        });
      }

      routedEdges.push({
        link: item.link,
        pathD,
        midX: chosenX,
        midY: chosenY,
        label,
        pillWidth,
      });
    }

    return { width, height, sortedPapers, positions, routedEdges };
  }, [visiblePapers, visibleLinks]);

  const connectedToHovered = useMemo(() => {
    if (!hoveredId) return null;
    const set = new Set<string>([hoveredId]);
    for (const l of visibleLinks) {
      if (l.fromPaperId === hoveredId) set.add(l.toPaperId);
      if (l.toPaperId === hoveredId) set.add(l.fromPaperId);
    }
    return set;
  }, [hoveredId, visibleLinks]);

  const yearsDescending = useMemo(() => {
    const yrs = Array.from(new Set(visiblePapers.map((p) => p.year))).sort((a, b) => b - a);
    return yrs.map((yr) => ({
      year: yr,
      papers: visiblePapers
        .filter((p) => p.year === yr)
        .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate) || a.title.localeCompare(b.title)),
    }));
  }, [visiblePapers]);

  const openConnectComposer = (initialFromId?: string) => {
    const pool = visiblePapers.length >= 2 ? visiblePapers : papers;
    if (pool.length < 2) {
      onNotify?.('Save at least two papers in your Library to create a citation connection.');
      return;
    }
    const candidateFrom =
      initialFromId && pool.some((p) => p.id === initialFromId)
        ? initialFromId
        : selectedPaperId && pool.some((p) => p.id === selectedPaperId)
          ? selectedPaperId
          : pool[0].id;
    const candidateTo = pool.find((p) => p.id !== candidateFrom)?.id ?? '';
    setConnectFromId(candidateFrom);
    setConnectToId(candidateTo);
    setConnectRelation('cites');
    setConnectNote('');
    setConnectOpen(true);
  };

  const handleToggleConnect = () => {
    if (connectOpen) {
      setConnectOpen(false);
    } else {
      openConnectComposer();
    }
  };

  const handleConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectFromId || !connectToId || connectFromId === connectToId) return;
    const added = onAddLink(connectFromId, connectToId, connectRelation, connectNote);
    if (added) {
      setConnectOpen(false);
      setConnectNote('');
      onNotify?.('Citation connection added.');
    }
  };

  const handleAutoLink = () => {
    const pool = visiblePapers.length >= 2 ? visiblePapers : papers;
    const suggestions = discoverSuggestedLinks(pool, links);
    if (suggestions.length === 0) {
      onNotify?.('No new connections found among your saved papers.');
      return;
    }
    let addedCount = 0;
    for (const s of suggestions) {
      if (onAddLink(s.fromPaperId, s.toPaperId, s.relation, s.note)) {
        addedCount += 1;
      }
    }
    if (addedCount > 0) {
      onNotify?.(`Added ${addedCount} citation ${addedCount === 1 ? 'connection' : 'connections'}.`);
    } else {
      onNotify?.('No new connections found among your saved papers.');
    }
  };

  const handleFitZoom = () => {
    const wrapWidth = canvasWrapRef.current?.clientWidth ?? 900;
    if (layout.width <= 0) return;
    const rawFit = (wrapWidth - 8) / layout.width;
    const clamped = Math.max(0.65, Math.min(1.1, Number(rawFit.toFixed(2))));
    setZoom(clamped);
  };

  const handleRemoveSelectedLink = (linkId: string) => {
    onRemoveLink(linkId);
    if (selectedLinkId === linkId) {
      setSelectedLinkId(null);
    }
    onNotify?.('Removed citation link.');
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-graph-interactive="true"]')) return;
    const wrap = canvasWrapRef.current;
    if (!wrap) return;
    panStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: wrap.scrollLeft,
      scrollTop: wrap.scrollTop,
    };
    setIsPanning(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer IDs
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panStateRef.current;
    const wrap = canvasWrapRef.current;
    if (!pan || !pan.active || !wrap) return;
    wrap.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
    wrap.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panStateRef.current) return;
    panStateRef.current = null;
    setIsPanning(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
  };

  const connectPool = visiblePapers.length >= 2 ? visiblePapers : papers;

  return (
    <div className="main-scroll">
      <div className="graph-toolbar">
        <div className="graph-toolbar-row">
          <div className="segmented" role="group" aria-label="Citation view mode">
            <button
              type="button"
              className={`segmented-btn ${viewMode === 'map' ? 'active' : ''}`}
              onClick={() => setViewMode('map')}
            >
              <Network size={14} />
              <span>Map</span>
            </button>
            <button
              type="button"
              className={`segmented-btn ${viewMode === 'lineage' ? 'active' : ''}`}
              onClick={() => setViewMode('lineage')}
            >
              <ListTree size={14} />
              <span>Lineage</span>
            </button>
          </div>

          <div className="graph-toolbar-actions">
            <button
              type="button"
              className={`btn btn-sm ${connectOpen ? 'btn-primary' : 'btn-secondary'}`}
              onClick={handleToggleConnect}
            >
              <Link2 size={14} />
              <span>Connect</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleAutoLink}
              disabled={papers.length < 2}
            >
              <Sparkles size={14} />
              <span>Auto-link</span>
            </button>
          </div>
        </div>

        <div className="graph-filter-row">
          <div className="graph-filter-selects">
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
          </div>

          {viewMode === 'map' && !isMobileViewport && (
            <div className="graph-zoom-group" role="group" aria-label="Canvas zoom controls">
              <button
                type="button"
                className="btn-icon graph-zoom-btn"
                onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
                aria-label="Zoom out"
              >
                <ZoomOut size={14} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="graph-zoom-reset mono"
                onClick={() => setZoom(1)}
                aria-label="Reset zoom to 100%"
                title="Reset zoom to 100%"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="btn-icon graph-zoom-btn"
                onClick={() => setZoom((z) => Math.min(1.65, Number((z + 0.15).toFixed(2))))}
                aria-label="Zoom in"
              >
                <ZoomIn size={14} strokeWidth={1.75} />
              </button>
              <span className="graph-zoom-sep" aria-hidden="true" />
              <button
                type="button"
                className="graph-zoom-fit"
                onClick={handleFitZoom}
                aria-label="Fit graph to view"
                title="Fit graph to view"
              >
                <Maximize2 size={12} strokeWidth={1.75} />
                <span>Fit</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {connectOpen && connectPool.length >= 2 && (
        <form className="graph-connect-bar" onSubmit={handleConnectSubmit}>
          <select
            className="select-inline graph-connect-select"
            aria-label="From paper"
            value={connectFromId}
            onChange={(e) => {
              const nextFrom = e.target.value;
              setConnectFromId(nextFrom);
              if (nextFrom === connectToId) {
                const fallback = connectPool.find((p) => p.id !== nextFrom)?.id ?? '';
                setConnectToId(fallback);
              }
            }}
          >
            {connectPool.map((p) => (
              <option key={p.id} value={p.id}>
                {p.year} · {p.title.slice(0, 52)}
                {p.title.length > 52 ? '…' : ''}
              </option>
            ))}
          </select>

          <select
            className="select-inline"
            aria-label="Citation relation"
            value={connectRelation}
            onChange={(e) => setConnectRelation(e.target.value as CitationRelation)}
          >
            {(Object.keys(CITATION_RELATION_LABELS) as CitationRelation[]).map((rel) => (
              <option key={rel} value={rel}>
                {rel}
              </option>
            ))}
          </select>

          <select
            className="select-inline graph-connect-select"
            aria-label="To paper"
            value={connectToId}
            onChange={(e) => setConnectToId(e.target.value)}
          >
            {connectPool
              .filter((p) => p.id !== connectFromId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.year} · {p.title.slice(0, 52)}
                  {p.title.length > 52 ? '…' : ''}
                </option>
              ))}
          </select>

          <input
            type="text"
            className="input graph-connect-note"
            aria-label="Connection note"
            placeholder="Optional note (e.g. Builds on sparse attention)"
            value={connectNote}
            onChange={(e) => setConnectNote(e.target.value)}
          />

          <div className="graph-connect-actions">
            <button type="submit" className="btn btn-primary btn-sm">
              Add link
            </button>
            <button
              type="button"
              className="btn-icon graph-zoom-btn"
              onClick={() => setConnectOpen(false)}
              aria-label="Close connect bar"
            >
              <X size={14} />
            </button>
          </div>
        </form>
      )}

      {visiblePapers.length === 0 ? (
        <div className="empty-state">
          <GitFork size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            {papers.length === 0 ? 'No papers to map yet' : 'No papers in this graph filter'}
          </h2>
          <p style={{ maxWidth: '46ch', fontSize: '0.9rem' }}>
            {papers.length === 0
              ? 'Save papers from the Feed, triage discoveries in Radar, or import papers to map how ideas build on each other.'
              : 'Reset the collection or status filters above to see your full citation network.'}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
            {papers.length === 0 ? (
              <>
                {onOpenFeed && (
                  <button type="button" className="btn btn-primary" onClick={onOpenFeed}>
                    Browse Feed
                  </button>
                )}
                {onOpenImport && (
                  <button
                    type="button"
                    className={`btn ${onOpenFeed ? 'btn-secondary' : 'btn-primary'}`}
                    onClick={onOpenImport}
                  >
                    Import Paper
                  </button>
                )}
                {onLoadSampleLibrary && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={onLoadSampleLibrary}
                  >
                    Load sample library
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setCollectionFilter('all');
                  setStatusFilter('all');
                }}
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'map' ? (
        <>
          <div
            ref={canvasWrapRef}
            className={`graph-canvas-wrap ${
              isMobileViewport ? 'graph-canvas-wrap--portrait' : isPanning ? 'is-panning' : ''
            }`}
            onPointerDown={isMobileViewport ? undefined : handlePointerDown}
            onPointerMove={isMobileViewport ? undefined : handlePointerMove}
            onPointerUp={isMobileViewport ? undefined : handlePointerEnd}
            onPointerCancel={isMobileViewport ? undefined : handlePointerEnd}
            onClick={(e) => {
              const target = e.target as HTMLElement | null;
              if (!target?.closest('[data-graph-interactive="true"]')) {
                setSelectedLinkId(null);
              }
            }}
          >
            {isMobileViewport ? (
              <svg
                className={
                  portraitLayout.width <= 364 ? 'graph-svg graph-svg--portrait' : 'graph-svg'
                }
                width={portraitLayout.width <= 364 ? undefined : portraitLayout.width}
                height={portraitLayout.width <= 364 ? undefined : portraitLayout.height}
                viewBox={`0 0 ${portraitLayout.width} ${portraitLayout.height}`}
                preserveAspectRatio="xMinYMin meet"
                role="img"
                aria-label="Vertical chronological citation relationship graph"
              >
                <defs>
                  <filter id="graph-card-shadow" x="-6%" y="-8%" width="112%" height="122%">
                    <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#141413" floodOpacity="0.06" />
                  </filter>
                  <marker
                    id="graph-arrow-cites"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--accent)" />
                  </marker>
                  <marker
                    id="graph-arrow-extends"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--status-done-ink)" />
                  </marker>
                  <marker
                    id="graph-arrow-contrasts"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--status-skimmed-ink)" />
                  </marker>
                  <marker
                    id="graph-arrow-related"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--ink-muted)" />
                  </marker>
                  <marker
                    id="graph-arrow-muted"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--border-strong)" />
                  </marker>
                </defs>

                {/* Portrait Citation Edges */}
                {portraitLayout.routedEdges.map(({ link, pathD, midX, midY, label, pillWidth }) => {
                  const rel = RELATION_STYLE[link.relation];
                  const isSelectedEdge = selectedLinkId === link.id;
                  const isHighlighted =
                    isSelectedEdge ||
                    !connectedToHovered ||
                    (connectedToHovered.has(link.fromPaperId) &&
                      connectedToHovered.has(link.toPaperId));

                  return (
                    <g
                      key={link.id}
                      data-graph-interactive="true"
                      opacity={isHighlighted ? 1 : 0.22}
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedLinkId((prev) => (prev === link.id ? null : link.id));
                      }}
                    >
                      <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isHighlighted ? rel.color : 'var(--border-strong)'}
                        strokeWidth={isSelectedEdge ? 2.4 : isHighlighted ? 1.7 : 1.2}
                        strokeDasharray={rel.dash}
                        markerEnd={isHighlighted ? `url(#${rel.markerId})` : 'url(#graph-arrow-muted)'}
                      />
                      <rect
                        x={midX - pillWidth / 2}
                        y={midY - 8.5}
                        width={pillWidth}
                        height="17"
                        rx="8.5"
                        fill={isSelectedEdge ? 'var(--accent-soft)' : 'var(--surface)'}
                        stroke={isSelectedEdge ? 'var(--accent)' : 'var(--border)'}
                        strokeWidth={isSelectedEdge ? 1.4 : 1}
                      />
                      <text
                        x={midX}
                        y={midY + 3.2}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight={isSelectedEdge ? '650' : '550'}
                        fill={isSelectedEdge ? 'var(--accent)' : rel.color}
                        fontFamily="var(--font-mono)"
                      >
                        {label}
                      </text>
                    </g>
                  );
                })}

                {/* Portrait Paper Nodes */}
                {portraitLayout.sortedPapers.map((paper) => {
                  const pos = portraitLayout.positions.get(paper.id);
                  if (!pos) return null;
                  const palette = STATUS_NODE_COLORS[paper.status];
                  const isSelected = selectedPaperId === paper.id;
                  const isDimmed = Boolean(connectedToHovered && !connectedToHovered.has(paper.id));
                  const [line1, line2] = wrapTwoLines(paper.title, 28);
                  const count = linkCountsByPaper.get(paper.id) ?? 0;

                  return (
                    <g
                      key={paper.id}
                      data-graph-interactive="true"
                      transform={`translate(${P_PAD_X}, ${pos.y - P_CARD_H / 2})`}
                      opacity={isDimmed ? 0.28 : 1}
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectPaper(paper.id);
                      }}
                    >
                      <rect
                        width={P_CARD_W}
                        height={P_CARD_H}
                        rx="4"
                        filter="url(#graph-card-shadow)"
                        fill={isSelected ? 'var(--accent-soft)' : 'var(--surface)'}
                        stroke={isSelected ? 'var(--accent)' : 'var(--border-strong)'}
                        strokeWidth={isSelected ? 2 : 1.15}
                      />
                      <circle cx="14" cy="14.5" r="3.5" fill={palette.stroke} />
                      <text
                        x="23"
                        y="18"
                        fontSize="10.5"
                        fontWeight="700"
                        fill="var(--ink)"
                        fontFamily="var(--font-mono)"
                      >
                        {paper.year}
                      </text>
                      <text
                        x="56"
                        y="18"
                        fontSize="9.8"
                        fontWeight="600"
                        fill={isSelected ? 'var(--accent)' : 'var(--ink-muted)'}
                        fontFamily="var(--font-mono)"
                      >
                        {paper.bibtexKey.length > 15
                          ? `${paper.bibtexKey.slice(0, 14)}…`
                          : paper.bibtexKey}
                      </text>
                      {count > 0 && (
                        <text
                          x={P_CARD_W - 10}
                          y="18"
                          textAnchor="end"
                          fontSize="9.2"
                          fontWeight="550"
                          fill="var(--ink-muted)"
                          fontFamily="var(--font-mono)"
                        >
                          {count} {count === 1 ? 'link' : 'links'}
                        </text>
                      )}
                      <text
                        x="12"
                        y="37"
                        fontSize="12.2"
                        fontWeight="600"
                        fill="var(--ink)"
                        fontFamily="var(--font-serif)"
                      >
                        {line1}
                      </text>
                      {line2 && (
                        <text
                          x="12"
                          y="53"
                          fontSize="12"
                          fontWeight="600"
                          fill="var(--ink)"
                          fontFamily="var(--font-serif)"
                        >
                          {line2}
                        </text>
                      )}
                      <text
                        x="12"
                        y="72"
                        fontSize="10.2"
                        fill="var(--ink-muted)"
                        fontFamily="var(--font-sans)"
                      >
                        {formatCardFooter(paper)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            ) : (
              <svg
                className="graph-svg"
                width={Math.round(layout.width * zoom)}
                height={Math.round(layout.height * zoom)}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label="Chronological citation relationship graph"
              >
                <defs>
                  <filter id="graph-card-shadow" x="-6%" y="-8%" width="112%" height="122%">
                    <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#141413" floodOpacity="0.06" />
                  </filter>
                  <marker
                    id="graph-arrow-cites"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--accent)" />
                  </marker>
                  <marker
                    id="graph-arrow-extends"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--status-done-ink)" />
                  </marker>
                  <marker
                    id="graph-arrow-contrasts"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--status-skimmed-ink)" />
                  </marker>
                  <marker
                    id="graph-arrow-related"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--ink-muted)" />
                  </marker>
                  <marker
                    id="graph-arrow-muted"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,0 L8,4 L0,8 Z" fill="var(--border-strong)" />
                  </marker>
                </defs>

                {/* Year axis baseline guides */}
                {layout.years.map((yr, idx) => {
                  const x = layout.getColX(idx);
                  return (
                    <g key={yr}>
                      <line
                        x1={x}
                        y1={34}
                        x2={x}
                        y2={layout.height - 14}
                        stroke="var(--border)"
                        strokeDasharray="3 4"
                      />
                      <text
                        x={x}
                        y={22}
                        textAnchor="middle"
                        fontSize="11.5"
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
                {layout.routedEdges.map(({ link, pathD, midX, midY, label, pillWidth }) => {
                  const rel = RELATION_STYLE[link.relation];
                  const isSelectedEdge = selectedLinkId === link.id;
                  const isHighlighted =
                    isSelectedEdge ||
                    !connectedToHovered ||
                    (connectedToHovered.has(link.fromPaperId) &&
                      connectedToHovered.has(link.toPaperId));

                  return (
                    <g
                      key={link.id}
                      data-graph-interactive="true"
                      opacity={isHighlighted ? 1 : 0.22}
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedLinkId((prev) => (prev === link.id ? null : link.id));
                      }}
                    >
                      <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isHighlighted ? rel.color : 'var(--border-strong)'}
                        strokeWidth={isSelectedEdge ? 2.4 : isHighlighted ? 1.7 : 1.2}
                        strokeDasharray={rel.dash}
                        markerEnd={isHighlighted ? `url(#${rel.markerId})` : 'url(#graph-arrow-muted)'}
                      />
                      <rect
                        x={midX - pillWidth / 2}
                        y={midY - 10}
                        width={pillWidth}
                        height="20"
                        rx="10"
                        fill={isSelectedEdge ? 'var(--accent-soft)' : 'var(--surface)'}
                        stroke={isSelectedEdge ? 'var(--accent)' : 'var(--border)'}
                        strokeWidth={isSelectedEdge ? 1.4 : 1}
                      />
                      <text
                        x={midX}
                        y={midY + 3.5}
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight={isSelectedEdge ? '650' : '550'}
                        fill={isSelectedEdge ? 'var(--accent)' : rel.color}
                        fontFamily="var(--font-mono)"
                      >
                        {label}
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
                  const [line1, line2] = wrapTwoLines(paper.title, 26);
                  const count = linkCountsByPaper.get(paper.id) ?? 0;

                  return (
                    <g
                      key={paper.id}
                      data-graph-interactive="true"
                      transform={`translate(${pos.x - CARD_W / 2}, ${pos.y - CARD_H / 2})`}
                      opacity={isDimmed ? 0.28 : 1}
                      style={{ cursor: 'pointer' }}
                      onMouseEnter={() => setHoveredId(paper.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectPaper(paper.id);
                      }}
                    >
                      <rect
                        width={CARD_W}
                        height={CARD_H}
                        rx="4"
                        filter="url(#graph-card-shadow)"
                        fill={isSelected ? 'var(--accent-soft)' : 'var(--surface)'}
                        stroke={isSelected ? 'var(--accent)' : 'var(--border-strong)'}
                        strokeWidth={isSelected ? 2 : 1.15}
                      />
                      <circle cx="15" cy="16" r="4" fill={palette.stroke} />
                      <text
                        x="25"
                        y="19.5"
                        fontSize="10"
                        fontWeight="600"
                        fill={isSelected ? 'var(--accent)' : 'var(--ink-muted)'}
                        fontFamily="var(--font-mono)"
                      >
                        {paper.bibtexKey.length > 18
                          ? `${paper.bibtexKey.slice(0, 17)}…`
                          : paper.bibtexKey}
                      </text>
                      {count > 0 && (
                        <text
                          x={CARD_W - 11}
                          y="19.5"
                          textAnchor="end"
                          fontSize="9.5"
                          fontWeight="550"
                          fill="var(--ink-muted)"
                          fontFamily="var(--font-mono)"
                        >
                          {count} {count === 1 ? 'link' : 'links'}
                        </text>
                      )}
                      <text
                        x="12"
                        y="38"
                        fontSize="12.2"
                        fontWeight="600"
                        fill="var(--ink)"
                        fontFamily="var(--font-serif)"
                      >
                        {line1}
                      </text>
                      {line2 && (
                        <text
                          x="12"
                          y="54"
                          fontSize="12"
                          fontWeight="600"
                          fill="var(--ink)"
                          fontFamily="var(--font-serif)"
                        >
                          {line2}
                        </text>
                      )}
                      <text
                        x="12"
                        y="73"
                        fontSize="10.2"
                        fill="var(--ink-muted)"
                        fontFamily="var(--font-sans)"
                      >
                        {formatCardFooter(paper)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>

          {activeSelectedLink && (
            <div className="graph-edge-bar" role="region" aria-label="Selected citation link details">
              <div className="graph-edge-bar-main">
                <button
                  type="button"
                  className="graph-edge-paper-btn"
                  onClick={() => onSelectPaper(activeSelectedLink.fromPaperId)}
                >
                  {paperMap.get(activeSelectedLink.fromPaperId)?.bibtexKey ?? 'Paper'}
                </button>
                <span className={`graph-rel-tag graph-rel-${activeSelectedLink.relation}`}>
                  <ArrowRight size={12} />
                  <span>{activeSelectedLink.relation}</span>
                </span>
                <button
                  type="button"
                  className="graph-edge-paper-btn"
                  onClick={() => onSelectPaper(activeSelectedLink.toPaperId)}
                >
                  {paperMap.get(activeSelectedLink.toPaperId)?.bibtexKey ?? 'Paper'}
                </button>
                {activeSelectedLink.note && (
                  <span className="graph-edge-note">{activeSelectedLink.note}</span>
                )}
              </div>
              <div className="graph-edge-bar-actions">
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => handleRemoveSelectedLink(activeSelectedLink.id)}
                >
                  <Trash2 size={13} />
                  <span>Remove</span>
                </button>
                <button
                  type="button"
                  className="btn-icon graph-zoom-btn"
                  onClick={() => setSelectedLinkId(null)}
                  aria-label="Close link inspector"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          <div className="graph-legend-bar">
            <div className="graph-legend">
              {(Object.keys(STATUS_LABELS) as ReadingStatus[]).map((st) => (
                <span key={st} className="graph-legend-item">
                  <span
                    className="watch-dot"
                    style={{
                      backgroundColor: STATUS_NODE_COLORS[st].stroke,
                      width: 8,
                      height: 8,
                    }}
                  />
                  <span>{STATUS_LABELS[st]}</span>
                </span>
              ))}
            </div>

            <div className="graph-legend graph-legend-relations">
              {(Object.keys(RELATION_STYLE) as CitationRelation[]).map((rel) => {
                const cfg = RELATION_STYLE[rel];
                return (
                  <span key={rel} className="graph-legend-item">
                    <svg width="18" height="8" aria-hidden="true">
                      <line
                        x1="0"
                        y1="4"
                        x2="18"
                        y2="4"
                        stroke={cfg.color}
                        strokeWidth="1.8"
                        strokeDasharray={cfg.dash}
                      />
                    </svg>
                    <span>{cfg.shortLabel}</span>
                  </span>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <div className="graph-lineage">
          {yearsDescending.map(({ year, papers: yearPapers }) => (
            <section key={year} className="graph-year-group" aria-label={`Year ${year}`}>
              <div className="graph-year-heading">
                <span className="mono graph-year-num">{year}</span>
                <span className="graph-year-count">
                  {yearPapers.length} {yearPapers.length === 1 ? 'paper' : 'papers'}
                </span>
                <span className="graph-year-rule" aria-hidden="true" />
              </div>

              <div className="graph-tl-list">
                {yearPapers.map((paper) => {
                  const palette = STATUS_NODE_COLORS[paper.status];
                  const isSelected = selectedPaperId === paper.id;
                  const outgoing = visibleLinks.filter((l) => l.fromPaperId === paper.id);
                  const incoming = visibleLinks.filter((l) => l.toPaperId === paper.id);

                  return (
                    <article
                      key={paper.id}
                      className={`graph-tl-row ${isSelected ? 'selected' : ''}`}
                    >
                      <div className="graph-tl-meta">
                        <div className="graph-tl-meta-left">
                          <span className="graph-tl-status">
                            <span
                              className="watch-dot"
                              style={{ backgroundColor: palette.stroke, width: 8, height: 8 }}
                            />
                            <span>{STATUS_LABELS[paper.status]}</span>
                          </span>
                          <span className="mono graph-tl-bib">{paper.bibtexKey}</span>
                          {paper.venue && <span className="graph-tl-venue">{paper.venue}</span>}
                        </div>

                        <button
                          type="button"
                          className="btn btn-ghost btn-sm graph-tl-link-btn"
                          onClick={() => openConnectComposer(paper.id)}
                          disabled={connectPool.length < 2}
                        >
                          <Plus size={13} />
                          <span>Link</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        className="graph-tl-title-btn"
                        onClick={() => onSelectPaper(paper.id)}
                      >
                        {paper.title}
                      </button>

                      <div className="graph-tl-authors">{paper.authors.slice(0, 4).join(', ')}</div>

                      {(outgoing.length > 0 || incoming.length > 0) && (
                        <div className="graph-tl-links">
                          {outgoing.map((link) => {
                            const target = paperMap.get(link.toPaperId);
                            if (!target) return null;
                            const rel = RELATION_STYLE[link.relation];
                            return (
                              <div key={link.id} className="graph-tl-link-item">
                                <span
                                  className={`graph-rel-tag graph-rel-${link.relation}`}
                                  style={{ color: rel.color }}
                                >
                                  <ArrowRight size={13} />
                                  <span>{rel.shortLabel}</span>
                                </span>
                                <button
                                  type="button"
                                  className="graph-tl-target"
                                  onClick={() => onSelectPaper(target.id)}
                                >
                                  <span>{target.title}</span>
                                  <span className="mono graph-tl-target-yr">({target.year})</span>
                                </button>
                                <button
                                  type="button"
                                  className="graph-tl-unlink"
                                  onClick={() => handleRemoveSelectedLink(link.id)}
                                  aria-label={`Remove ${rel.shortLabel} link to ${target.title}`}
                                >
                                  <X size={13} />
                                </button>
                                {link.note && <span className="graph-tl-note">{link.note}</span>}
                              </div>
                            );
                          })}

                          {incoming.map((link) => {
                            const source = paperMap.get(link.fromPaperId);
                            if (!source) return null;
                            const rel = RELATION_STYLE[link.relation];
                            return (
                              <div key={link.id} className="graph-tl-link-item">
                                <span
                                  className={`graph-rel-tag graph-rel-${link.relation}`}
                                  style={{ color: rel.color }}
                                >
                                  <ArrowLeft size={13} />
                                  <span>{rel.incomingLabel}</span>
                                </span>
                                <button
                                  type="button"
                                  className="graph-tl-target"
                                  onClick={() => onSelectPaper(source.id)}
                                >
                                  <span>{source.title}</span>
                                  <span className="mono graph-tl-target-yr">({source.year})</span>
                                </button>
                                <button
                                  type="button"
                                  className="graph-tl-unlink"
                                  onClick={() => handleRemoveSelectedLink(link.id)}
                                  aria-label={`Remove ${rel.incomingLabel} link from ${source.title}`}
                                >
                                  <X size={13} />
                                </button>
                                {link.note && <span className="graph-tl-note">{link.note}</span>}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
