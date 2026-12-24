/** The Cadre logo: a C in two pieces, one handing over to the other. */
export function Mark({ size }: { size: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 100 100" fill="none" strokeWidth="17" aria-hidden>
      <path d="M75.27 27.25A34 34 0 0 0 30.02 22.49" stroke="var(--claude)" />
      <path d="M22.85 29.54A34 34 0 1 0 75.27 72.75" stroke="var(--text)" />
    </svg>
  );
}
