import boldUrl from "../assets/archivo-pdf-bold.ttf?url";
import regularUrl from "../assets/archivo-pdf-regular.ttf?url";
import { readFont } from "../domain/pdf";
import type { PdfFont, Weight } from "../domain/pdf";
import { settlementFileName, settlementPdf } from "../domain/settlementPdf";
import type { SettlementDoc } from "../domain/settlementPdf";

let fonts: Promise<Record<Weight, PdfFont>> | null = null;

/** Czcionka do PDF. Wczytana wcześniej, żeby telefon otworzył udostępnianie zaraz po kliknięciu. */
export function loadPdfFonts() {
  const get = async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Nie udało się wczytać czcionki do PDF. Odśwież stronę i spróbuj ponownie.");
    return readFont(new Uint8Array(await res.arrayBuffer()));
  };
  fonts ??= Promise.all([get(regularUrl), get(boldUrl)]).then(([regular, bold]) => ({ regular, bold }));
  fonts.catch(() => (fonts = null));
  return fonts;
}

/** Telefon i tablet: systemowe udostępnianie (WhatsApp, SMS, e-mail). Komputer: plik na dysk. */
export const canSharePdf = () =>
  window.matchMedia("(pointer: coarse)").matches &&
  typeof navigator.canShare === "function" &&
  navigator.canShare({ files: [new File([], "a.pdf", { type: "application/pdf" })] });

export const settlementBytes = async (doc: SettlementDoc) => settlementPdf(doc, await loadPdfFonts());

/** Udostępnia albo zapisuje plik na tym urządzeniu. */
export async function shareSettlement(doc: SettlementDoc) {
  const bytes = await settlementBytes(doc);
  const file = new File([bytes], settlementFileName(doc), { type: "application/pdf" });
  if (canSharePdf()) {
    try {
      return await navigator.share({ files: [file] });
    } catch (err) {
      /* Zamknięte okno udostępniania to nie błąd. Inny powód: zapisujemy plik. */
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
