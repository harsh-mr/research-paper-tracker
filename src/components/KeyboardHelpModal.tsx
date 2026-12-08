import { X } from 'lucide-react';

interface KeyboardHelpModalProps {
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: '/', desc: 'Focus global paper search' },
  { keys: 'i', desc: 'Open Import Paper modal' },
  { keys: 'j / k', desc: 'Scroll to next / previous briefing or Radar entry' },
  { keys: 'o', desc: 'Open Go Deeper drawer (Builder specs, visuals, source)' },
  { keys: 'c', desc: 'Stage paper for Side-by-Side SOTA Compare' },
  { keys: 's', desc: 'Save focused paper to your Reading Queue' },
  { keys: 'Shift+S', desc: 'Share focused post or slide with a friend' },
  { keys: 'l', desc: 'Toggle like on focused paper' },
  { keys: 'x', desc: 'Dismiss focused Radar entry (Radar view)' },
  { keys: '← / →', desc: 'Swipe mode: pass / save the top card' },
  { keys: '↑', desc: 'Swipe mode: save as high-priority must-read' },
  { keys: 'Space', desc: 'Swipe mode: next slide (Shift for back)' },
  { keys: 'z', desc: 'Swipe mode: undo the last swipe, including what the feed learned' },
  { keys: 'Esc', desc: 'Close lightbox, drawer, detail pane, or active modal' },
  { keys: '?', desc: 'Toggle keyboard shortcuts dialog' },
];

export function KeyboardHelpModal({ onClose }: KeyboardHelpModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kbd-modal-title"
      onClick={onClose}
    >
      <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="kbd-modal-title" className="modal-title">
            Keyboard Shortcuts
          </h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {SHORTCUTS.map((item) => (
              <div
                key={item.keys}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 14,
                  paddingBottom: 8,
                  borderBottom: '1px solid var(--border)',
                }}
              >
                <span style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                  {item.desc}
                </span>
                <kbd
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 4,
                    padding: '2px 7px',
                    color: 'var(--ink)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.keys}
                </kbd>
              </div>
            ))}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
