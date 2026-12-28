import { useEffect } from 'react';
import { useOverlayBackStack } from '../utils/navigation.js';
import { CloseIcon, DownloadIcon } from './Icons.jsx';

export function ReceiptLightbox({ src, title = 'Receipt', onClose }) {
  useOverlayBackStack(onClose);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lightbox-toolbar">
        <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{title}</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <a
            href={src}
            download
            className="btn btn-secondary btn-sm"
            style={{ background: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.28)', color: '#fff' }}
          >
            <DownloadIcon size={16} /> Save
          </a>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            aria-label="Close preview"
            style={{ background: 'rgba(255,255,255,0.18)', color: '#fff' }}
          >
            <CloseIcon size={18} />
          </button>
        </div>
      </div>
      <img src={src} alt={title} className="lightbox-img" />
    </div>
  );
}
