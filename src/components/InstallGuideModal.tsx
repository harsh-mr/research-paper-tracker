import { useState } from 'react';
import { Check, Copy, MoreVertical, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import type { InstallPlatform } from '../services/pwa';

interface InstallGuideModalProps {
  platform?: InstallPlatform;
  onClose: () => void;
}

export function InstallGuideModal({ platform = 'ios-safari', onClose }: InstallGuideModalProps) {
  const [copied, setCopied] = useState(false);

  const copySiteUrl = async () => {
    const url = 'https://quantafeed.com/';
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for restricted webviews
      window.prompt('Copy this link and open it in Safari or Chrome:', url);
    }
  };

  const renderSteps = () => {
    if (platform === 'ios-safari') {
      return (
        <ol className="pwa-install-steps">
          <li className="pwa-install-step">
            <span className="pwa-install-step-icon" aria-hidden="true">
              <Share size={16} strokeWidth={1.85} />
            </span>
            <div>
              <strong>1. Open Safari&rsquo;s Share menu</strong>
              <span>
                Tap the <strong>Share</strong> icon in Safari&rsquo;s bottom bar (on iOS 26 compact bar, tap <strong>&hellip;</strong> at the bottom right first, then <strong>Share</strong>).
              </span>
            </div>
          </li>
          <li className="pwa-install-step">
            <span className="pwa-install-step-icon" aria-hidden="true">
              <PlusSquare size={16} strokeWidth={1.85} />
            </span>
            <div>
              <strong>2. Tap &ldquo;Add to Home Screen&rdquo;</strong>
              <span>
                Scroll down (or tap <strong>More</strong> in the Share sheet), choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
              </span>
            </div>
          </li>
        </ol>
      );
    }

    if (platform === 'ios-chrome') {
      return (
        <ol className="pwa-install-steps">
          <li className="pwa-install-step">
            <span className="pwa-install-step-icon" aria-hidden="true">
              <Share size={16} strokeWidth={1.85} />
            </span>
            <div>
              <strong>1. Tap Share in Chrome&rsquo;s address bar</strong>
              <span>Look for the square-with-arrow Share icon at the top right of Chrome.</span>
            </div>
          </li>
          <li className="pwa-install-step">
            <span className="pwa-install-step-icon" aria-hidden="true">
              <PlusSquare size={16} strokeWidth={1.85} />
            </span>
            <div>
              <strong>2. Choose &ldquo;Add to Home Screen&rdquo;</strong>
              <span>
                Scroll down (or tap <strong>More</strong>), tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>. If it isn&rsquo;t listed, copy the link below and open it in <strong>Safari</strong>.
              </span>
            </div>
          </li>
        </ol>
      );
    }

    if (platform === 'ios-other') {
      return (
        <ol className="pwa-install-steps">
          <li className="pwa-install-step">
            <span className="pwa-install-step-icon" aria-hidden="true">
              <Smartphone size={16} strokeWidth={1.85} />
            </span>
            <div>
              <strong>1. Open quantafeed.com in Safari</strong>
              <span>
                In-app browsers and some iOS browsers hide Home Screen install. Copy the link below or tap <strong>Open in Safari</strong>.
              </span>
            </div>
          </li>
          <li className="pwa-install-step">
            <span className="pwa-install-step-icon" aria-hidden="true">
              <PlusSquare size={16} strokeWidth={1.85} />
            </span>
            <div>
              <strong>2. Tap Share &rarr; &ldquo;Add to Home Screen&rdquo;</strong>
              <span>In Safari, open the Share menu, scroll (or tap More), and choose Add to Home Screen.</span>
            </div>
          </li>
        </ol>
      );
    }

    if (platform === 'android') {
      return (
        <ol className="pwa-install-steps">
          <li className="pwa-install-step">
            <span className="pwa-install-step-icon" aria-hidden="true">
              <MoreVertical size={16} strokeWidth={1.85} />
            </span>
            <div>
              <strong>1. Open Chrome&rsquo;s browser menu (&#8942;)</strong>
              <span>
                Tap the three-dot menu at the top right of Chrome. If you opened this inside another app, choose <strong>Open in Chrome</strong> first.
              </span>
            </div>
          </li>
          <li className="pwa-install-step">
            <span className="pwa-install-step-icon" aria-hidden="true">
              <PlusSquare size={16} strokeWidth={1.85} />
            </span>
            <div>
              <strong>2. Tap &ldquo;Add to Home screen&rdquo; &rarr; Install</strong>
              <span>Confirm <strong>Install</strong> to get the standalone app icon, offline reading, and Share-to-Quanta-Feed.</span>
            </div>
          </li>
        </ol>
      );
    }

    return (
      <ol className="pwa-install-steps">
        <li className="pwa-install-step">
          <span className="pwa-install-step-icon" aria-hidden="true">
            <Smartphone size={16} strokeWidth={1.85} />
          </span>
          <div>
            <strong>Chrome / Edge</strong>
            <span>
              Click the install icon on the right side of the address bar, or open the browser menu &rarr; <strong>Install Quanta Feed</strong>.
            </span>
          </div>
        </li>
        <li className="pwa-install-step">
          <span className="pwa-install-step-icon" aria-hidden="true">
            <PlusSquare size={16} strokeWidth={1.85} />
          </span>
          <div>
            <strong>Safari (macOS)</strong>
            <span>
              Choose <strong>File &rarr; Add to Dock&hellip;</strong> from the menu bar.
            </span>
          </div>
        </li>
      </ol>
    );
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-guide-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: 430 }}>
        <div className="modal-header">
          <h2 id="install-guide-title" className="modal-title">
            Install Quanta Feed
          </h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close install instructions"
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
            Install Quanta Feed for a full-screen app window, instant launch, and offline access to your library and cached briefings.
          </p>

          {renderSteps()}

          {platform !== 'desktop' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => void copySiteUrl()}
            >
              {copied ? <Check size={14} strokeWidth={2} /> : <Copy size={14} strokeWidth={1.85} />}
              <span>{copied ? 'Copied quantafeed.com' : 'Copy link (quantafeed.com)'}</span>
            </button>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
