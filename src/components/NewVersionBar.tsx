import { RefreshCw } from "lucide-react";
import { useNewVersionReady } from "../lib/appVersion";

/** A bar at the bottom of the screen once a newer CRM is deployed. */
export function NewVersionBar() {
  const ready = useNewVersionReady();
  if (!ready) return null;
  return (
    <div
      role="status"
      className="glass-pane fixed bottom-4 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-3 rounded-full px-4 py-2 text-[12.5px] text-white shadow-lg"
    >
      <span>A new version of the CRM is out. Reload when you're off a call.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex items-center gap-1.5 rounded-full bg-sky-500 px-3 py-1 font-medium text-white hover:bg-sky-400"
      >
        <RefreshCw size={12} /> Reload
      </button>
    </div>
  );
}
