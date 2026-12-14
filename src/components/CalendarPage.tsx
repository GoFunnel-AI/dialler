import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, Flame, UserPlus } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { CURRENT_USER, SETTERS } from "../data/seed";
import { civilInET, formatDayYear, formatTime, partsET } from "../lib/format";
import { Avatar, OppChip, PageHeader } from "./ui";

type Tab = "mine" | "team" | "unbooked" | "calendly";

const TABS: { id: Tab; label: string }[] = [
  { id: "mine", label: "My Calendar" },
  { id: "team", label: "Team · Management" },
  { id: "unbooked", label: "Unbooked (direct)" },
  { id: "calendly", label: "Calendly" },
];

function sameETDay(a: Date, b: Date): boolean {
  const pa = civilInET(a);
  const pb = civilInET(b);
  return pa.y === pb.y && pa.m === pb.m && pa.d === pb.d;
}

export function CalendarPage() {
  const { state, updateOpportunity, flash } = useCrm();
  const [tab, setTab] = useState<Tab>("mine");

  const now = new Date();
  const todayParts = partsET(now);

  const bookings = useMemo(() => {
    return state.opportunities.filter((opp) => opp.status === "Demo Booked" || opp.status === "Demo Completed");
  }, [state.opportunities]);

  function rows(filter: (lead: { owner: string }, opp: (typeof state.opportunities)[number]) => boolean) {
    return bookings
      .filter((opp) => {
        const lead = state.leads.find((l) => l.id === opp.leadId);
        if (!lead) return false;
        return filter(lead, opp);
      })
      .sort((a, b) => +new Date(a.demoAt) - +new Date(b.demoAt));
  }

  let listing: (typeof state.opportunities);
  if (tab === "mine") listing = rows((lead) => lead.owner === CURRENT_USER);
  else if (tab === "team") listing = rows(() => true);
  else if (tab === "unbooked") listing = rows((_lead, opp) => opp.bookedVia === "direct" && opp.confirmed === false);
  else listing = [];

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Calendar" meta="US Eastern" />
      <div className="flex shrink-0 gap-2 border-b border-white/10 px-6 pb-3">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-full px-3 py-1.5 text-[12px] font-medium transition ${
              tab === item.id ? "bg-white/[0.12] text-white" : "text-slate-400 hover:text-white"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "calendly" ? (
        <div className="mx-auto w-full max-w-2xl p-6">
          <div className="glass-pane flex flex-col items-center gap-3 rounded-3xl p-10 text-center">
            <UserPlus size={28} className="text-sky-300" />
            <h2 className="text-[18px] font-semibold">Calendly bookings would land here</h2>
            <p className="text-[13px] text-slate-400">
              The embed shows every setter's Calendly, routing rules, and the routed-to history. This build ships a
              placeholder — it needs the Calendly API key and a server route to proxy events.
            </p>
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">
              Mock
            </span>
          </div>
        </div>
      ) : (
        <div className="thin-scroll min-h-0 flex-1 overflow-auto p-6">
          {listing.length === 0 ? (
            <p className="text-slate-400">Nothing here yet.</p>
          ) : (
            <ul className="grid gap-2">
              {listing.map((opp) => {
                const lead = state.leads.find((l) => l.id === opp.leadId)!;
                const demo = new Date(opp.demoAt);
                const isTodayUnbooked =
                  opp.confirmed === false && sameETDay(demo, now) && demo.getTime() >= now.getTime();
                return (
                  <li
                    key={opp.id}
                    className={`glass-pane flex flex-wrap items-center gap-3 rounded-2xl p-3 ${
                      isTodayUnbooked
                        ? "ring-2 ring-[#ff9f0a]"
                        : ""
                    }`}
                    style={
                      isTodayUnbooked
                        ? {
                            background:
                              "radial-gradient(1200px 160px at 0% 50%, rgba(255, 90, 40, 0.28) 0%, transparent 65%), radial-gradient(1200px 160px at 100% 50%, rgba(255, 180, 20, 0.22) 0%, transparent 65%), rgba(28,28,30,0.55)",
                            boxShadow:
                              "inset 0 1px 0 rgba(255,255,255,0.08), 0 20px 50px -12px rgba(255,100,20,0.45)",
                          }
                        : undefined
                    }
                  >
                    {isTodayUnbooked && (
                      <span className="flex items-center gap-1 rounded-full bg-[#ff6b00]/85 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
                        <Flame size={11} /> On fire · today
                      </span>
                    )}
                    <Avatar name={lead.name} size={32} rounded="lg" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/leads/${lead.id}?list=leads`}
                          className="font-semibold text-white hover:underline"
                        >
                          {lead.name}
                        </Link>
                        <OppChip status={opp.status} />
                        {opp.bookedVia === "direct" && (
                          <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] text-slate-300">
                            direct booking
                          </span>
                        )}
                        {opp.confirmed === false && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            unconfirmed
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-slate-400">
                        {formatDayYear(opp.demoAt)} · {formatTime(opp.demoAt)}
                        {tab === "team" && ` · owner ${lead.owner}`}
                      </p>
                    </div>
                    <CalendarClock size={16} className="text-slate-500" />
                    {opp.confirmed === false && (
                      <button
                        type="button"
                        onClick={() => {
                          updateOpportunity(opp.id, { confirmed: true });
                          flash(`Confirmed ${lead.name}`);
                        }}
                        className="pill-button rounded-full px-3 py-1 text-[12px] text-white"
                      >
                        Confirm
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {tab === "team" && (
            <div className="mt-6 glass-pane rounded-2xl p-4">
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">Workload · today</h2>
              <ul className="mt-2 grid gap-1">
                {SETTERS.map((setter) => {
                  const mine = bookings.filter((opp) => {
                    const lead = state.leads.find((l) => l.id === opp.leadId);
                    if (!lead) return false;
                    if (lead.setter !== setter && lead.owner !== setter) return false;
                    const demo = new Date(opp.demoAt);
                    return demo.getFullYear() === todayParts.y;
                  });
                  return (
                    <li key={setter} className="flex items-center gap-2 text-[13px]">
                      <Avatar name={setter} size={22} />
                      <span className="flex-1">{setter}</span>
                      <span className="text-slate-400">{mine.length} demos</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
