import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { sounds } from '../../lib/sounds';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  width?: number | string;
  icon?: React.ReactNode;
  closeOnBackdrop?: boolean;
  zIndex?: number;
}

export function Modal({
  isOpen,
  onClose,
  title,
  children,
  width = 540,
  icon,
  closeOnBackdrop = true,
  zIndex = 1000,
}: ModalProps): React.ReactElement | null {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        sounds.playClick();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="app-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(10, 9, 16, 0.56)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex,
        padding: 20,
      }}
      onClick={() => {
        if (closeOnBackdrop) {
          sounds.playClick();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="glass-card animate-scale-in app-modal-dialog"
        style={{
          width,
          maxWidth: '94vw',
          maxHeight: '90dvh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: 'var(--shadow-lg)',
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 14,
          padding: 0,
          overflow: 'hidden',
          fontFamily: 'var(--font-family)',
          color: 'var(--text-main)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="app-modal-header"
          style={{
            padding: '15px 20px',
            borderBottom: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            backgroundColor: 'var(--bg-surface-soft)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {icon}
            <h3
              style={{
                fontSize: 15.5,
                fontWeight: 700,
                color: 'var(--text-main)',
                margin: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={() => {
              sounds.playClick();
              onClose();
            }}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 34,
              height: 34,
              borderRadius: 7,
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-beige-content app-modal-body" style={{ padding: 20, overflowY: 'auto', color: 'var(--text-main)' }}>
          {children}
        </div>
      </div>
    </div>
  );
}

export default Modal;
