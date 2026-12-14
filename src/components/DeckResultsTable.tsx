import { isSingleNumericCell, parseNumericCell } from '../services/deckBuilder';
import {
  formatReportedByLabel,
  sanitizeEvidenceUrl,
  type EvidenceReporter,
} from '../services/evidence';

export interface DeckResultsTableProps {
  columns: Array<{ label: string; better?: 'higher' | 'lower' }>;
  rows: Array<{
    method: string;
    sublabel?: string;
    values: string[];
    highlight?: boolean;
    badge?: string;
  }>;
  footnote?: string;
  takeawayLabel?: string;
  takeaway?: string;
  source?: string;
  sourceUrl?: string;
  differentSetup?: boolean;
  reportedBy?: EvidenceReporter;
  variant?: 'slide' | 'drawer';
}

export function DeckResultsTable({
  columns,
  rows,
  footnote,
  takeawayLabel,
  takeaway,
  source,
  sourceUrl,
  differentSetup = false,
  reportedBy,
  variant = 'slide',
}: DeckResultsTableProps) {
  const safeSourceUrl = sanitizeEvidenceUrl(sourceUrl);
  const reportedByLabel = formatReportedByLabel(reportedBy);
  const hasTakeawayCard = Boolean(takeaway?.trim());
  const hasFootnoteLine = !hasTakeawayCard && Boolean(footnote || source || safeSourceUrl);
  const hasEvidenceMeta = Boolean(reportedByLabel || differentSetup);

  // Compute min/max per column for spark-bar scaling (only across clean single-value numeric cells)
  const colRanges = columns.map((col, cIdx) => {
    const nums = rows
      .map((r) => {
        const raw = r.values[cIdx] ?? '';
        return isSingleNumericCell(raw) ? parseNumericCell(raw) : null;
      })
      .filter((v): v is number => v !== null);
    if (nums.length < 2) return null;
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    if (max <= 0 && min >= 0) return null;
    return { min, max, better: col.better };
  });

  const getBarWidth = (raw: string, cIdx: number): number | null => {
    const range = colRanges[cIdx];
    if (!range || !isSingleNumericCell(raw)) return null;
    const val = parseNumericCell(raw);
    if (val === null) return null;
    if (range.max === range.min) return 60;
    if (range.better === 'lower') {
      // Lower is better -> smaller bar visually shows lower cost/error/latency
      const ratio = range.max > 0 ? Math.max(0, val) / range.max : 0;
      return Math.max(12, Math.min(100, Math.round(ratio * 100)));
    }
    // For tightly clustered positive ranges (e.g. 2.80 -> 3.20), anchor to table min so gains are legible
    if (range.min > 0 && range.min / range.max >= 0.55) {
      const span = range.max - range.min;
      const norm = span > 0 ? (val - range.min) / span : 1;
      return Math.max(15, Math.min(100, Math.round(15 + norm * 85)));
    }
    const ratio = range.max > 0 ? Math.max(0, val) / range.max : 0;
    return Math.max(12, Math.min(100, Math.round(ratio * 100)));
  };

  // Compute proportional grid tracks from column content lengths so wide cells (e.g. "$253.52 / 5h 28m") never collide
  const colWeights = columns.map((col, cIdx) => {
    const cleanHeader = col.label.replace(/\s*[↑↓]\s*$/u, '').trim();
    const maxValLen = rows.reduce((acc, r) => Math.max(acc, (r.values[cIdx] ?? '').length), 0);
    const effectiveLen = Math.max(maxValLen, Math.min(12, cleanHeader.length * 0.72));
    return Number(Math.max(0.82, Math.min(1.65, effectiveLen / 7.5)).toFixed(2));
  });
  const methodWeight = columns.length >= 3 ? '1.42fr' : '1.55fr';
  const gridTemplate = `minmax(0, ${methodWeight}) ${colWeights.map((w) => `minmax(0, ${w}fr)`).join(' ')}`;

  const renderSourceInline = () =>
    safeSourceUrl ? (
      <a
        href={safeSourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="deck-results-source deck-results-source-link"
        style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '2px' }}
        onClick={(e) => e.stopPropagation()}
      >
        {source || 'Source'}
      </a>
    ) : (
      source && <span className="deck-results-source">{source}</span>
    );

  return (
    <div className={`deck-results-wrap deck-results-wrap--${variant}`}>
      <div
        className={`deck-results-table ${columns.length >= 3 ? 'deck-results-table--dense' : ''}`}
        role="table"
      >
        <div
          className="deck-results-head"
          role="row"
          style={{
            gridTemplateColumns: gridTemplate,
          }}
        >
          <span role="columnheader" className="deck-results-th deck-results-th--method">
            Method
          </span>
          {columns.map((col, cIdx) => {
            const cleanLabel = col.label.replace(/\s*[↑↓]\s*$/u, '').trim();
            return (
              <span key={cIdx} role="columnheader" className="deck-results-th deck-results-th--num">
                {cleanLabel}
                {col.better === 'higher' && (
                  <span className="deck-results-dir" aria-label="higher is better">
                    {' '}
                    ↑
                  </span>
                )}
                {col.better === 'lower' && (
                  <span className="deck-results-dir" aria-label="lower is better">
                    {' '}
                    ↓
                  </span>
                )}
              </span>
            );
          })}
        </div>

        <div className="deck-results-body" role="rowgroup">
          {rows.map((row, rIdx) => (
            <div
              key={rIdx}
              role="row"
              className={`deck-results-row ${row.highlight ? 'deck-results-row--highlight' : ''}`}
              style={{
                gridTemplateColumns: gridTemplate,
              }}
            >
              <div role="cell" className="deck-results-method">
                <span className="deck-results-method-name">{row.method}</span>
                {row.sublabel && (
                  <span className="deck-results-method-sub">{row.sublabel}</span>
                )}
                {row.badge && <span className="deck-results-badge">{row.badge}</span>}
              </div>

              {row.values.map((val, cIdx) => {
                const widthPct = getBarWidth(val, cIdx);
                return (
                  <div key={cIdx} role="cell" className="deck-results-cell">
                    <span className="deck-results-val">{val}</span>
                    {widthPct !== null && (
                      <span className="deck-results-bar-track" aria-hidden="true">
                        <span
                          className="deck-results-bar-fill"
                          style={{ width: `${widthPct}%` }}
                        />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {hasTakeawayCard && (
        <div className="deck-results-takeaway">
          <span className="deck-results-takeaway-label">
            {takeawayLabel?.trim() || 'Key Takeaway'}
          </span>
          <p className="deck-results-takeaway-text">
            {takeaway}
            {(source || safeSourceUrl) ? ' · ' : ''}
            {renderSourceInline()}
          </p>
        </div>
      )}

      {hasFootnoteLine && (
        <p className="deck-results-footnote">
          {footnote}
          {footnote && (source || safeSourceUrl) ? ' · ' : ''}
          {renderSourceInline()}
        </p>
      )}

      {hasEvidenceMeta && (
        <div
          className="deck-results-evidence-meta"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '6px',
            marginTop: '2px',
          }}
        >
          {reportedByLabel && (
            <span
              className="deck-results-reporter"
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '10.5px',
                color: 'var(--slide-ink-muted, var(--ink-muted))',
              }}
            >
              {reportedByLabel}
            </span>
          )}
          {differentSetup && (
            <span
              className="deck-results-setup-warning"
              role="note"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '2px 7px',
                borderRadius: '999px',
                fontFamily: 'var(--font-mono)',
                fontSize: '10.2px',
                fontWeight: 600,
                background: 'color-mix(in srgb, #d97706 16%, transparent)',
                color: 'var(--slide-ink, var(--ink))',
                border: '1px solid color-mix(in srgb, #d97706 42%, transparent)',
              }}
            >
              Different test setups
            </span>
          )}
        </div>
      )}
    </div>
  );
}
