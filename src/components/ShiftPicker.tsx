/**
 * Power Dialer, before a shift: clicking one of the dialer's campaigns opens
 * the dialer on it, paused. The campaign this browser used last comes first.
 * Only campaigns a shift can run on can be clicked; the rest say why. A
 * refused start shows the dialer's own reason.
 */

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, PlugZap, Radio, RefreshCw, Zap } from "lucide-react";
import { ServerApiError } from "../lib/serverApi";
import { loadShiftCampaigns, requestShiftLink, type ShiftCampaign, type ShiftLink } from "../lib/shiftApi";
import { lastUsedFirst } from "../lib/shiftState";
import { lastCampaignId, type ShiftSummary } from "../lib/shiftStore";

type Load =
  | { kind: "loading" }
  | { kind: "ready"; campaigns: ShiftCampaign[] }
  | { kind: "error"; error: ServerApiError };

export function ShiftPicker({
  lastShift,
  onStarted,
}: {
  lastShift: ShiftSummary | null;
  onStarted: (link: ShiftLink, campaign: ShiftCampaign) => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [lastId] = useState(lastCampaignId);
  /** The campaign whose shift is being opened. */
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startError, setStartError] = useState<ServerApiError | null>(null);

  const refresh = useCallback(() => {
    setLoad({ kind: "loading" });
    loadShiftCampaigns()
      .then((campaigns) => setLoad({ kind: "ready", campaigns }))
      .catch((err: unknown) => setLoad({ kind: "error", error: asApiError(err) }));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const campaigns = load.kind === "ready" ? lastUsedFirst(load.campaigns, lastId) : [];

  const start = async (campaign: ShiftCampaign) => {
    if (startingId) return;
    setStartingId(campaign.id);
    setStartError(null);
    try {
      const link = await requestShiftLink(campaign.id);
      onStarted(link, campaign);
    } catch (err) {
      const error = asApiError(err);
      setStartError(error);
      // The campaign is gone from the workspace: show the list as it is now.
      if (error.status === 404) refresh();
    } finally {
      setStartingId(null);
    }
  };

  return (
    // Left-aligned: the CRM's notification stack is fixed top-right and would cover the buttons.
    <div className="thin-scroll h-full min-h-0 overflow-auto p-6">
      <div className="w-full max-w-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-white">Power Dialer</h1>
            <p className="mt-1 text-[13px] text-slate-400">
              Click a campaign to open the dialer on it. It opens paused: press Resume when you're ready, and
              everyone who answers is put through to you, right here.
            </p>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={load.kind === "loading" || !!startingId}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11.5px] font-semibold text-slate-200 hover:border-white/20 disabled:opacity-50"
          >
            <RefreshCw size={11} className={load.kind === "loading" ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>

        {lastShift && (
          <div
            role="status"
            className={`mt-4 flex items-start gap-2 rounded-2xl border px-4 py-3 text-[12.5px] ${
              lastShift.reason
                ? "border-amber-400/30 bg-amber-500/[0.07] text-amber-100"
                : "border-emerald-400/30 bg-emerald-500/[0.07] text-emerald-100"
            }`}
          >
            <CheckCircle2 size={15} className="mt-[1px] shrink-0" />
            <div>
              <div className="font-semibold">Shift on {lastShift.campaignName} ended</div>
              <div className="mt-0.5 opacity-90">
                {plural(lastShift.calls, "call")} · {plural(lastShift.outcomes, "outcome")} saved
                {lastShift.reason ? ` · ${lastShift.reason}` : ""}
              </div>
            </div>
          </div>
        )}

        <div className="mt-5">
          {load.kind === "loading" && (
            <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-6 text-[13px] text-slate-300">
              <Loader2 size={15} className="animate-spin text-slate-400" />
              Loading campaigns…
            </div>
          )}

          {load.kind === "error" && <LoadProblem error={load.error} />}

          {load.kind === "ready" && campaigns.length === 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-6 text-center text-[13px] text-slate-300">
              <div className="font-semibold text-white">No campaigns in the dialer yet</div>
              <div className="mt-1 text-slate-400">A dialer admin creates one in the dialer; then press Refresh.</div>
            </div>
          )}

          {load.kind === "ready" && campaigns.length > 0 && (
            <ul className="space-y-2" aria-label="Campaigns">
              {campaigns.map((c) => (
                <li key={c.id}>
                  <CampaignOption
                    campaign={c}
                    lastUsed={c.id === lastId}
                    starting={c.id === startingId}
                    busy={!!startingId}
                    onOpen={() => void start(c)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>

        {startError && <StartProblem error={startError} />}
      </div>
    </div>
  );
}

function CampaignOption({
  campaign,
  lastUsed,
  starting,
  busy,
  onOpen,
}: {
  campaign: ShiftCampaign;
  lastUsed: boolean;
  starting: boolean;
  /** Some campaign is being opened: no second click. */
  busy: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      disabled={!campaign.canShift || busy}
      onClick={onOpen}
      className={`flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left transition ${
        !campaign.canShift
          ? "cursor-not-allowed border-white/5 bg-white/[0.015] opacity-60"
          : starting
            ? "border-[#0a84ff]/70 bg-[#0a84ff]/[0.08]"
            : "border-white/10 bg-white/[0.03] enabled:hover:border-[#0a84ff]/70 enabled:hover:bg-[#0a84ff]/[0.08] disabled:opacity-60"
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="truncate text-[13.5px] font-semibold text-white">{campaign.name}</span>
          <Pill tone={campaign.status === "active" ? "emerald" : "amber"}>
            {campaign.status === "active" ? "Active" : capitalise(campaign.status)}
          </Pill>
          <Pill tone="slate">{dialMethodLabel(campaign.dialMethod)}</Pill>
          {lastUsed && <Pill tone="slate">Last used</Pill>}
        </span>
        {campaign.why && <span className="mt-1 block text-[12px] text-slate-400">{campaign.why}</span>}
      </span>
      {campaign.canShift && (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-[#409cff]">
          {starting ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
          {starting ? "Opening…" : "Open dialer"}
        </span>
      )}
    </button>
  );
}

function LoadProblem({ error }: { error: ServerApiError }) {
  if (error.code === "dialer_not_configured") {
    return (
      <Problem tone="amber" icon={<PlugZap size={15} />} title="Dialer not connected yet">
        The CRM isn't connected to the dialer yet, so it can't list campaigns or start a shift. An admin connects it;
        then press Refresh.
      </Problem>
    );
  }
  return (
    <Problem tone="rose" icon={<AlertTriangle size={15} />} title="Couldn't load the campaigns">
      {error.message}
    </Problem>
  );
}

function StartProblem({ error }: { error: ServerApiError }) {
  const titles: Record<string, string> = {
    site_not_listed: "This website isn't allowed in the dialer yet",
    no_dialer_seat: "No dialer seat on your account",
    dialer_not_configured: "Dialer not connected yet",
    not_found: "That campaign is no longer in the dialer",
  };
  return (
    <div className="mt-4">
      <Problem tone="rose" icon={<Radio size={15} />} title={titles[error.code] ?? "The dialer couldn't start this shift"}>
        {error.message}
      </Problem>
    </div>
  );
}

function Problem({
  tone,
  icon,
  title,
  children,
}: {
  tone: "amber" | "rose";
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  const cls =
    tone === "amber"
      ? "border-amber-400/30 bg-amber-500/[0.07] text-amber-100"
      : "border-rose-400/30 bg-rose-500/[0.07] text-rose-100";
  return (
    <div role="alert" className={`flex items-start gap-2 rounded-2xl border px-4 py-3 text-[12.5px] ${cls}`}>
      <span className="mt-[1px] shrink-0">{icon}</span>
      <div>
        <div className="font-semibold">{title}</div>
        <div className="mt-0.5 opacity-90">{children}</div>
      </div>
    </div>
  );
}

const PILL: Record<"emerald" | "amber" | "slate", string> = {
  emerald: "border-emerald-400/40 bg-emerald-500/10 text-emerald-200",
  amber: "border-amber-400/40 bg-amber-500/10 text-amber-200",
  slate: "border-slate-400/30 bg-slate-500/10 text-slate-200",
};

function Pill({ tone, children }: { tone: keyof typeof PILL; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-1.5 py-[1px] text-[10.5px] font-medium ${PILL[tone]}`}>
      {children}
    </span>
  );
}

function dialMethodLabel(method: string | null): string {
  const m = (method ?? "").toUpperCase();
  if (m === "MANUAL" || m === "INBOUND_MAN") return "Click to dial";
  return "Auto-dial";
}

function capitalise(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function asApiError(err: unknown): ServerApiError {
  if (err instanceof ServerApiError) return err;
  return new ServerApiError(0, "error", err instanceof Error ? err.message : "Something went wrong. Try again.");
}
