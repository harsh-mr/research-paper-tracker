import { X } from 'lucide-react';
import type { ToastMessage } from '../state/useTrackerStore';

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast ${toast.tone === 'error' ? 'toast-error' : ''}`}
        >
          <span>{toast.message}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  background: 'transparent',
                  borderColor: 'currentColor',
                  color: 'inherit',
                  opacity: 0.92,
                }}
                onClick={() => {
                  toast.onAction?.();
                  onDismiss(toast.id);
                }}
              >
                {toast.actionLabel}
              </button>
            )}
            <button
              type="button"
              className="rail-icon-btn"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              style={{ color: 'inherit' }}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
