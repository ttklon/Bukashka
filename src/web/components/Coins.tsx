import { money } from '../lib/format.ts';

/** Капля — внутренняя валюта. Один SVG на весь сайт, размер задаётся контекстом. */
export function DropGlyph({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M8 1.4c2.7 3.3 5.1 6 5.1 8.7A5.1 5.1 0 0 1 8 15.2a5.1 5.1 0 0 1-5.1-5.1C2.9 7.4 5.3 4.7 8 1.4Z"
        fill="currentColor"
      />
      <path d="M5.7 10.3c0 1.2 1 2.1 2.2 2.1" stroke="rgba(0,0,0,.35)" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

export function Coins({
  value,
  suffix = false,
  size = 13,
  className,
}: {
  value: number;
  suffix?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <span className={`coins${className ? ` ${className}` : ''}`} title={`${money(value)} капель`}>
      <DropGlyph size={size} />
      <span className="coinsValue">{money(value)}</span>
      {suffix && <small>кап.</small>}
    </span>
  );
}
