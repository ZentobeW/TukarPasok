interface IconProps {
  className?: string;
}

/* Six purpose-built 1.75px square-cap operational icons (R-04, R-39). */

export function LockIcon({ className = "h-4 w-4 shrink-0" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="7.5" width="10" height="6.5" />
      <path d="M5.25 7.5V5a2.75 2.75 0 0 1 5.5 0v2.5" />
    </svg>
  );
}

export function CheckIcon({ className = "h-4 w-4 shrink-0" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
    >
      <path d="M3 8.5 6.5 12 13 4.5" />
    </svg>
  );
}

export function AlertIcon({ className = "h-4 w-4 shrink-0" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
    >
      <path d="M8 2.25 14 13.5H2L8 2.25Z" />
      <path d="M8 6.5v3" />
      <path d="M8 11.5h.01" />
    </svg>
  );
}

export function ResetIcon({ className = "h-4 w-4 shrink-0" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
    >
      <path d="M3 3.5v3.5h3.5" />
      <path d="M3.6 7A5 5 0 1 1 4.4 11.5" />
    </svg>
  );
}

export function DocIcon({ className = "h-4 w-4 shrink-0" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
    >
      <path d="M3.5 2h6l3 3v9h-9V2Z" />
      <path d="M9.5 2v3h3" />
      <path d="M5.75 8.25h4.5M5.75 11h3.25" />
    </svg>
  );
}

export function SunIcon({ className = "h-4 w-4 shrink-0" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      aria-hidden="true"
      className={className}
    >
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
    </svg>
  );
}

export function MoonIcon({ className = "h-4 w-4 shrink-0" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
    >
      <path d="M12.75 10.2A5.25 5.25 0 0 1 5.8 3.25a5.25 5.25 0 1 0 6.95 6.95Z" />
    </svg>
  );
}

export function UploadIcon({ className = "h-4 w-4 shrink-0" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
    >
      <path d="M8 10.5V2.75" />
      <path d="M4.75 6 8 2.75 11.25 6" />
      <path d="M2.5 11.25v2.25h11v-2.25" />
    </svg>
  );
}
