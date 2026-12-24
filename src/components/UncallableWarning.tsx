import { AlertTriangle } from "lucide-react";
import { uncallableText, type Uncallable } from "../lib/callable";
import { PILL_BASE, pillToneClass } from "./ui";

/**
 * "Can't be dialed: <reason>" on a phone the dialer won't call
 * (src/lib/callable.ts). The pill sits next to the number on the lead page;
 * the marker is the small version for list rows, reason on hover.
 */
export function UncallablePill({ reason }: { reason: Uncallable }) {
  return (
    <span
      className={`${PILL_BASE} ${pillToneClass("amber")} inline-flex items-center gap-1`}
      title={reason.message}
      data-testid="uncallable-pill"
    >
      <AlertTriangle size={11} className="shrink-0" aria-hidden />
      {uncallableText(reason)}
    </span>
  );
}

export function UncallableMarker({ reason }: { reason: Uncallable }) {
  const text = uncallableText(reason);
  return (
    <span
      className="inline-flex shrink-0 items-center text-amber-300"
      title={`${text}. ${reason.message}`}
      aria-label={text}
      role="img"
      data-testid="uncallable-marker"
    >
      <AlertTriangle size={13} strokeWidth={2.25} aria-hidden />
    </span>
  );
}
