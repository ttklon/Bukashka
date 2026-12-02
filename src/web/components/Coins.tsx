import { money } from '../lib/format.ts';

/** Фирменный тактический ромб BUBS DROP (CS2). Один компактный SVG без лишнего шума. */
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
      <path d="M8 1.2 14.2 8 8 14.8 1.8 8 8 1.2Z" fill="currentColor" />
      <path d="M8 4.2 11.4 8 8 11.8 4.6 8 8 4.2Z" fill="rgba(10,12,16,.42)" />
    </svg>
  );
}

export function Coins({
  value,
  suffix = true,
  size: _size = 13,
  className,
}: {
  value: number;
  suffix?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <span className={`coins${className ? ` ${className}` : ''}`} title={`${money(value)} ₽`}>
      <span className="coinsValue">
        {money(value)}
        {suffix !== false ? ' ₽' : ''}
      </span>
    </span>
  );
}
