import { useEffect, useRef } from 'react';
import { useOverlayBackStack } from '../utils/navigation.js';
import { CloseIcon } from './Icons.jsx';

let openModalCount = 0;

export function ModalSheet({ title, onClose, children, id }) {
  useOverlayBackStack(onClose);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    openModalCount += 1;
    if (openModalCount === 1) {
      document.documentElement.classList.add('modal-open');
    }
    return () => {
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.documentElement.classList.remove('modal-open');
        document.body.style.overflow = '';
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onCloseRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      id={id}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="modal-sheet">
        <div className="sheet-header">
          <h2>{title}</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <CloseIcon />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
