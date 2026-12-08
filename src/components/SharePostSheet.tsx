import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Mail,
  MessageCircle,
  Send,
  Share2,
  X,
} from 'lucide-react';
import {
  buildShareChannels,
  type ShareablePost,
} from '../services/sharePost';

interface SharePostSheetProps {
  target: ShareablePost;
  onClose: () => void;
  onNotify?: (message: string) => void;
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
}: SharePostSheetProps) {
  const canLinkSlide =
    Boolean(target.postId) &&
    typeof target.slideIndex === 'number' &&
    target.slideIndex > 0 &&
    typeof target.slideCount === 'number' &&
    target.slideCount > 1;

  const [includeSlide, setIncludeSlide] = useState(false);
  const [copiedMode, setCopiedMode] = useState<'url' | 'summary' | null>(null);
  const copyBtnRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const channels = useMemo(
    () => buildShareChannels(target, { includeSlide: canLinkSlide && includeSlide }),
    [target, canLinkSlide, includeSlide],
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

  const flashCopied = (mode: 'url' | 'summary') => {
    setCopiedMode(mode);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedMode(null), 2000);
  };

  const handleCopyUrl = async () => {
    const ok = await copyTextToClipboard(channels.url);
    if (ok) {
      flashCopied('url');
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
      onClose();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      await handleCopyUrl();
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
            </div>
            <p className="share-preview-title">{channels.title}</p>
            {channels.summary && (
              <p className="share-preview-summary">{channels.summary}</p>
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

              <a
                href={channels.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-channel-btn"
              >
                <MessageCircle size={15} />
                <span>WhatsApp</span>
              </a>

              <a
                href={channels.xUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-channel-btn"
              >
                <span className="share-channel-x-glyph" aria-hidden="true">𝕏</span>
                <span>Post on X</span>
              </a>

              <a
                href={channels.linkedinUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="share-channel-btn"
              >
                <span className="share-channel-in-glyph" aria-hidden="true">in</span>
                <span>LinkedIn</span>
              </a>

              <a href={channels.emailUrl} className="share-channel-btn">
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
