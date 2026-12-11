/**
 * Brand marks and flags. Interface icons come from Phosphor (one set, one
 * weight), imported directly in each component.
 */

/**
 * TukarPasok mark: two supply lanes, one shifted, the green one taking over.
 * "Tukar" (swap) drawn as an offset, not as arrows.
 */
export function LogoMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" focusable="false" className={className}>
      <rect width="28" height="28" rx="8" fill="var(--invert)" />
      <rect x="9" y="7" width="13" height="6" rx="3" fill="var(--accent)" />
      <rect x="6" y="15" width="13" height="6" rx="3" fill="var(--on-invert)" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`text-[16px] font-semibold tracking-[-0.03em] ${className}`}>
      tukar<span className="text-muted">pasok</span>
    </span>
  );
}

/** Indonesian flag. Decorative: the button carries the label. */
export function FlagId({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={(size * 2) / 3} viewBox="0 0 3 2" aria-hidden="true" focusable="false" className="rounded-[2px]">
      <rect width="3" height="1" fill="#CE1126" />
      <rect y="1" width="3" height="1" fill="#FFFFFF" />
      <rect width="3" height="2" fill="none" stroke="#00000026" strokeWidth="0.08" />
    </svg>
  );
}

/** United Kingdom flag, simplified. Decorative: the button carries the label. */
export function FlagGb({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={(size * 2) / 3} viewBox="0 0 60 40" aria-hidden="true" focusable="false" className="rounded-[2px]">
      <clipPath id="gb-clip">
        <rect width="60" height="40" />
      </clipPath>
      <g clipPath="url(#gb-clip)">
        <rect width="60" height="40" fill="#012169" />
        <path d="M0 0 60 40M60 0 0 40" stroke="#FFFFFF" strokeWidth="8" />
        <path d="M0 0 60 40M60 0 0 40" stroke="#C8102E" strokeWidth="3" />
        <path d="M30 0v40M0 20h60" stroke="#FFFFFF" strokeWidth="12" />
        <path d="M30 0v40M0 20h60" stroke="#C8102E" strokeWidth="7" />
      </g>
    </svg>
  );
}
