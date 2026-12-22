/**
 * "Send to dialer" on a smart list: puts the list's leads on a dialer campaign
 * so the auto-dialer can call them, and keeps the two the same from then on
 * (server/listSync.ts). Admins send and take off; everyone else sees whether
 * the list is on the dialer. It never starts a campaign.
 */

import { useCallback, useEffect, useState } from "react";
import { Loader2, RadioTower } from "lucide-react";
import type { DialerListsAnswer } from "../lib/dialerViews";
import { serverApi } from "../lib/serverApi";
import { loadShiftCampaigns, type ShiftCampaign } from "../lib/shiftApi";
import { Modal } from "./ui";

export function SendToDialer({ viewId, title }: { viewId: string; title: string }) {
  const [answer, setAnswer] = useState<DialerListsAnswer | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let gone = false;
    setAnswer(null);
    setOpen(false);
    serverApi<DialerListsAnswer>("/api/push/lists")
      .then((a) => !gone && setAnswer(a))
      .catch(() => undefined); // The button still opens; the pop-up says what's wrong.
    return () => {
      gone = true;
    };
  }, [viewId]);

  const link = answer?.links.find((l) => l.viewId === viewId && l.active);
  if (answer && !answer.canChange && !link) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium ${
          link
            ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20"
            : "border-white/10 bg-white/[0.04] text-white/80 hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
        }`}
      >
        <RadioTower size={14} />
        {link ? `On the dialer · ${link.sent.toLocaleString()}` : "Send to dialer"}
      </button>
      {open && <SendPopup viewId={viewId} title={title} onClose={() => setOpen(false)} onChange={setAnswer} />}
    </>
  );
}

function SendPopup({
  viewId,
  title,
  onClose,
  onChange,
}: {
  viewId: string;
  title: string;
  onClose: () => void;
  onChange: (answer: DialerListsAnswer) => void;
}) {
  const [answer, setAnswer] = useState<DialerListsAnswer | null>(null);
  const [campaigns, setCampaigns] = useState<ShiftCampaign[] | null>(null);
  const [campaignId, setCampaignId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = useCallback(
    (next: DialerListsAnswer) => {
      setAnswer(next);
      onChange(next);
    },
    [onChange],
  );

  useEffect(() => {
    const failed = (err: unknown) => setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    serverApi<DialerListsAnswer>(`/api/push/lists?view=${encodeURIComponent(viewId)}`).then(show).catch(failed);
    loadShiftCampaigns()
      .then((all) => setCampaigns(all.filter((c) => !["MANUAL", "INBOUND_MAN"].includes((c.dialMethod ?? "").toUpperCase()))))
      .catch(failed);
  }, [viewId, show]);

  async function change(body: { campaignId: string } | { off: true }) {
    setBusy(true);
    setError(null);
    try {
      show(await serverApi<DialerListsAnswer>("/api/push/lists", { body: { viewId, ...body } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const had = answer?.links.find((l) => l.viewId === viewId);
  const link = had?.active ? had : undefined;
  const preview = answer?.preview;
  const kept = preview?.kept;
  const chosen = had?.campaignId ?? campaignId;
  const campaign = campaigns?.find((c) => c.id === chosen);

  return (
    <Modal title={link ? `${title} is on the dialer` : `Send ${title} to the dialer`} onClose={onClose}>
      <div className="space-y-3 px-4 py-4 text-[13px] text-slate-200">
        {!answer && !error && (
          <p className="flex items-center gap-2 text-slate-400">
            <Loader2 size={14} className="animate-spin" /> Counting the leads…
          </p>
        )}

        {preview && kept && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
            <p className="text-[15px] font-semibold text-white">
              {link ? `${link.sent.toLocaleString()} on the dialer list` : `${preview.callable.toLocaleString()} leads will go`}
            </p>
            {link && link.sent < preview.callable - link.held && (
              <p className="mt-0.5 text-amber-200">{(preview.callable - link.held - link.sent).toLocaleString()} more are on their way.</p>
            )}
            <ul className="mt-1.5 space-y-0.5 text-[12.5px] text-slate-400">
              <Kept n={kept.bookedOrBadFit} why="already booked, completed, won or a bad fit" />
              <Kept n={kept.noUsPhone} why="no US or Canada phone number" />
              <Kept n={kept.dnc} why="Do Not Call" />
              <Kept n={kept.samePhone} why="same phone as another lead on the list" />
              <Kept n={kept.onOtherList} why="already on the dialer from another list" />
              <Kept n={link?.held ?? 0} why="turned down by the dialer" />
            </ul>
          </div>
        )}

        {answer && (
          <p className="text-[12.5px] text-slate-400">
            New leads on this list join within five minutes. Leads that get booked, marked Do Not Call or leave the list come off.
          </p>
        )}

        {had && (
          <p>
            Campaign: <span className="font-semibold text-white">{had.campaignName}</span>
          </p>
        )}
        {answer?.canChange && !had && campaigns && campaigns.length > 0 && (
          <label className="block">
            <span className="mb-1 block text-[11px] uppercase tracking-wider text-slate-400">Campaign</span>
            <select
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              disabled={busy}
              className="w-full rounded-lg border border-white/10 bg-[#1c1c1e] px-3 py-2 text-[13px] text-[#f5f5f7] outline-none focus:border-[#0a84ff]"
            >
              <option value="">Pick a campaign</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.status})
                </option>
              ))}
            </select>
          </label>
        )}
        {answer?.canChange && !had && campaigns?.length === 0 && (
          <p className="text-amber-200">There is no auto-dial campaign in the dialer yet. A dialer admin makes one there first.</p>
        )}
        {campaign?.status === "active" && !link && (
          <p className="text-amber-200">This campaign is running: people on this list can be called as soon as they arrive.</p>
        )}
        {campaign?.status === "paused" && <p className="text-slate-400">This campaign is paused: nobody is called until a dialer admin starts it.</p>}

        {answer && !answer.sendsOn && <p className="text-amber-200">Sending to the dialer is switched off on the server.</p>}
        {link && answer?.onCampaign === false && (
          <p className="text-amber-200">
            One step left: in the dialer, open Campaigns → {link.campaignName} → Lists → Add list, and pick “CRM · {link.name}”. Until then the
            campaign doesn't dial this list.
          </p>
        )}
        {link?.lastRun?.error && <p className="text-amber-200">The last sync didn't finish: {link.lastRun.error} It tries again within five minutes.</p>}
        {error && (
          <p role="alert" className="text-rose-300">
            {error}
          </p>
        )}

        {answer?.canChange && (
          <div className="flex justify-end gap-2 pt-1">
            {link ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void change({ off: true })}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/10 px-4 py-1.5 text-[12.5px] font-semibold text-rose-100 hover:bg-rose-500/20 disabled:opacity-40"
              >
                {busy && <Loader2 size={13} className="animate-spin" />}
                {busy ? "Taking them off…" : "Take off the dialer"}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || !chosen || !answer.sendsOn || !preview?.callable}
                onClick={() => void change({ campaignId: chosen })}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0a84ff] px-4 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-40"
              >
                {busy && <Loader2 size={13} className="animate-spin" />}
                {busy ? "Sending…" : "Send to dialer"}
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function Kept({ n, why }: { n: number; why: string }) {
  if (!n) return null;
  return (
    <li>
      {n.toLocaleString()} stay off: {why}
    </li>
  );
}
