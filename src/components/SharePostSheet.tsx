import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Link2,
  Mail,
  MessageCircle,
  Send,
  Share2,
  X,
} from 'lucide-react';
import {
  buildConciseShareChannels,
  buildShareChannels,
  type ShareablePost,
} from '../services/sharePost';

export type ShareActionChannel =
  | 'copy_link'
  | 'copy_summary'
  | 'native'
  | 'download_card'
  | 'whatsapp'
  | 'x'
  | 'linkedin'
  | 'email';

interface SharePostSheetProps {
  target: ShareablePost;
  onClose: () => void;
  onNotify?: (message: string) => void;
  onShareAction?: (channel: ShareActionChannel) => void;
}

function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'AbortError'
  );
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea fallback
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function SharePostSheet({
  target,
  onClose,
  onNotify,
  onShareAction,
}: SharePostSheetProps) {
  const canLinkSlide =
    Boolean(target.postId) &&
    typeof target.slideIndex === 'number' &&
    target.slideIndex > 0 &&
    typeof target.slideCount === 'number' &&
    target.slideCount > 1;

  const [includeSlide, setIncludeSlide] = useState(false);
  const [format, setFormat] = useState<'concise' | 'standard'>(
    target.enableConciseCard ? 'concise' : 'standard',
  );
  const [copiedMode, setCopiedMode] = useState<'url' | 'summary' | 'card' | null>(null);
  const [downloadingCard, setDownloadingCard] = useState(false);
  const copyBtnRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setFormat(target.enableConciseCard ? 'concise' : 'standard');
  }, [target]);

  const isConciseMode = Boolean(target.enableConciseCard) && format === 'concise';

  const channels = useMemo(
    () =>
      isConciseMode
        ? buildConciseShareChannels(target, { includeSlide: canLinkSlide && includeSlide })
        : buildShareChannels(target, {
            includeSlide: canLinkSlide && includeSlide,
            format: 'standard',
          }),
    [target, isConciseMode, canLinkSlide, includeSlide],
  );

  const supportsNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    copyBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [onClose]);

  const flashCopied = (mode: 'url' | 'summary' | 'card') => {
    setCopiedMode(mode);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedMode(null), 2000);
  };

  const handleCopyUrl = async () => {
    const ok = await copyTextToClipboard(channels.url);
    if (ok) {
      flashCopied('url');
      onShareAction?.('copy_link');
      onNotify?.(
        canLinkSlide && includeSlide
          ? `Copied link to Slide ${(target.slideIndex ?? 0) + 1}`
          : 'Copied post link to clipboard',
      );
    } else {
      onNotify?.(`Share link: ${channels.url}`);
    }
  };

  const handleCopyWithSummary = async () => {
    const ok = await copyTextToClipboard(channels.textWithUrl);
    if (ok) {
      flashCopied('summary');
      onShareAction?.('copy_summary');
      onNotify?.('Copied post summary + link');
    } else {
      onNotify?.(`Share link: ${channels.url}`);
    }
  };

  const handleNativeShare = async () => {
    if (!supportsNativeShare) return;
    try {
      await navigator.share({
        title: channels.title,
        text: channels.shareText,
        url: channels.url,
      });
      onShareAction?.('native');
      onClose();
    } catch (err) {
      if (isAbortError(err)) {
        return;
      }
      await handleCopyUrl();
    }
  };

  const handleDownloadCard = async () => {
    if (downloadingCard) return;
    setDownloadingCard(true);
    try {
      const { downloadResultCard } = await import('../services/shareCardCanvas');
      const result = await downloadResultCard(target, channels.url);
      if (result.ok) {
        flashCopied('card');
        onShareAction?.('download_card');
        onNotify?.(
          result.format === 'png'
            ? 'Downloaded share card (PNG)'
            : 'Downloaded share card (SVG)',
        );
      } else {
        onNotify?.('Could not download share card on this device');
      }
    } catch {
      onNotify?.('Could not download share card on this device');
    } finally {
      setDownloadingCard(false);
    }
  };

  return (
    <div
      className="modal-backdrop share-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-sheet-title"
      onClick={onClose}
    >
      <div
        className="modal-card share-sheet-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header share-sheet-header">
          <div className="share-sheet-heading">
            <Share2 size={15} className="share-sheet-heading-icon" />
            <h2 id="share-sheet-title" className="modal-title">
              Share Briefing
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close share dialog"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body share-sheet-body">
          <div className="share-preview-box">
            <div className="share-preview-meta">
              {target.topic && <span className="share-preview-topic">{target.topic}</span>}
              <span className="share-preview-source">{target.sourceLabel}</span>
              {target.enableConciseCard && (
                <div
                  role="group"
                  aria-label="Share format"
                  style={{
                    marginLeft: 'auto',
                    display: 'inline-flex',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--surface)',
                    overflow: 'hidden',
                  }}
                >
                  <button
                    type="button"
                    aria-pressed={format === 'concise'}
                    onClick={() => setFormat('concise')}
                    style={{
                      border: 0,
                      padding: '2px 9px',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      background: format === 'concise' ? 'var(--accent)' : 'transparent',
                      color: format === 'concise' ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                    }}
                  >
                    Concise
                  </button>
                  <button
                    type="button"
                    aria-pressed={format === 'standard'}
                    onClick={() => setFormat('standard')}
                    style={{
                      border: 0,
                      borderLeft: '1px solid var(--border)',
                      padding: '2px 9px',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      background: format === 'standard' ? 'var(--accent)' : 'transparent',
                      color: format === 'standard' ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                    }}
                  >
                    Standard
                  </button>
                </div>
              )}
            </div>

            {target.enableConciseCard ? (
              <>
                <p className="share-preview-title">{channels.title}</p>
                <div
                  data-testid="share-live-preview"
                  style={{
                    marginTop: '4px',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    fontSize: '0.8rem',
                    lineHeight: 1.48,
                    color: 'var(--ink-secondary)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {channels.textWithUrl}
                </div>
              </>
            ) : (
              <>
                <p className="share-preview-title">{channels.title}</p>
                {channels.summary && (
                  <p className="share-preview-summary">{channels.summary}</p>
                )}
              </>
            )}
          </div>

          <div className="share-url-group">
            <label htmlFor="share-permalink-input" className="share-section-label">
              Direct post link
            </label>
            <div className="share-url-row">
              <div className="share-url-input-wrap">
                <Link2 size={14} className="share-url-icon" aria-hidden="true" />
                <input
                  id="share-permalink-input"
                  type="text"
                  readOnly
                  value={channels.url}
                  className="share-url-input"
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Direct post link"
                />
              </div>
              <button
                ref={copyBtnRef}
                type="button"
                className={`btn btn-sm ${copiedMode === 'url' ? 'share-btn-copied' : 'btn-primary'}`}
                onClick={() => void handleCopyUrl()}
              >
                {copiedMode === 'url' ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedMode === 'url' ? 'Copied' : 'Copy link'}</span>
              </button>
            </div>

            {canLinkSlide && (
              <label className="share-slide-toggle">
                <input
                  type="checkbox"
                  checked={includeSlide}
                  onChange={(e) => setIncludeSlide(e.target.checked)}
                />
                <span>
                  Jump directly to <strong>Slide {(target.slideIndex ?? 0) + 1}</strong> of{' '}
                  {target.slideCount}
                </span>
              </label>
            )}
          </div>

          <div className="share-channels-section">
            <span className="share-section-label">Send to a friend</span>
            <div className="share-channels-grid">
              {supportsNativeShare && (
                <button
                  type="button"
                  className="share-channel-btn share-channel-btn--native"
                  onClick={() => void handleNativeShare()}
                >
                  <Send size={15} />
                  <span>Share via…</span>
                </button>
              )}

              <button
                type="button"
                className={`share-channel-btn ${copiedMode === 'summary' ? 'copied' : ''}`}
                onClick={() => void handleCopyWithSummary()}
              >
                {copiedMode === 'summary' ? <Check size={15} /> : <Copy size={15} />}
                <span>{copiedMode === 'summary' ? 'Copied summary' : 'Copy + summary'}</span>
              </button>

              {target.enableConciseCard && (
                <button
                  type="button"
                  className={`share-channel-btn ${copiedMode === 'card' ? 'copied' : ''}`}
                  disabled={downloadingCard}
                  onClick={() => void handleDownloadCard()}
                >
                  {copiedMode === 'card' ? <Check size={15} /> : <Download size={15} />}
                  <span>
                    {downloadingCard
                      ? 'Preparing card…'
                      : copiedMode === 'card'
                        ? 'Card downloaded'
                        : 'Download card'}
                  </span>
                </button>
              )}

              <a
                href={channels.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-channel-btn"
                onClick={() => onShareAction?.('whatsapp')}
              >
                <MessageCircle size={15} />
                <span>WhatsApp</span>
              </a>

              <a
                href={channels.xUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-channel-btn"
                onClick={() => onShareAction?.('x')}
              >
                <span className="share-channel-x-glyph" aria-hidden="true">𝕏</span>
                <span>Post on X</span>
              </a>

              <a
                href={channels.linkedinUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-channel-btn"
                onClick={() => onShareAction?.('linkedin')}
              >
                <span className="share-channel-in-glyph" aria-hidden="true">in</span>
                <span>LinkedIn</span>
              </a>

              <a
                href={channels.emailUrl}
                className="share-channel-btn"
                onClick={() => onShareAction?.('email')}
              >
                <Mail size={15} />
                <span>Email</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
