import { useEffect, useMemo, useState } from "react";
import { missingProtocols } from "../domain/expected";
import type { MissingProtocol } from "../domain/expected";
import type { ProtocolKind } from "../domain/protocol";
import type { Duty } from "../domain/types";
import { useFleet } from "../store/useFleet";
import { supabase } from "./cloud";
import { isCloudMode } from "./issues";
import { loadProtocols, useProtocols } from "./protocols";
import { useSession } from "./session";

type Row = { kind: ProtocolKind; vehicle_id: string; driver_id: string; date: string; duty: Duty; due: string };

/** Brakujące protokoły z grafiku. Szef floty: wszystkie, kierowca: własne. */
export function useMissingProtocols(): MissingProtocol[] {
  const driver = useSession((s) => s.role) === "driver";
  const { list, ready } = useProtocols();
  const schedule = useFleet((s) => s.schedule);
  const vehicles = useFleet((s) => s.vehicles);
  const params = useFleet((s) => s.params);
  const [own, setOwn] = useState<MissingProtocol[]>([]);

  useEffect(() => {
    void loadProtocols();
  }, []);

  /* Kierowca widzi tylko swoje protokoły, a zdanie mógł wpisać za niego szef: braki liczy baza. */
  useEffect(() => {
    if (!driver || !ready || !supabase || !isCloudMode()) return;
    let alive = true;
    void supabase.rpc("postoj_my_missing_protocols").then(({ data }) => {
      if (!alive) return;
      setOwn(
        ((data ?? []) as Row[]).map((r) => ({
          key: `${r.kind}|${r.date}|${r.vehicle_id}|${r.duty}`,
          kind: r.kind,
          vehicleId: r.vehicle_id,
          driverId: r.driver_id,
          date: r.date,
          duty: r.duty,
          due: new Date(r.due),
        })),
      );
    });
    return () => {
      alive = false;
    };
  }, [driver, ready, list]);

  const fleet = useMemo(
    () => (driver || !ready ? [] : missingProtocols(schedule, list, vehicles, params)),
    [driver, ready, schedule, list, vehicles, params],
  );
  return driver ? own : fleet;
}
