import { PlusSquare, Share, X } from 'lucide-react';

interface InstallGuideModalProps {
  onClose: () => void;
}

export function InstallGuideModal({ onClose }: InstallGuideModalProps) {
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
      <div className="modal-card" style={{ maxWidth: 420 }}>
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
            Add Quanta Feed to your Home Screen for full-screen reading, instant launch, and offline access to your library and cached briefings.
          </p>

          <ol className="pwa-install-steps">
            <li className="pwa-install-step">
              <span className="pwa-install-step-icon" aria-hidden="true">
                <Share size={16} strokeWidth={1.85} />
              </span>
              <div>
                <strong>1. Tap Share in Safari</strong>
                <span>Look for the share icon in Safari&rsquo;s toolbar.</span>
              </div>
            </li>
            <li className="pwa-install-step">
              <span className="pwa-install-step-icon" aria-hidden="true">
                <PlusSquare size={16} strokeWidth={1.85} />
              </span>
              <div>
                <strong>2. Choose &ldquo;Add to Home Screen&rdquo;</strong>
                <span>Scroll the action sheet and tap Add in the top right.</span>
              </div>
            </li>
          </ol>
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
