/** Znak aplikacji: cztery pola postoju, dwa zajęte (limonka), dwa wolne. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" className="fill-[oklch(0.27_0.036_165)]" />
      <rect x="8" y="8" width="7" height="7" rx="1.8" className="fill-signal" />
      <rect x="17" y="17" width="7" height="7" rx="1.8" className="fill-signal" />
      <rect x="17.6" y="8.6" width="5.8" height="5.8" rx="1.4" fill="none" stroke="oklch(0.76 0.02 160 / 0.6)" strokeWidth="1.2" />
      <rect x="8.6" y="17.6" width="5.8" height="5.8" rx="1.4" fill="none" stroke="oklch(0.76 0.02 160 / 0.6)" strokeWidth="1.2" />
    </svg>
  );
}
