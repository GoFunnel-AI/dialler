import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatMoney } from "../lib/format";
import { OPP_STATUSES, type OppStatus } from "../types";
import { useCrm } from "../state/CrmContext";
import { OppChip, PageHeader } from "./ui";

const TINT: Record<OppStatus, string> = {
  "Demo Booked": "bg-sky-500",
  "Demo Completed": "bg-amber-400",
  "No Show": "bg-rose-500",
  Cancelled: "bg-slate-400",
  Rescheduled: "bg-violet-500",
  Won: "bg-emerald-500",
  Lost: "bg-rose-700",
};


export function Pipeline() {
  const { state, updateOpportunity, flash } = useCrm();
  const navigate = useNavigate();
  const [over, setOver] = useState<OppStatus | null>(null);
  const dragged = useRef(false);

  return (
    <div className="flex h-full flex-col bg-black">
      <div className="bg-black">
        <PageHeader title="Opportunities" meta={String(state.opportunities.length)} />
        <p className="-mt-2 px-6 pb-3 text-[12px] text-slate-500">Drag a card to change its status. Values are example license amounts.</p>
      </div>
      <div className="thin-scroll min-h-0 flex-1 overflow-auto p-4">
        <div className="grid h-full min-h-[70vh] grid-cols-7 gap-3">
          {OPP_STATUSES.map((status) => {
            const cards = state.opportunities.filter((opp) => opp.status === status);
            const sum = cards.reduce((total, opp) => total + opp.value, 0);
            return (
              <section
                key={status}
                className={`flex min-w-0 flex-col rounded-xl bg-[#1c1c1e] p-2 ${over === status ? "ring-2 ring-[#0a84ff]" : ""}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  setOver(status);
                }}
                onDragLeave={() => setOver((current) => (current === status ? null : current))}
                onDrop={(event) => {
                  event.preventDefault();
                  const id = event.dataTransfer.getData("text/plain");
                  if (id) {
                    updateOpportunity(id, { status });
                    flash(`Moved to ${status}`);
                  }
                  setOver(null);
                }}
              >
                <header className="mb-2 px-1">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex min-w-0 items-center gap-1.5 font-medium text-slate-800">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${TINT[status]}`} />
                      <span className="truncate">{status}</span>
                    </div>
                    <span className="text-slate-400">{cards.length}</span>
                  </div>
                  <div className="text-[12px] text-slate-500">{formatMoney(sum)}</div>
                </header>
                <div className="flex flex-1 flex-col gap-2">
                  {cards.map((opp) => {
                    const lead = state.leads.find((item) => item.id === opp.leadId);
                    const contact = state.contacts.find((item) => item.id === opp.contactId);
                    if (!lead) return null;
                    return (
                      <article
                        key={opp.id}
                        draggable
                        onDragStart={(event) => {
                          dragged.current = true;
                          event.dataTransfer.setData("text/plain", opp.id);
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => {
                          window.setTimeout(() => {
                            dragged.current = false;
                          }, 40);
                        }}
                        onClick={() => {
                          if (dragged.current) return;
                          navigate(`/leads/${lead.id}?list=leads`);
                        }}
                        className="cursor-grab rounded-lg border border-white/10 bg-[#2c2c2e] p-2.5 active:cursor-grabbing"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-900">{lead.name}</div>
                            <div className="truncate text-[12px] text-slate-500">{contact?.name}</div>
                          </div>
                          <span className="text-[12px] text-slate-500">{opp.confidence}%</span>
                        </div>
                        <div className="mt-2">
                          <OppChip status={opp.status} />
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 text-[12px] text-slate-500">
                          <span>{formatMoney(opp.value)}</span>
                          <span className="truncate">{lead.setter}</span>
                        </div>
                      </article>
                    );
                  })}
                  {cards.length === 0 && <p className="px-1 py-6 text-center text-[12px] text-slate-400">None</p>}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
