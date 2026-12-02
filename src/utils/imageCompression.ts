export interface CompressedTicketResult {
  blob: Blob;
  dataUrl: string;
  base64: string;
  width: number;
  height: number;
  sizeKB: number;
}

const MAX_TICKET_WIDTH = 800;
const TICKET_JPEG_QUALITY = 0.6;

function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo leer la imagen del ticket.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Error al leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('No se pudo comprimir la imagen del ticket.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality
    );
  });
}

/**
 * Comprime una foto de ticket (archivo o captura de video) a máximo 800px de ancho
 * y formato JPEG calidad 0.6 directamente en el navegador para minimizar costos de Storage.
 */
export async function compressTicketImage(
  source: File | Blob | HTMLVideoElement,
  maxWidth: number = MAX_TICKET_WIDTH,
  quality: number = TICKET_JPEG_QUALITY
): Promise<CompressedTicketResult> {
  let sourceWidth = 0;
  let sourceHeight = 0;
  let drawable: CanvasImageSource;

  if (source instanceof HTMLVideoElement) {
    sourceWidth = source.videoWidth || 800;
    sourceHeight = source.videoHeight || 600;
    drawable = source;
  } else {
    const rawDataUrl = await readFileAsDataUrl(source);
    const img = await loadImageFromSrc(rawDataUrl);
    sourceWidth = img.naturalWidth || img.width;
    sourceHeight = img.naturalHeight || img.height;
    drawable = img;
  }

  const scale = sourceWidth > maxWidth ? maxWidth / sourceWidth : 1;
  const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
  const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Tu navegador no soporta compresión de imágenes en Canvas.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(drawable, 0, 0, targetWidth, targetHeight);

  const blob = await canvasToJpegBlob(canvas, quality);
  const dataUrl = await readFileAsDataUrl(blob);
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const sizeKB = Math.max(1, Math.round(blob.size / 1024));

  return {
    blob,
    dataUrl,
    base64,
    width: targetWidth,
    height: targetHeight,
    sizeKB,
  };
}
