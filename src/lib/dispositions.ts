// Placeholder disposition options for the Today's Sets list.
// Swap this constant for the real disposition set once the team settles on it;
// LeadList + any future disposition-aware code reads from here.
export const DISPOSITIONS = [
  "Not Dispositioned",
  "Showed",
  "No Show",
  "Rescheduled",
  "Cancelled",
  "Closed",
] as const;

export type Disposition = (typeof DISPOSITIONS)[number];

export const DEFAULT_DISPOSITION: Disposition = "Not Dispositioned";
