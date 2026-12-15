/** TODO(ds-v1): símbolo provisional de la maqueta. Sustituir por el logo del export de Claude Design. */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" aria-hidden="true">
      <circle cx="15" cy="15" r="13" fill="none" strokeWidth="2" className="stroke-nav-active" />
      <path d="M15 5l4 10-4 10-4-10z" className="fill-alert" />
      <path d="M15 15l4 0-4 10z" className="fill-nav-active" />
    </svg>
  );
}
