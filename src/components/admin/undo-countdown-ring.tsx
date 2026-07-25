/**
 * Draining countdown ring used as the icon on undo-able success toasts
 * (Record payment, Refund). Two stacked SVG circles: a faint track plus an
 * animated foreground ring whose stroke-dashoffset runs 0 → full
 * circumference over 10s, so the ring visually empties as the undo window
 * expires — the admin can see how much time is left instead of racing the
 * toast blind.
 *
 * Animation lives in globals.css (`@keyframes toast-undo-countdown`).
 */
export function UndoCountdownRing() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-4"
      style={{ transform: "rotate(-90deg)" }}
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        opacity="0.3"
      />
      <circle
        cx="12"
        cy="12"
        r="10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="62.83"
        style={{ animation: "toast-undo-countdown 10s linear forwards" }}
      />
    </svg>
  );
}
