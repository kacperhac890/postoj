import { useState } from "react";
import type { Protocol, ProtocolKind } from "../domain/protocol";
import { describeError } from "../data/cloud";
import { correctProtocol } from "../data/protocols";
import { useFleet } from "../store/useFleet";
import { Button, Field, Segmented, Select } from "./kit";
import { Spinner } from "./motion";
import { EquipmentList, MileageInput, NoteInput } from "./ProtocolFields";
import { Sheet } from "./Sheet";
import { toast } from "./Toast";

/** Poprawka zapisanego protokołu przez szefa floty. Zdjęcia zostają te same. */
export function EditProtocol({ p, onClose, onSaved }: { p: Protocol; onClose: () => void; onSaved: (p: Protocol) => void }) {
  const vehicles = useFleet((s) => s.vehicles);
  const [kind, setKind] = useState<ProtocolKind>(p.kind);
  const [vehicleId, setVehicleId] = useState(p.vehicleId ?? "");
  const [mileage, setMileage] = useState(String(p.mileage));
  const [equipment, setEquipment] = useState(p.equipment);
  const [note, setNote] = useState(p.note);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const others = vehicles.filter((v) => v.id !== p.vehicleId).sort((a, b) => a.plate.localeCompare(b.plate));
  const changed =
    kind !== p.kind ||
    vehicleId !== (p.vehicleId ?? "") ||
    Number(mileage) !== p.mileage ||
    mileage === "" ||
    note.trim() !== p.note ||
    equipment.length !== p.equipment.length ||
    equipment.some((k) => !p.equipment.includes(k));

  async function save() {
    if (busy) return;
    if (!changed) return onClose();
    if (mileage === "") return setProblem("Wpisz przebieg z licznika.");
    if (Number(mileage) > 3_000_000) return setProblem("Przebieg jest za duży. Sprawdź, czy nie ma w nim dodatkowej cyfry.");
    setProblem(null);
    setBusy(true);
    try {
      onSaved(await correctProtocol(p, { kind, vehicleId: vehicleId || null, mileage: Number(mileage), equipment, note }));
      toast.ok("Protokół poprawiony.");
      onClose();
    } catch (err) {
      setProblem(describeError(err));
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Popraw protokół"
      onSubmit={() => void save()}
      footer={
        <>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? <Spinner /> : null}
            Zapisz zmiany
          </Button>
          <Button variant="quiet" onClick={onClose} disabled={busy}>
            Anuluj
          </Button>
        </>
      }
    >
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-5">
        <Segmented<ProtocolKind>
          label="Rodzaj protokołu"
          value={kind}
          onChange={setKind}
          options={[
            { value: "odbior", label: "Odbiór" },
            { value: "zdanie", label: "Zdanie" },
          ]}
        />
        <Field label="Numer rejestracyjny" hint={vehicleId !== (p.vehicleId ?? "") ? "Zdjęcia przejdą do folderu z tą rejestracją." : undefined}>
          <Select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
            {/* Rejestracja z protokołu, nawet gdy auta nie ma już we flocie. */}
            <option value={p.vehicleId ?? ""}>{p.plate}</option>
            {others.map((v) => (
              <option key={v.id} value={v.id}>
                {v.plate}
                {v.model ? `, ${v.model}` : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Stan licznika">
          <MileageInput value={mileage} onChange={setMileage} />
        </Field>
        <div role="group" aria-label="Wyposażenie w aucie">
          <p className="mb-1.5 text-[0.8125rem] font-medium text-ink-2">Wyposażenie w aucie</p>
          <div className="overflow-hidden rounded-control border border-line">
            <EquipmentList value={equipment} onChange={setEquipment} />
          </div>
        </div>
        <Field label="Uwagi">
          <NoteInput value={note} onChange={setNote} />
        </Field>
        {problem ? (
          <p role="alert" className="rounded-control bg-red-soft px-3 py-2.5 text-[0.875rem] text-red">
            {problem}
          </p>
        ) : null}
        <p className="text-[0.8125rem] leading-relaxed text-ink-3">
          Przy protokole zostanie data poprawki i to, co było wpisane na początku. Kierowca też to zobaczy.
        </p>
      </fieldset>
    </Sheet>
  );
}
