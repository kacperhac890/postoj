import { useEffect, useState } from "react";
import { FilePdf, ShareNetwork } from "@phosphor-icons/react";
import { describeError } from "../data/cloud";
import { canSharePdf, loadPdfFonts, shareSettlement } from "../data/settlementFile";
import type { SettlementDoc } from "../domain/settlementPdf";
import { Button } from "./kit";
import { Spinner } from "./motion";
import { toast } from "./Toast";

/** Rozliczenie jako PDF: na telefonie udostępnia, na komputerze zapisuje. */
export function SettlementButton({ doc, disabled, title }: { doc: SettlementDoc; disabled?: boolean; title?: string }) {
  const [busy, setBusy] = useState(false);
  const [share] = useState(canSharePdf);
  useEffect(() => {
    loadPdfFonts().catch(() => undefined);
  }, []);

  async function run() {
    setBusy(true);
    try {
      await shareSettlement(doc);
      if (!share) toast.ok("Rozliczenie zapisane jako PDF.");
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button onClick={() => void run()} disabled={disabled || busy} title={title}>
      {busy ? <Spinner /> : share ? <ShareNetwork size={17} /> : <FilePdf size={17} />}
      {share ? "Udostępnij" : "Pobierz PDF"}
    </Button>
  );
}
