import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Mail, MessageCircle } from "lucide-react";
import { findView, getList, latestByLead, primaryOpp, revivalSignal } from "../lib/views";
import { formatRowWhen } from "../lib/format";
import { LEAD_STATUSES, type Activity, type Lead } from "../types";
import { useCrm } from "../state/CrmContext";
import { CURRENT_USER } from "../data/seed";
import { OppChip, PageHeader, leadStatusClass } from "./ui";

type SortKey = "name" | "status" | "owner" | "source" | "last" | "opp" | "created" | "demo" | "channel";

function kindLabel(activity: Activity): string {
  if (activity.kind === "sms") return "SMS";
  if (activity.kind === "email") return "Email";
  if (activity.kind === "call") return "Call";
  if (activity.kind === "task") return "Task";
  if (activity.kind === "note") return "Note";
  if (activity.kind === "meeting") return "Meeting";
  return "Status";
}

export function LeadList({ listKey }: { listKey?: string }) {
  const { viewId } = useParams();
  const navigate = useNavigate();
  const { state } = useCrm();
  const me = state.session.signedInAs ?? CURRENT_USER;
  const view = viewId ? findView(viewId) : undefined;
  const key = listKey ?? (viewId ? `view:${viewId}` : "leads");
  const isInbox = key === "inbox";
  const isRevival = viewId === "revival-30-90";
  const isRga = viewId?.startsWith("rga-");
  const isNurture = viewId === "my-callback-nurture" || viewId === "shared-nurture";
  const [q, setQ] = useState("");
  const defaultSort: { key: SortKey; dir: "asc" | "desc" } = view
    ? { key: (view.sortBy as SortKey) ?? "last", dir: view.sortDir ?? "desc" }
    : { key: "last", dir: "desc" };
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>(defaultSort);
  // Reset the sort when the user clicks into a different view.
  useEffect(() => {
    setSort(defaultSort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewId, key]);
  const latest = useMemo(() => latestByLead(state.activities), [state.activities]);

  if (viewId && !view) {
    return <div className="p-8 text-slate-600">That smart view isn't in the example data.</div>;
  }

  const list = getList(key, state, undefined, me);
  const query = q.trim().toLowerCase();
  const filtered = list.leads.filter((lead) => {
    if (!query) return true;
    const opp = primaryOpp(lead.id, state.opportunities);
    return `${lead.name} ${lead.status} ${lead.owner} ${lead.source} ${opp?.status ?? ""}`.toLowerCase().includes(query);
  });

  const rows = [...filtered].sort((a, b) => compare(a, b, sort, latest, state.opportunities));

  function toggle(next: SortKey) {
    setSort((current) => (current.key === next ? { key: next, dir: current.dir === "asc" ? "desc" : "asc" } : { key: next, dir: next === "name" ? "asc" : "desc" }));
  }

  return (
    <div className="flex h-full flex-col bg-black">
      <PageHeader title={list.title} meta={query ? `${rows.length} of ${list.leads.length}` : String(list.leads.length)} dot={view?.dot} />
      <div className="flex items-center justify-end border-b border-slate-100 px-6 py-2">
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Filter this list"
          className="w-56 rounded-lg border border-white/10 bg-[#2c2c2e] px-3 py-1.5 text-[13px] outline-none focus:border-[#0a84ff]"
        />
      </div>
      <div className="thin-scroll min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#1c1c1e] text-[11px] font-semibold uppercase tracking-wide text-white/45">
            <tr>
              <Th label="Name" onClick={() => toggle("name")} />
              {isInbox ? (
                <Th label="Channel" onClick={() => toggle("channel")} />
              ) : (
                <Th label="Status" onClick={() => toggle("status")} />
              )}
              <Th label="Owner" onClick={() => toggle("owner")} />
              <Th label="Source" onClick={() => toggle("source")} />
              {isRevival && <Th label="Signal" onClick={() => toggle("last")} />}
              {isRga && <Th label="Program" onClick={() => toggle("name")} />}
              {isRga && <Th label="Next call" onClick={() => toggle("name")} />}
              {isNurture && <Th label="Tagged" onClick={() => toggle("last")} />}
              <Th label="Last activity" onClick={() => toggle("last")} />
              <Th label="Opp status" onClick={() => toggle("opp")} />
            </tr>
          </thead>
          <tbody>
            {rows.map((lead) => {
              const last = latest.get(lead.id);
              const opp = primaryOpp(lead.id, state.opportunities);
              const signal = isRevival ? revivalSignal(lead.id, state) : null;
              const inboundLast = isInbox
                ? state.activities
                    .filter((a) => a.leadId === lead.id && (a.kind === "sms" || a.kind === "email") && a.direction === "inbound")
                    .sort((a, b) => +new Date(b.at) - +new Date(a.at))[0]
                : null;
              return (
                <tr
                  key={lead.id}
                  className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                  onClick={() => navigate(`/leads/${lead.id}?list=${key}`)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") navigate(`/leads/${lead.id}?list=${key}`);
                  }}
                  tabIndex={0}
                >
                  <td className="px-4 py-2.5 font-medium text-slate-900">{lead.name}</td>
                  {isInbox ? (
                    <td className="px-4 py-2.5">
                      <ChannelBadge kind={inboundLast?.kind ?? "email"} />
                    </td>
                  ) : (
                    <td className="px-4 py-2.5">
                      <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${leadStatusClass(lead.status)}`}>{lead.status}</span>
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-slate-700">{lead.owner}</td>
                  <td className="px-4 py-2.5 text-slate-700">{lead.source}</td>
                  {isRevival && (
                    <td className="px-4 py-2.5 text-slate-500">
                      {signal ? `${signal.label} · ${formatRowWhen(signal.at)}` : "—"}
                    </td>
                  )}
                  {isRga && <td className="px-4 py-2.5 text-slate-500">{lead.program ?? "—"}</td>}
                  {isRga && <td className="px-4 py-2.5 text-slate-500">{lead.rgaCallType ?? "—"}</td>}
                  {isNurture && (
                    <td className="px-4 py-2.5 text-slate-500">
                      {lead.nurtureTaggedAt ? formatRowWhen(lead.nurtureTaggedAt) : "—"}
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-slate-500">{last ? `${kindLabel(last)} · ${formatRowWhen(last.at)}` : "—"}</td>
                  <td className="px-4 py-2.5">{opp ? <OppChip status={opp.status} /> : <span className="text-slate-400">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="px-6 py-10 text-slate-500">No leads in this view.</p>}
      </div>
    </div>
  );
}

function Th({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <th className="px-4 py-2 font-semibold">
      <button type="button" onClick={onClick} className="uppercase tracking-wide hover:text-slate-800">
        {label}
      </button>
    </th>
  );
}

function compare(
  a: Lead,
  b: Lead,
  sort: { key: SortKey; dir: "asc" | "desc" },
  latest: Map<string, Activity>,
  opportunities: ReturnType<typeof useCrm>["state"]["opportunities"],
): number {
  const dir = sort.dir === "asc" ? 1 : -1;
  if (sort.key === "name") return a.name.localeCompare(b.name) * dir;
  if (sort.key === "owner") return a.owner.localeCompare(b.owner) * dir;
  if (sort.key === "source") return a.source.localeCompare(b.source) * dir;
  if (sort.key === "status" || sort.key === "channel") return (LEAD_STATUSES.indexOf(a.status) - LEAD_STATUSES.indexOf(b.status)) * dir;
  if (sort.key === "created") return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
  if (sort.key === "demo") {
    const ad = primaryOpp(a.id, opportunities)?.demoAt;
    const bd = primaryOpp(b.id, opportunities)?.demoAt;
    const at = ad ? new Date(ad).getTime() : 0;
    const bt = bd ? new Date(bd).getTime() : 0;
    return (at - bt) * dir;
  }
  if (sort.key === "opp") {
    const as = primaryOpp(a.id, opportunities)?.status ?? "";
    const bs = primaryOpp(b.id, opportunities)?.status ?? "";
    return as.localeCompare(bs) * dir;
  }
  const at = latest.get(a.id) ? new Date(latest.get(a.id)!.at).getTime() : 0;
  const bt = latest.get(b.id) ? new Date(latest.get(b.id)!.at).getTime() : 0;
  return (at - bt) * dir;
}

function ChannelBadge({ kind }: { kind: "sms" | "email" | "call" | "task" | "note" | "meeting" | "status" }) {
  if (kind === "email") {
    return (
      <span
        aria-label="Email reply"
        title="Email reply"
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white"
        style={{
          background: "linear-gradient(135deg, #0a84ff 0%, #5ac8fa 100%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.3), 0 4px 10px -4px rgba(10,132,255,0.6)",
        }}
      >
        <Mail size={13} />
      </span>
    );
  }
  return (
    <span
      aria-label="Text reply"
      title="Text reply"
      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white"
      style={{
        background: "linear-gradient(135deg, #30d158 0%, #34c759 100%)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.3), 0 4px 10px -4px rgba(52,199,89,0.6)",
      }}
    >
      <MessageCircle size={13} />
    </span>
  );
}
