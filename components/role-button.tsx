"use client";

import type { CSSProperties, ReactNode } from "react";
import { useFormStatus } from "react-dom";

/**
 * The submit button of a role switch (Home's role badges, "All assigned
 * roles" in the banner, "Work as" in the introductions). Heidi, 3 December
 * 2026, thought she was stuck in the Learner role: the way back worked, but
 * on live it takes a few seconds and the button gave no sign it had been
 * pressed. It now says so and cannot be pressed twice.
 */
export function RoleButton({
  children,
  pendingLabel,
  className,
  style,
  disabled,
  ariaLabel,
  ariaPressed,
}: {
  children: ReactNode;
  pendingLabel: string;
  className?: string;
  style?: CSSProperties;
  disabled?: boolean;
  ariaLabel?: string;
  ariaPressed?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      aria-label={pending ? pendingLabel : ariaLabel}
      aria-pressed={ariaPressed}
      className={`${className ?? ""} ${pending ? "cursor-wait opacity-70" : ""}`}
      style={style}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}
