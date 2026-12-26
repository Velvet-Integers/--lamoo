/** The ??? logotype: three heavy hooks on square feet, the last foot in signal vermilion. */
export function Wordmark({ className = "h-6" }: { className?: string }) {
  const hook =
    "M3 9.5 C3 4.6 6.4 2.5 10 2.5 C13.8 2.5 17 4.8 17 8.6 C17 11.6 15.2 13 13.2 14.2 C11.4 15.3 10.6 16.2 10.6 18.6";
  return (
    <svg viewBox="0 0 62 30" className={className} role="img" aria-label="???" fill="none">
      {[0, 21, 42].map((x, i) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <path d={hook} stroke="currentColor" strokeWidth="5.2" strokeLinecap="butt" />
          <rect
            x="7.9"
            y="22"
            width="5.4"
            height="5.4"
            className={i === 2 ? "fill-signal" : "fill-current"}
          />
        </g>
      ))}
    </svg>
  );
}

export function Arrow({
  dir = "right",
  className = "size-3.5",
}: {
  dir?: "right" | "left" | "down" | "up";
  className?: string;
}) {
  const rot = { right: 0, down: 90, left: 180, up: 270 }[dir];
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      aria-hidden="true"
      style={{ transform: `rotate(${rot}deg)` }}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M1 8h13M9 3l5 5-5 5" strokeLinecap="square" />
    </svg>
  );
}

export function Crosshair({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={`size-5 ${className}`}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
    >
      <circle cx="10" cy="10" r="5" />
      <path d="M10 0v20M0 10h20" />
    </svg>
  );
}

export function Label({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <span className={`label-mono ${className}`}>{children}</span>;
}

export function Mark() {
  return <span aria-hidden="true" className="inline-block size-2 bg-signal" />;
}
