import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Camera, Trash2 } from "lucide-react";
import { byId } from "../lib/byLead";
import { SMART_VIEWS, leadsInView } from "../lib/views";
import { useCrm } from "../state/CrmContext";
import { useTeam } from "../state/TeamContext";
import { namesWithRole, type TeamRole } from "../lib/team";
import {
  removeProfilePhoto,
  setProfilePhoto,
  useProfilePhoto,
} from "../lib/profilePhotos";
import { serverApi } from "../lib/serverApi";
import { Pager, usePage } from "./Pager";
import { Avatar, PageHeader, PILL_BASE, pillToneClass, StatusDot } from "./ui";

export function ContactsPage() {
  const { state } = useCrm();
  const rows = useMemo(() => [...state.contacts].sort((a, b) => a.name.localeCompare(b.name)), [state.contacts]);
  const { page, setPage, start, end, scrollRef } = usePage(rows.length);
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Contacts" meta={String(rows.length)} />
      <div ref={scrollRef} className="thin-scroll min-h-0 flex-1 overflow-auto">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-[#1c1c1e] text-[11px] font-semibold uppercase tracking-wide text-white/45">
            <tr>
              {["Name", "Title", "Lead", "Email", "Phone"].map((col) => (
                <th key={col} className="px-4 py-2">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, end).map((contact) => {
              const lead = byId(state.leads, contact.leadId);
              return (
                <tr key={contact.id} className="border-b border-slate-100">
                  <td className="px-4 py-2.5 font-medium">{contact.name}</td>
                  <td className="px-4 py-2.5 text-slate-600">{contact.title}</td>
                  <td className="px-4 py-2.5">
                    {lead ? (
                      <Link className="text-blue-700 hover:underline" to={`/leads/${lead.id}?list=leads`}>
                        {lead.name}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{contact.email}</td>
                  <td className="px-4 py-2.5 text-slate-600">{contact.phone || "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager total={rows.length} page={page} onPage={setPage} />
    </div>
  );
}

export function AllViewsPage() {
  const { state } = useCrm();
  return (
    <div className="h-full overflow-auto">
      <PageHeader title="Smart Views" meta={String(SMART_VIEWS.length)} />
      <ul className="mx-auto max-w-2xl divide-y divide-slate-100 px-6">
        {SMART_VIEWS.map((view) => {
          const count = leadsInView(view, state, undefined, state.session.signedInAs ?? "").length;
          return (
            <li key={view.id}>
              <Link to={`/views/${view.id}`} className="flex items-center gap-3 py-3 hover:bg-slate-50">
                <StatusDot kind={view.dot} />
                <span className="flex-1 font-medium text-slate-900">{view.name}</span>
                <span className="tabular-nums text-slate-500">{count}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function SettingsPage() {
  const { state } = useCrm();
  const me = state.session.signedInAs ?? "";
  const location = useLocation();
  // Jump straight to a card when deep-linked (e.g. #voicemail-drop from the
  // DialerBar "Go into settings and make one" banner).
  useEffect(() => {
    if (!location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [location.hash]);
  const email = state.session.email ?? `${me.split(" ")[0]?.toLowerCase()}@licenseandscale.com`;
  const sessionStart = state.session.sessionStart ? new Date(state.session.sessionStart) : null;
  const hoursInSession = sessionStart
    ? ((Date.now() - sessionStart.getTime()) / 3600_000).toFixed(1)
    : "0.0";
  return (
    <div className="h-full overflow-auto">
      <PageHeader title="Settings" />
      <div className="mx-auto max-w-2xl space-y-4 px-6 py-6">
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Signed In As</h2>
          <p className="mt-1 text-slate-700">{me} · {email}</p>
          <p className="text-[12px] text-slate-500">
            Hours worked this session: {hoursInSession}h. Signed out automatically after 10 min with no activity (clicks,
            keypresses or tab changes; being on a call never counts as idle); verification uses the email + password sign-in
            screen.
          </p>
          <p className="mt-2 text-[12px] text-slate-500">
            Sign-in is real: a @licenseandscale.com account an admin set up, checked on every request. Calls and call numbers come from the dialer; leads, sets, tasks and the calendar are saved for the whole team.
          </p>
        </section>
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Caller ID &amp; voicemail</h2>
          <p className="mt-1 text-slate-600">
            The dialer picks which number each call shows, and voicemail drops are recorded and played in the dialer itself.
            After a call goes to voicemail, mark it "Left Voicemail" in the CRM.
          </p>
        </section>
        <TeamProfilePhotosSection />
        <DialerListForNewLeadsSection />
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Notifications</h2>
          <p className="mt-1 text-slate-400">
            Three cards appear in the top-right stack: New Lead, New Offer Opt-In, and New Direct Booking. There is no dial-count milestone, confetti, flourish sound, or team broadcast.
          </p>
        </section>
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Time</h2>
          <p className="mt-1 text-slate-700">US Eastern (America/New_York)</p>
          <p className="text-[12px] text-slate-500">Every clock time in this CRM is shown in that zone.</p>
        </section>
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Your data</h2>
          <p className="mt-1 text-slate-600">Leads, contacts, sets, tasks, activity, chat and notifications are saved to the team's database and show up for everyone signed in, live.</p>
        </section>
      </div>
    </div>
  );
}

/** The /api/push/leads-settings answer (server/pushLeads.ts). */
interface PushLeadsStatus {
  setting: { listId: string; listName: string; chosenAt: string; chosenBy: string } | null;
  lastRun: { at: string; on: boolean; error?: string } | null;
  counts: Partial<Record<"waiting" | "sent" | "on_list" | "held" | "failed" | "gave_up", number>>;
  canChange: boolean;
  lists?: { id: string; name: string; campaigns: string[]; members: number }[];
  listsError?: string;
}

/** "Dialer list for leads added here": the list referrals and other leads
 *  made in the CRM go to, so the auto-dialer can call them. Admins pick it;
 *  everyone else sees which one it is. Saved on the server, not here. */
function DialerListForNewLeadsSection() {
  const [status, setStatus] = useState<PushLeadsStatus | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const show = useCallback((next: PushLeadsStatus) => {
    setStatus((prev) => ({ ...next, lists: next.lists ?? prev?.lists, listsError: next.lists ? undefined : (next.listsError ?? prev?.listsError) }));
    setChoice(next.setting?.listId ?? "");
  }, []);

  const load = useCallback(() => {
    setError(null);
    serverApi<PushLeadsStatus>("/api/push/leads-settings")
      .then(show)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load this setting."));
  }, [show]);
  useEffect(load, [load]);

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const next = await serverApi<PushLeadsStatus>("/api/push/leads-settings", { method: "POST", body: { listId: choice || null } });
      show(next);
      setSaved(next.setting ? `Saved. New leads added here go to ${next.setting.listName}.` : "Saved. Off: no leads go to the dialer.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The setting wasn't saved.");
    } finally {
      setBusy(false);
    }
  }

  const current = status?.setting ?? null;
  const lists = status?.lists ?? [];
  const currentMissing = current && !lists.some((l) => l.id === current.listId);
  const counts = status?.counts ?? {};
  const held = (counts.held ?? 0) + (counts.on_list ?? 0);
  const failed = (counts.failed ?? 0) + (counts.gave_up ?? 0);

  return (
    <section id="dialer-list-for-new-leads" className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
      <h2 className="font-semibold">Dialer list for leads added here</h2>
      <p className="mt-1 text-[12.5px] text-slate-400">
        Referrals and other leads added in the CRM go into this dialer list within about a minute, so the auto-dialer can call
        them. Each lead goes once. A lead with no phone, or marked Do Not Call, waits. Leads that came from the dialer never go
        back, and picking a list never sends leads that were already here.
      </p>
      {!status && !error && <p className="mt-3 text-[12.5px] text-slate-400">Loading…</p>}
      {status && !status.canChange && (
        <p className="mt-3 text-[13px] text-slate-200">
          {current ? current.listName : "None (off)"}
          <span className="text-slate-500"> · Only an admin can change this.</span>
        </p>
      )}
      {status?.canChange && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            aria-label="Dialer list for leads added here"
            value={choice}
            onChange={(e) => {
              setChoice(e.target.value);
              setSaved(null);
            }}
            disabled={busy}
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#1c1c1e] px-3 py-2 text-[13px] text-[#f5f5f7] outline-none focus:border-[#0a84ff]"
          >
            <option value="">None (off)</option>
            {currentMissing && (
              <option value={current.listId}>
                {current.listName}
                {status.lists ? " (not in the dialer anymore)" : ""}
              </option>
            )}
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} · {l.campaigns.length ? `dialed by ${l.campaigns.join(", ")}` : "no campaign"} · {l.members} on it
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={save}
            disabled={busy || choice === (current?.listId ?? "")}
            className="rounded-full bg-[#0a84ff] px-4 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-40"
          >
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      )}
      {status?.listsError && <p className="mt-2 text-[12px] text-rose-300">{status.listsError}</p>}
      {saved && <p className="mt-2 text-[12px] text-emerald-300">{saved}</p>}
      {error && (
        <p className="mt-2 text-[12px] text-rose-300">
          {error}{" "}
          <button type="button" onClick={load} className="font-medium text-slate-200 underline hover:text-white">
            Try again
          </button>
        </p>
      )}
      {status && (
        <p className="mt-2 text-[12px] text-slate-500">
          {current ? `Picked by ${current.chosenBy}. ` : ""}
          Sent so far: {counts.sent ?? 0} · held back by the dialer (Do Not Call, not a real number or already on the list): {held}
          {current ? ` · waiting for a phone or marked Do Not Call: ${counts.waiting ?? 0}` : ""}
          {failed ? ` · couldn't be sent: ${failed}` : ""}
        </p>
      )}
      {status?.lastRun?.on && status.lastRun.error && (
        <p className="mt-1 text-[12px] text-amber-300">The last try didn't go through: {status.lastRun.error} It tries again every minute.</p>
      )}
    </section>
  );
}

/** Team profile photos — one row per rep with Add Profile Photo / Change /
 *  Remove. Uploads are center-cropped and compressed to 256² JPEG in the
 *  browser, stored in localStorage, and picked up by every <Avatar name=…>
 *  across the app instantly via the useProfilePhoto hook. */
const PHOTO_GROUPS: { role: TeamRole; label: string; plural: string; tone: "amber" | "sky" | "violet" }[] = [
  { role: "admin", label: "Admin", plural: "Admins", tone: "amber" },
  { role: "setter", label: "Setter", plural: "Setters", tone: "sky" },
  { role: "closer", label: "Closer", plural: "Closers", tone: "violet" },
];

function TeamProfilePhotosSection() {
  const team = useTeam();
  const groups = PHOTO_GROUPS.map((group) => ({ ...group, members: namesWithRole(team.members, group.role) }));
  return (
    <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
      <h2 className="font-semibold">Team Profile Photos</h2>
      <p className="mt-1 text-[12.5px] text-slate-400">
        A photo replaces that person's initials in every avatar across the app (sidebar, Activity, Smart Lists, Reports, Calendar, Book Them In), for the whole team. Images are center-cropped to 256×256. You can change your own photo; an admin can change anyone's.
      </p>
      {team.status === "loading" && <p className="mt-3 text-[12.5px] text-slate-400">Loading the team…</p>}
      {team.status === "error" && (
        <p className="mt-3 text-[12.5px] text-rose-300">
          {team.error}{" "}
          <button type="button" onClick={team.retry} className="font-medium text-slate-200 underline hover:text-white">
            Try again
          </button>
        </p>
      )}
      {team.status === "ready" && (
        <div className="mt-3 space-y-4">
          {groups.map((group) => (
            <div key={group.role}>
              <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                {group.members.length === 1 ? group.label : group.plural}
              </h3>
              {group.members.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/10 px-3 py-2.5 text-[12.5px] text-slate-500">
                  No {group.plural.toLowerCase()} on the team yet.
                </p>
              ) : (
                <ul className="divide-y divide-white/5 rounded-xl border border-white/10 bg-black/20">
                  {group.members.map((name) => (
                    <ProfilePhotoRow key={name} name={name} role={group.label} tone={group.tone} />
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ProfilePhotoRow({
  name,
  role,
  tone,
}: {
  name: string;
  role: string;
  tone: "amber" | "sky" | "violet";
}) {
  const photo = useProfilePhoto(name);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // reset so re-picking the same file works
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Pick an image file (PNG, JPEG, HEIC, WebP).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setProfilePhoto(name, file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load that image.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <Avatar name={name} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-[13.5px] font-semibold text-white">{name}</span>
          <span className={`${PILL_BASE} ${pillToneClass(tone)}`}>{role}</span>
        </div>
        {error && (
          <p className="mt-0.5 text-[11.5px] text-rose-300">{error}</p>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onFileChosen}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-slate-100 hover:bg-white/[0.12] disabled:opacity-50"
      >
        <Camera size={13} />
        {busy ? "Uploading…" : photo ? "Change Photo" : "Add Profile Photo"}
      </button>
      {photo && (
        <button
          type="button"
          onClick={() => {
            setError(null);
            removeProfilePhoto(name).catch((err: unknown) =>
              setError(err instanceof Error ? err.message : "The photo wasn't removed."),
            );
          }}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1.5 text-[11.5px] text-slate-400 hover:bg-white/[0.06] hover:text-rose-200"
          title="Remove photo"
        >
          <Trash2 size={12} /> Remove
        </button>
      )}
    </li>
  );
}

export function HelpPage() {
  return (
    <div className="h-full overflow-auto">
      <PageHeader title="Help" />
      <div className="mx-auto max-w-xl space-y-4 px-6 py-6 text-[14px] leading-6 text-slate-700">
        <p>
          License & Scale CRM is Raff Talbot's sales workspace. Leads come in from the dialer by themselves. Calls happen in the dialer, and the call numbers come from it. Everything you save here (statuses, notes, sets, tasks, the calendar) is saved for the whole team and shows for everyone live. The team is the people with an account: an admin adds them.
        </p>
        <p>Open a lead from the Inbox, Leads, or a pinned smart list. The arrows step through that list. Log a call, note, meeting, or task and it shows up on the timeline. SMS sends a real text from the dialer once an admin switches texting on (it is off for now). Email isn't connected: the Email button can only save your words as a note. Consecutive unanswered call attempts collapse into one line (e.g. "4x attempted to call", then the lead's name) so the feed stays clean. Status, fields, and tasks are saved for the whole team.</p>
        <p>New leads come from the dialer by themselves: within about a minute of reaching the dialer they appear in Leads, Contacts, Urgent Dials and Speed To Lead, with a New Lead card at the top right. Changes you make to a lead here are kept.</p>
        <p>Referrals and other leads added in the CRM go the other way: within about a minute they go into the dialer list an admin picks in Settings (Dialer list for leads added here), so the auto-dialer can call them. While no list is picked, none go.</p>
        <p>Marking a lead DNC also puts its phone numbers on the dialer's Do Not Call list within a minute, so no campaign calls them. If the CRM put a number there and the lead stops being DNC, the number comes off again.</p>
        <p>Booked, won, Bad Fit or Unqualified leads come off the dialer's lists within a minute, so the auto-dialer stops calling them. If that changes (a set is cancelled), the CRM clears its stop, but the person isn't put back on a list: add them again in the dialer if you want them called.</p>
        <p>Lead page header: the source block (e.g. Resource Opt-In: Agency Pricing Playbook) sits at the very top, with phone, email, time zone and the lead's live local time always visible under it. Opt-in form fields and secondary contacts live in the collapsible details line.</p>
        <p>A set's outcome comes from the Post-Call Disposition on its lead: Call Showed counts as held (Closed and Deposit count as Won), and No Showed, Cancelled and Rescheduling Booking mark the set that way. Clear disposition puts it back to Demo Booked. Booking Type is one of Direct, Triage, Outbound Phone Setter, or Outbound DM Setter (both outbound types share one colour, here and on the calendar). Sources: Organic (YouTube), Organic (Instagram), DM Setter Lead, LI/X Lead, Webinar Opt-In, Resource Opt-In, Referral, FB Ads.</p>
        <p>Reports shows the dialer's own numbers for today, this week and this month (US Eastern): dials, pickups (people reached, each person once), connect rate (people reached ÷ people dialed) and conversations, plus each agent's row on the Setter Leaderboard. Sets, set rate, show rate, speed to lead, bookings per hour and the Bookings, Opt-Ins and Show Rate heatmaps come from the CRM's saved sets and leads; a set counts for its lead's setter. Weeks start on Monday. A dash means nothing was recorded, which is not the same as zero.</p>
        <p>Power Dialer: click a campaign and the dialer opens on it, paused (the one you used last is at the top). Press Resume when you're ready, and it puts everyone who answers through to you. You can open any other page during a shift: dialing pauses while you're away, and a call you're on carries on. A bar at the top shows the shift, with Back to dialer and End shift. When you come back, press Resume to carry on. To call a lead from its page or a list, just press Dial: the shift closes by itself and the call goes out. Open the campaign again to carry on. To sign out, end the shift first. Reloading or closing the tab ends the shift.</p>
        <p>Calling a lead: press Dial on the lead page (or Start Dialling on a list). The call opens in the dialer on the lead page; the first time, sign in there with your dialer password. Only 10-digit US numbers can be called. Mark Pickup or No Pickup in the bar, and the call is logged when it ends. You can't leave the lead while a call is live: hang up in the dialer first. A "Test mode" badge on the dialer means no phone rings.</p>
        <p>First dial on a new lead: if there's no pickup, the lead is locked to that setter for 30 minutes with a countdown badge. Once an admin switches texting on, the first-dial text also goes out ({"\"Hey {FirstName}, saw you just opted in for {Resource}. I'll give you a call within the next 30 minutes.\""}); while texting is off, no text is sent. Only one setter can claim a new lead via Claim & Dial; after 30 min anyone can.</p>
        <p>Nurture / Callback / WhatsApp is a one-click button on the lead page and in the Power Dialer — no modal, no required notes. The setter and the current time are auto-filled, the lead leaves the shared smart lists and lands in that setter's Nurture / Callback / WhatsApp list, exclusive to them for 24 hours (shown as a lock badge).</p>
        <p>Confirmations: a set booked here with Book Them In is confirmed as it is booked. A set that still needs confirming shows in the Unconfirmed list and as "Needs Confirming" in the Inbox; confirm it from its pop-up on the Calendar.</p>
        <p>Time Zone Relevant (Working Lists) surfaces leads whose local clock is between 8 AM and 7 PM (the same hours every calling list uses), with a live Local Time column; it's dialable like the rest.</p>
        <p>Booking: the Book button on the lead page and in the dialer opens an in-app Calendly panel, pre-filled with the lead's name, email and phone. There's no manual set entry.</p>
        <p>Templates: the Email and SMS composers have a Templates row with four to five starter templates (Opt-in follow-up, Confirmation reminder, Missed call, Reschedule, Whisperflow). Picking one fills Subject and Body with {"{FirstName}"}, {"{Resource}"} and {"{User}"} interpolated.</p>
        <p>Calendar: every event is a saved set with a call time. Team View is the default tab, then Setter View and Closer View (pick one person or all), then Blocked View. Closer View lists direct bookings that still need confirming above the week. Time blocks and team meetings aren't saved in the CRM yet, so they don't show.</p>
        <p>Tasks and Inbox are separate sidebar items. Tasks has three columns: Due Today (overdue tasks sit at its top), Due This Week, and Due Over 7 Days; tick a task to complete it.</p>
        <p>Top-right notifications are the Apple-style claim stack — three kinds only: New Lead, New Offer Opt-In, and New Direct Booking (plus the 30-min first-dial SMS behaviour on the Power Dialer). There's no dial-count milestone, confetti, or team broadcast. The side chat sits on a button at the bottom right.</p>
        <p>Signed out after 10 minutes with no activity (clicks, keypresses or tab changes; an open dialer or a call never counts as idle). Sign in with your @licenseandscale.com email and password; an admin creates accounts. The Apple and Google buttons aren't connected yet.</p>
        <p>Press / to jump to search.</p>
      </div>
    </div>
  );
}
