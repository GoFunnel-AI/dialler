import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { allClaims, claimCounts, claimUntilText } from "../lib/claims";
import { formatCountdown, formatRowWhen } from "../lib/format";
import { isAdminName } from "../lib/team";
import { useCrm } from "../state/CrmContext";
import { useTeam } from "../state/TeamContext";
import { Pager, usePage } from "./Pager";
import { Avatar, PageHeader, PILL_BASE, pillToneClass } from "./ui";

/**
 * All Claims (admins only): every live claim, who holds it, when it was made,
 * how long is left, and how many each setter holds. Raff's QC view ([@7:51],
 * plan §4.2 Claims). Read-only.
 */
export function AllClaimsPage() {
  const { state } = useCrm();
  const team = useTeam();
  const me = state.session.signedInAs ?? "";
  // Time left ticks once a minute.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const rows = useMemo(() => allClaims(state.leads, now), [state.leads, now]);
  const counts = useMemo(() => claimCounts(rows), [rows]);
  const { page, setPage, start, end, scrollRef } = usePage(rows.length);

  if (team.status !== "ready") {
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="All Claims" />
        <p className="p-4 text-slate-500">{team.status === "error" ? (team.error ?? "Could not load the team.") : "Loading…"}</p>
      </div>
    );
  }
  if (!isAdminName(team.members, me)) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="All Claims" />
        <p className="p-4 text-slate-500">Only an admin can see every claim.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="All Claims" meta={String(rows.length)} />
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-2.5" data-testid="claim-counts">
        {counts.length === 0 ? (
          <span className="text-slate-500">Nobody has a lead claimed right now.</span>
        ) : (
          counts.map(({ by, count }) => (
            <span key={by} className={`${PILL_BASE} ${pillToneClass("slate")} gap-1.5`}>
              <Avatar name={by} size={16} />
              {by}: {count}
            </span>
          ))
        )}
      </div>
      <div ref={scrollRef} className="thin-scroll min-h-0 flex-1 overflow-auto">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-[#1c1c1e] text-[11px] font-semibold uppercase tracking-wide text-white/45">
            <tr>
              {["Lead", "Claimed by", "Claimed at", "Ends", "Time left"].map((col) => (
                <th key={col} className="px-4 py-2">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, end).map((row) => (
              <tr key={row.leadId} className="border-b border-slate-100">
                <td className="px-4 py-2.5 font-medium">
                  <Link className="text-blue-700 hover:underline" to={`/leads/${row.leadId}?list=leads`}>
                    {row.leadName}
                  </Link>
                </td>
                <td className="px-4 py-2.5">
                  <span className="inline-flex items-center gap-2">
                    <Avatar name={row.by} size={20} />
                    {row.by}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-slate-600">{row.claimedAt ? formatRowWhen(row.claimedAt, now) : "—"}</td>
                <td className="px-4 py-2.5 text-slate-600">{claimUntilText(row.until, now)}</td>
                <td className="px-4 py-2.5 tabular-nums text-slate-600">{formatCountdown(row.msLeft)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager total={rows.length} page={page} onPage={setPage} />
    </div>
  );
}
