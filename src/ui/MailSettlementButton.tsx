import { useState } from "react";
import { Check, EnvelopeSimple } from "@phosphor-icons/react";
import { describeError } from "../data/cloud";
import { mailSettlement, useSentMails } from "../data/settlementMail";
import type { SettlementDoc } from "../domain/settlementPdf";
import type { Driver } from "../domain/types";
import { Button } from "./kit";
import { Spinner } from "./motion";
import { toast } from "./Toast";

const stamp = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Jedno kliknięcie wysyła PDF na adres z karty kierowcy. Ponowna wysyłka wymaga potwierdzenia. */
export function MailSettlementButton({
  driver,
  doc,
  size,
  disabled,
  title,
}: {
  driver: Pick<Driver, "name" | "email">;
  /** Dopiero przy kliknięciu: lista ma wiele wierszy. */
  doc: () => SettlementDoc;
  size?: "sm" | "md";
  disabled?: boolean;
  title?: string;
}) {
  const [busy, setBusy] = useState(false);
  const id = doc().entry.id;
  const sent = useSentMails((s) => s.sent[id]);

  async function run() {
    if (!driver.email) return toast.error(`${driver.name}: wpisz adres e-mail w karcie kierowcy.`);
    if (sent && !window.confirm(`To rozliczenie poszło już na ${sent.email} (${stamp.format(new Date(sent.at))}). Wysłać jeszcze raz?`))
      return;
    setBusy(true);
    try {
      toast.ok(`Rozliczenie wysłane na ${await mailSettlement(doc())}.`);
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      size={size}
      onClick={() => void run()}
      disabled={disabled || busy}
      aria-label={`${sent ? "Wysłane, wyślij ponownie" : "Wyślij PDF"}: ${driver.name}`}
      title={
        title ??
        (sent
          ? `Wysłane na ${sent.email}, ${stamp.format(new Date(sent.at))}`
          : driver.email
            ? `Na ${driver.email}`
            : "Brak adresu e-mail w karcie kierowcy")
      }
    >
      {busy ? <Spinner /> : sent ? <Check size={15} weight="bold" className="text-green-ink" /> : <EnvelopeSimple size={16} />}
      {busy ? "Wysyłam" : sent ? "Wysłane" : "Wyślij PDF"}
    </Button>
  );
}
