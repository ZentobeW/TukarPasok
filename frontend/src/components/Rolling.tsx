/**
 * Odometer-style number: each digit is a 0–9 strip that rolls to its value when
 * the text changes. Screen readers get the plain text; motion stops under
 * prefers-reduced-motion (global rule).
 */
export function Rolling({ text, className = "" }: { text: string; className?: string }) {
  const chars = Array.from(text);
  return (
    <span className={`odo relative ${className}`}>
      {/* Selectable, copyable and read by screen readers; the strips are visual only. */}
      <span className="absolute inset-0 overflow-hidden whitespace-nowrap text-transparent selection:bg-accent-bg">{text}</span>
      <span aria-hidden="true" className="odo-row">
        {chars.map((ch, i) => {
          // Key from the right so units stay put when the number grows a digit.
          const key = chars.length - i;
          if (!/\d/.test(ch)) return <span key={key}>{ch}</span>;
          return (
            <span key={key} className="odo-digit">
              <span className="odo-strip" style={{ transform: `translateY(-${Number(ch) * 10}%)` }}>
                {"0123456789".split("").map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
