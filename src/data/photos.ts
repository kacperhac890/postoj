/* Zdjęcia przed wysłaniem. Aparat w telefonie robi pliki po kilka MB
   z zapisanym miejscem zrobienia (GPS). Rysujemy je na nowo w mniejszym
   rozmiarze: wysyłka trwa chwilę, a dane o miejscu nie wychodzą z telefonu. */

/** Tyle zdjęć mieści jedna wiadomość (tak samo pilnuje baza). */
export const MAX_PHOTOS = 4;

export interface PreparedPhoto {
  id: string;
  blob: Blob;
  /** Podgląd w przeglądarce (object URL), do zwolnienia po użyciu. */
  url: string;
}

/** Wymiary po zmniejszeniu: dłuższy bok najwyżej `max`, bez powiększania. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() };
  } catch {
    /* Safari czyta HEIC tylko przez element <img>. */
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error("Nie da się odczytać tego zdjęcia. Wybierz plik JPG albo PNG.");
    }
  }
}

/** Rysuje źródło na nowo w mniejszym rozmiarze i zapisuje jako JPEG. */
async function toJpeg(source: CanvasImageSource, width: number, height: number, small: boolean): Promise<Blob> {
  const size = fitWithin(width, height, small ? 900 : 1600);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Przeglądarka nie pozwala przygotować zdjęcia.");
  /* JPEG nie ma przezroczystości: bez tła zrzut ekranu PNG miałby czarne dziury. */
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(source, 0, 0, size.width, size.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", small ? 0.65 : 0.82));
  if (!blob) throw new Error("Nie udało się przygotować zdjęcia. Spróbuj z innym.");
  return blob;
}

/** Zmniejsza zdjęcie z pliku. `small`: tryb bez konta, gdzie zdjęcie musi się zmieścić w pamięci przeglądarki. */
export async function preparePhoto(file: Blob, small: boolean): Promise<Blob> {
  const { source, width, height, done } = await decode(file);
  try {
    return await toJpeg(source, width, height, small);
  } finally {
    done();
  }
}

/** Klatka z podglądu aparatu. */
export const photoFromVideo = (video: HTMLVideoElement, small: boolean) =>
  toJpeg(video, video.videoWidth, video.videoHeight, small);

export const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Nie udało się odczytać zdjęcia."));
    r.readAsDataURL(blob);
  });
