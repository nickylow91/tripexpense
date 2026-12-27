/**
 * Downscales large mobile camera receipt photos to max 1600px JPEG on the client.
 * Keeps small PNG/GIF/WebP files untouched or gracefully falls back on any decode error.
 */
export async function compressReceiptImage(file, maxDimension = 1600, quality = 0.82) {
  if (!file || !file.type?.startsWith('image/')) {
    return file;
  }
  // Keep small files (< 350 KB) intact as-is to preserve crisp receipts & avoid unnecessary re-encoding
  if (file.size < 350 * 1024) {
    return file;
  }
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('read failed'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode failed'));
      el.src = dataUrl;
    });

    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) return file;

    let targetW = w;
    let targetH = h;
    if (Math.max(w, h) > maxDimension) {
      const ratio = maxDimension / Math.max(w, h);
      targetW = Math.round(w * ratio);
      targetH = Math.round(h * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    );
    if (!blob || blob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'receipt';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
