/**
 * A one-line hint under a navigation item, shown on hover and on keyboard
 * focus (job sheet D70, Roland, 1 December 2026: "help text when you hover
 * over the selectable item, so that a user knows where he's going or what will
 * happen"). The item points at it with aria-describedby, so a screen reader
 * reads it too. Kept to the programme menu and the step map: hints on every
 * button would clutter the screens Heidi asked to keep clean.
 *
 * Phones and tablets have no hover; the step map also shows the current
 * step's hint in words (components/progress-map.tsx).
 */
export function HintText({ id, text, align = "left" }: { id: string; text: string; align?: "left" | "right" }) {
  return (
    <span
      id={id}
      role="tooltip"
      className={`pointer-events-none invisible absolute top-full z-40 mt-1.5 w-64 rounded-md px-3 py-2 text-left text-xs font-normal leading-snug text-white opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 group-hover:delay-300 group-focus-within:visible group-focus-within:opacity-100 ${
        align === "right" ? "right-0" : "left-0"
      }`}
      style={{ background: "var(--foreground)" }}
    >
      {text}
    </span>
  );
}

/** A stable, unique id for a hint from the thing it describes. */
export function hintId(...parts: (string | number)[]): string {
  return `hint-${parts.join("-").replace(/[^A-Za-z0-9-]/g, "")}`.slice(0, 80);
}
