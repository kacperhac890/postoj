import { create } from "zustand";
import type { SettlementDoc } from "../domain/settlementPdf";
import { flushQueue, supabase } from "./cloud";
import { isCloudMode } from "./issues";
import { useSession } from "./session";
import { settlementBytes } from "./settlementFile";

/* Rozliczenia wysłane kierowcom e-mailem. Adres i uprawnienia ustala baza,
   wysyła funkcja Edge postoj-mail. */

export interface SentMail {
  email: string;
  at: string;
}

/** Ostatnia udana wysyłka każdego rozliczenia. */
export const useSentMails = create<{ user: string | null; sent: Record<string, SentMail> }>(() => ({ user: null, sent: {} }));

export async function loadSentMails() {
  const user = useSession.getState().user?.id ?? null;
  if (useSentMails.getState().user !== user) useSentMails.setState({ user, sent: {} });
  if (!supabase || !isCloudMode()) return;
  const { data } = await supabase
    .from("postoj_settlement_mails")
    .select("entry_id, email, created_at")
    .eq("state", "sent")
    .order("created_at", { ascending: false })
    .limit(1000);
  if (!data || (useSession.getState().user?.id ?? null) !== user) return;
  const sent: Record<string, SentMail> = {};
  for (const r of data as Array<{ entry_id: string; email: string; created_at: string }>)
    sent[r.entry_id] ??= { email: r.email, at: r.created_at };
  useSentMails.setState({ sent });
}

function base64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Wysyła rozliczenie na adres z karty kierowcy. Zwraca ten adres. */
export async function mailSettlement(doc: SettlementDoc): Promise<string> {
  if (!supabase || !isCloudMode()) throw new Error("Wysyłka e-mailem działa po zalogowaniu na swoje konto.");
  const pdf = base64(await settlementBytes(doc));
  /* Świeżo zapisane rozliczenie albo adres musi najpierw dotrzeć do bazy. */
  await flushQueue();
  const { data, error } = await supabase.functions.invoke("postoj-mail", { body: { entry: doc.entry.id, pdf } });
  if (error) {
    const context = (error as { context?: Response }).context;
    let message = "";
    try {
      message = ((await context?.json()) as { error?: string } | undefined)?.error ?? "";
    } catch {
      /* odpowiedź bez JSON */
    }
    if (!message && context?.status === 404) message = "Funkcja wysyłki nie jest wdrożona w Supabase (postoj-mail).";
    throw new Error(message || "Nie udało się połączyć z funkcją wysyłki (postoj-mail). Sprawdź internet i spróbuj ponownie.");
  }
  const { email } = data as { email: string };
  useSentMails.setState((s) => ({ sent: { ...s.sent, [doc.entry.id]: { email, at: new Date().toISOString() } } }));
  return email;
}
