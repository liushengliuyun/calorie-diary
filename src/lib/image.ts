/** Downscale a photo in the WebView (canvas) and return JPEG base64 + a data-URL preview. */
export async function prepareImage(
  file: File,
  maxSide = 1024,
  quality = 0.82,
): Promise<{ base64: string; previewUrl: string }> {
  if (!file.type.startsWith("image/")) {
    throw new Error("请选择图片文件");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || maxSide) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || maxSide) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("当前环境无法处理图片");
    // Transparent PNGs become black in JPEG; paint a white backdrop first.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    if (!base64) throw new Error("图片编码失败");
    return { base64, previewUrl: dataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("无法读取这张图片，请换一张试试"));
    img.src = src;
  });
}
