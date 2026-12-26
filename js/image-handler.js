export function resizeImage(file, maxWidth = 300, quality = 0.85, maxHeight = Infinity) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxWidth / img.width, maxHeight / img.height);
      const width = Math.round(img.width * scale);
      const height = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      // JPEG has no transparency, and see-through parts would otherwise turn black.
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          // Safari sets memory aside for every canvas on a page, and refuses more photos once it has run out.
          canvas.width = 0;
          canvas.height = 0;
          if (!blob) return reject(new Error('Canvas toBlob failed'));
          const dataUrl = URL.createObjectURL(blob);
          const ext = file.type === 'image/png' ? 'png' : 'jpg';
          const baseName = file.name.replace(/\.[^.]+$/, '');
          resolve({
            blob,
            dataUrl,
            filename: `${baseName}-${width}w.${ext}`,
            width,
            height,
          });
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };
    img.src = url;
  });
}

export function downloadImage(imageData) {
  const a = document.createElement('a');
  a.href = imageData.dataUrl || URL.createObjectURL(imageData.blob);
  a.download = imageData.filename;
  a.click();
}

export function downloadAllImages(images) {
  images.filter((img) => img.blob).forEach((img) => downloadImage(img));
}
