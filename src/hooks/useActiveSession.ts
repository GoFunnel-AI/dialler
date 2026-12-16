import { useSyncExternalStore } from "react";
import { getSnapshot, subscribe, type ActiveSession } from "../lib/powerDialerStore";

export function useActiveSession(): ActiveSession | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
