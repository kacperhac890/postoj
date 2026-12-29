import type { Line, Statement } from "../domain/statement";
import { Row } from "./kit";

const line = (l: Line) => <Row key={l.label} label={l.label} hint={l.hint} value={l.value} />;

export const FactRows = ({ of }: { of: Statement }) => <>{of.facts.map(line)}</>;

/** Pozycje i suma rozliczenia: te same co w PDF. */
export function TotalRows({ of }: { of: Statement }) {
  if (!of.total) return null;
  return (
    <>
      {of.lines.map(line)}
      <div className="my-1.5 border-t border-line-strong" />
      <Row label={of.total.label} value={of.total.value} strong tone="green" />
    </>
  );
}
