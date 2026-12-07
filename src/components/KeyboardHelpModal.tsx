import { X } from 'lucide-react';

interface KeyboardHelpModalProps {
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string; description: string }> = [
  { keys: '/', description: 'Focus global search' },
  { keys: 'i', description: 'Open Import Paper modal' },
  { keys: 'j / k', description: 'Step next / previous card in Feed or Radar' },
  { keys: '← / →', description: 'Step previous / next slide in active paper deck' },
  { keys: 's', description: 'Save focused card to Library' },
  { keys: 'l', description: 'Upvote / like focused paper in Feed' },
  { keys: 'x', description: 'Dismiss or restore focused Radar entry' },
  { keys: 'o / Enter', description: 'Open paper preview or detail pane' },
  { keys: 'p', description: 'Open PDF of focused Radar entry' },
  { keys: 'Esc', description: 'Close active modal or detail pane' },
  { keys: '?', description: 'Toggle keyboard shortcuts help' },
];

export function KeyboardHelpModal({ onClose }: KeyboardHelpModalProps) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="kbd-modal-title">
      <div className="modal-card" style={{ maxWidth: 460 }}>
        <div className="modal-header">
          <h2 id="kbd-modal-title" className="modal-title">
            Keyboard Shortcuts
          </h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 8 }}>
          {SHORTCUTS.map((item) => (
            <div
              key={item.keys}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '7px 0',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <span style={{ fontSize: '0.88rem', color: 'var(--ink)' }}>{item.description}</span>
              <kbd className="kbd-hint" style={{ fontSize: '0.78rem', padding: '2px 7px' }}>
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
