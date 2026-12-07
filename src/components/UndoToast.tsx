import React, { useEffect, useRef } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { UndoAction } from '../types';

interface UndoToastProps {
  lastAction: UndoAction | null;
  onUndo: () => void;
  onDismiss: () => void;
}

export const UndoToast: React.FC<UndoToastProps> = ({ lastAction, onUndo, onDismiss }) => {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!lastAction) return;
    const timer = setTimeout(() => {
      onDismissRef.current();
    }, 6000);
    return () => clearTimeout(timer);
  }, [lastAction]);

  if (!lastAction) return null;

  return (
    <div
      key={`${lastAction.timestamp}-${lastAction.description}`}
      className="undo-toast-executive"
      role="status"
      aria-live="polite"
    >
      <span className="undo-toast-message">{lastAction.description}</span>
      <button
        type="button"
        className="btn btn-sm btn-primary undo-toast-btn"
        onClick={onUndo}
      >
        <RotateCcw size={14} aria-hidden="true" style={{ marginRight: '4px' }} />
        <span>Deshacer</span>
      </button>
      <button
        type="button"
        className="undo-toast-close"
        onClick={onDismiss}
        aria-label="Cerrar notificación"
        title="Cerrar notificación"
      >
        <X size={16} aria-hidden="true" />
      </button>
      <div className="undo-toast-progress-bar" aria-hidden="true" />
    </div>
  );
};
