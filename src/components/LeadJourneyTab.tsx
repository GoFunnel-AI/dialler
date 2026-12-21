import { Hourglass } from "lucide-react";
import type { Lead } from "../types";

/**
 * Lead Journey tab. The CRM doesn't pull where a lead came from (ad clicks,
 * tracking pages, payments) from anywhere yet, so the tab says so instead of
 * showing a made-up journey.
 */
export function LeadJourneyTab({ lead }: { lead: Lead }) {
  return (
    <div className="space-y-3 pb-6 pt-1">
      <div className="mx-auto my-6 max-w-xl rounded-2xl border border-white/10 bg-[#1c1c1e] px-5 py-6 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-slate-400">
          <Hourglass size={18} />
        </div>
        <h3 className="text-[13.5px] font-semibold text-white">No Journey On File</h3>
        <p className="mt-1 text-[12.5px] text-slate-400">
          The CRM doesn't pull where <span className="text-slate-200">{lead.name}</span> came from (ad clicks, tracking pages,
          payments) yet, so there is nothing to show here.
        </p>
        <p className="mt-3 text-[11px] text-slate-500">The lead's source is at the top of the lead page.</p>
      </div>
    </div>
  );
}
