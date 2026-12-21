import type { Activity } from "../types";
import { isDialerText, textDelivery } from "./callLabels";

/**
 * Whether a message shows as opened (green): only on a record. A text sent
 * through the dialer counts once the carrier delivered it; an email once an
 * open was recorded. Texts have no read receipts and nothing is guessed.
 * Messages from the lead count as opened.
 */
export function isMessageOpened(activity: Activity): boolean {
  if (activity.kind !== "email" && activity.kind !== "sms") return false;
  if (activity.direction !== "outbound") return true;
  if (isDialerText(activity)) return textDelivery(activity) === "Delivered";
  return activity.signal === "email-open";
}
