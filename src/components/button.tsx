import { LoaderCircle } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

interface Props extends ComponentProps<"button"> {
  icon?: ReactNode;
  /**
   * Shows a spinner in place of the icon. The button keeps keyboard focus instead of being
   * disabled, so whatever it triggers has to ignore repeat presses.
   */
  busy?: boolean;
}

export function Button({ icon, busy = false, className = "", children, ...props }: Props) {
  return (
    <button
      type="button"
      {...props}
      aria-disabled={busy}
      className={`inline-flex h-13 items-center justify-center gap-2.5 rounded-xl bg-ink px-6 text-base font-semibold whitespace-nowrap text-canvas transition-opacity hover:opacity-85 aria-disabled:cursor-default aria-disabled:opacity-60 ${className}`}
    >
      {busy ? <LoaderCircle aria-hidden className="size-5 animate-spin" /> : icon}
      {children}
    </button>
  );
}
