import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Phone, X } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { formatRowWhen } from "../lib/format";
import { Avatar } from "./ui";

/**
 * Top-right Apple-style notification stack. A new lead becomes a claim card;
 * clicking it claims the lead to the signed-in user and dials straight away.
 */
export function Notifications() {
  const { state, claimLead, logDial, dismissNotification, pushNotification, touchDial } = useCrm();
  const navigate = useNavigate();
  const generatedRef = useRef(false);

  // On first mount (per session) sprinkle a couple of simulated new-lead notifications
  // so the claim flow is visible without waiting for real leads to arrive.
  useEffect(() => {
    if (generatedRef.current) return;
    generatedRef.current = true;
    if (state.notifications.length >= 2) return;
    const fresh = [...state.leads]
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
      .slice(0, 2);
    const already = new Set(state.notifications.map((n) => n.leadId));
    for (const lead of fresh) {
      if (already.has(lead.id)) continue;
      pushNotification({
        kind: "new-lead",
        leadId: lead.id,
        title: `New lead: ${lead.name}`,
        body: `${lead.source} · ${lead.serviceInterested}`,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = state.notifications.slice(0, 4);
  if (!visible.length) return null;

  return (
    <div className="pointer-events-none fixed right-4 top-[72px] z-40 flex w-[300px] flex-col gap-2">
      {visible.map((notification) => (
        <article
          key={notification.id}
          className="glass-pane pointer-events-auto rounded-2xl p-3 text-[13px] text-white"
        >
          <div className="flex items-start gap-3">
            {notification.leadId && (
              <Avatar
                name={state.leads.find((l) => l.id === notification.leadId)?.name ?? "LS"}
                size={32}
                rounded="lg"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate font-semibold">{notification.title}</p>
                <button
                  type="button"
                  onClick={() => dismissNotification(notification.id)}
                  className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                  aria-label="Dismiss"
                >
                  <X size={14} />
                </button>
              </div>
              {notification.body && <p className="truncate text-[12px] text-slate-400">{notification.body}</p>}
              <p className="mt-0.5 text-[11px] text-slate-500">{formatRowWhen(notification.at)}</p>
              {notification.leadId && notification.kind === "new-lead" && (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    className="pill-button flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] text-white"
                    onClick={() => {
                      const leadId = notification.leadId!;
                      const lead = claimLead(leadId);
                      if (!lead) return;
                      const result = logDial({ leadId, outcome: "attempted", durationSec: 0, mode: "triage" });
                      touchDial();
                      if (!result.ok) {
                        navigate(`/leads/${leadId}?list=leads`);
                        return;
                      }
                      navigate(`/leads/${leadId}?list=leads`);
                    }}
                  >
                    <Phone size={12} /> Claim & dial
                  </button>
                  <button
                    type="button"
                    className="rounded-full px-3 py-1 text-[12px] text-slate-400 hover:text-white"
                    onClick={() => dismissNotification(notification.id)}
                  >
                    Later
                  </button>
                </div>
              )}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
