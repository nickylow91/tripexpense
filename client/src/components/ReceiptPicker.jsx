import { useEffect, useState } from 'react';
import { compressReceiptImage } from '../utils/imageCompress.js';
import { CameraIcon, ImageIcon, TrashIcon } from './Icons.jsx';

export function ReceiptPicker({
  idPrefix = 'receipt',
  label = 'Receipt photo (optional)',
  file,
  existingUrl,
  removed,
  onSelectFile,
  onRemove,
}) {
  const [previewUrl, setPreviewUrl] = useState(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function handleChange(e) {
    const picked = e.target.files?.[0];
    // Reset value so re-taking a photo with the same filename still triggers onChange
    e.target.value = '';
    if (!picked) return;
    const processed = await compressReceiptImage(picked);
    onSelectFile(processed);
  }

  const activePreview = previewUrl || (!removed ? existingUrl : null);

  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="receipt-picker-box">
        {activePreview && (
          <div className="receipt-preview-row">
            <img src={activePreview} alt="Receipt preview" className="receipt-preview-img" />
            <div className="receipt-preview-meta">
              <div className="receipt-preview-name">
                {file ? file.name : 'Current receipt attached'}
              </div>
              <button
                type="button"
                className="btn btn-danger-soft btn-sm"
                onClick={onRemove}
              >
                <TrashIcon size={14} /> Remove
              </button>
            </div>
          </div>
        )}

        <div className="receipt-actions-row">
          <label
            htmlFor={`${idPrefix}-camera`}
            className="btn btn-primary btn-sm"
            style={{ cursor: 'pointer', flex: 1 }}
          >
            <CameraIcon size={16} /> Take Photo
            <input
              id={`${idPrefix}-camera`}
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={handleChange}
            />
          </label>
          <label
            htmlFor={`${idPrefix}-gallery`}
            className="btn btn-secondary btn-sm"
            style={{ cursor: 'pointer', flex: 1 }}
          >
            <ImageIcon size={16} /> Gallery / File
            <input
              id={`${idPrefix}-gallery`}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleChange}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
