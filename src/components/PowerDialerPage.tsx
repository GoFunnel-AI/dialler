/**
 * Power Dialer route — thin router after Raff moved dialing onto the lead
 * page itself (Dec 2026).
 *
 * - When a session is active, this route redirects straight to that
 *   session's current lead; the DialerBar at the top of the lead page
 *   drives the rest.
 * - When no session is active, it offers a quick picker of the dialable
 *   lists. Picking one starts a session and jumps to the first lead.
 */

import { useEffect, useMemo } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowRight, Phone } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { useActiveSession } from "../hooks/useActiveSession";
import { startSession } from "../lib/powerDialerStore";
import { leadsInView, SMART_VIEWS, type SmartView } from "../lib/views";
import { PageHeader } from "./ui";

export function PowerDialerPage() {
  const session = useActiveSession();
  if (session && session.leadIds[session.index]) {
    const target = session.leadIds[session.index];
    return (
      <Navigate
        to={`/leads/${target}?list=${session.listKey}&session=${session.id}`}
        replace
      />
    );
  }
  return <PickerView />;
}

function PickerView() {
  const { state } = useCrm();

  const lists = useMemo(() => {
    const byGroup: Record<string, { label: string; items: { view: SmartView; count: number }[] }> = {
      setter: { label: "Setter Views", items: [] },
      speed: { label: "Speed To Lead", items: [] },
      nurture: { label: "Nurture / Callback / WhatsApp", items: [] },
      working: { label: "Working Lists", items: [] },
    };
    SMART_VIEWS.forEach((v) => {
      const g = byGroup[v.group];
      if (!g) return;
      g.items.push({ view: v, count: leadsInView(v, state).length });
    });
    return Object.values(byGroup);
  }, [state]);

  useEffect(() => {
    document.title = "Power Dialer · License & Scale";
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Power Dialer" meta="Pick a list to start dialling" />
      <div className="min-h-0 flex-1 overflow-auto p-6">
        <div className="mx-auto grid max-w-3xl grid-cols-1 gap-4 md:grid-cols-2">
          {lists.map((group) => (
            <section key={group.label} className="glass-pane rounded-2xl p-4">
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {group.label}
              </h3>
              <ul className="flex flex-col gap-1">
                {group.items.filter((i) => i.count > 0).map((item) => (
                  <li key={item.view.id}>
                    <StartDialingRow
                      listKey={`view:${item.view.id}`}
                      title={item.view.name}
                      leadIds={leadsInView(item.view, state).map((l) => l.id)}
                    />
                  </li>
                ))}
                {group.items.every((i) => i.count === 0) && (
                  <li className="text-[12px] text-slate-500">All lists empty.</li>
                )}
              </ul>
            </section>
          ))}
        </div>
        <p className="mx-auto mt-6 max-w-3xl text-center text-[12px] text-slate-500">
          You can also hit <span className="text-slate-300">Start Dialling</span> on any smart list page.
        </p>
      </div>
    </div>
  );
}

function StartDialingRow({
  listKey,
  title,
  leadIds,
}: {
  listKey: string;
  title: string;
  leadIds: string[];
}) {
  const viewKey = listKey.startsWith("view:") ? listKey.slice(5) : listKey;

  function start() {
    if (leadIds.length === 0) return;
    const id = startSession({ listTitle: title, listKey, leadIds, startIndex: 0 });
    if (id) {
      window.location.href = `/leads/${leadIds[0]}?list=${listKey}&session=${id}`;
    }
  }

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.05]">
      <Link to={`/views/${encodeURIComponent(viewKey)}`} className="min-w-0 flex-1 truncate text-[13px] text-slate-200 hover:text-white">
        {title}
      </Link>
      <span className="shrink-0 text-[11px] tabular-nums text-slate-500">{leadIds.length}</span>
      <button
        type="button"
        onClick={start}
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11.5px] font-medium text-emerald-100 hover:bg-emerald-500/25"
      >
        <Phone size={12} /> Start <ArrowRight size={12} />
      </button>
    </div>
  );
}
