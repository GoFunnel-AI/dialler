import { useState } from "react";
import { Link } from "react-router-dom";
import { CURRENT_USER } from "../data/seed";
import { SMART_VIEWS, leadsInView } from "../lib/views";
import { useCrm } from "../state/CrmContext";
import { ActivityFeed } from "./Timeline";
import { PageHeader, StatusDot } from "./ui";

export function ContactsPage() {
  const { state } = useCrm();
  const rows = [...state.contacts].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Contacts" meta={String(rows.length)} />
      <div className="thin-scroll min-h-0 flex-1 overflow-auto">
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
            {rows.map((contact) => {
              const lead = state.leads.find((item) => item.id === contact.leadId);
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
    </div>
  );
}

export function ActivitiesPage() {
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Activities" />
      <ActivityFeed showLead />
    </div>
  );
}

export function ConversationsPage() {
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Conversations" />
      <ActivityFeed kinds={["sms", "email"]} showLead />
    </div>
  );
}

const WORKFLOWS = [
  { name: "Speed To Lead", trigger: "Lead is created", action: "Text the setter and keep the lead in 01. Speed To Lead." },
  { name: "No-Show Recovery", trigger: "Opportunity is marked No Show", action: "Create a follow-up task and draft an SMS." },
  { name: "Lead Magnet Nurture", trigger: "Lead magnet opt-in", action: "Send the BizOps checklist email." },
  { name: "Neglected Deal Nudge", trigger: "No activity for 5 days on an open demo", action: "Notify the owner." },
];

export function WorkflowsPage() {
  return (
    <div className="h-full overflow-auto">
      <PageHeader title="Workflows" meta="Example" />
      <div className="mx-auto max-w-3xl px-6 py-6">
        <p className="text-slate-600">These workflows are examples. They describe the motion. They don't send anything.</p>
        <div className="mt-4 grid gap-3">
          {WORKFLOWS.map((flow) => (
            <article key={flow.name} className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold text-slate-900">{flow.name}</h2>
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">Example</span>
              </div>
              <p className="mt-2 text-slate-600">
                <span className="font-medium text-slate-800">When. </span>
                {flow.trigger}
              </p>
              <p className="mt-1 text-slate-600">
                <span className="font-medium text-slate-800">Then. </span>
                {flow.action}
              </p>
            </article>
          ))}
        </div>
      </div>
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
          const count = leadsInView(view, state).length;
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

const ROTATION_NUMBERS = ["+1 (215) 555-0180", "+1 (310) 555-0142", "+1 (646) 555-0101"];

export function SettingsPage() {
  const { state, reset } = useCrm();
  const [confirm, setConfirm] = useState(false);
  const me = state.session.signedInAs ?? CURRENT_USER;
  const email = state.session.email ?? `${me.split(" ")[0]?.toLowerCase()}@licenseandscale.com`;
  const sessionStart = state.session.sessionStart ? new Date(state.session.sessionStart) : null;
  const hoursInSession = sessionStart
    ? ((Date.now() - sessionStart.getTime()) / 3600_000).toFixed(1)
    : "0.0";
  return (
    <div className="h-full overflow-auto">
      <PageHeader title="Settings" />
      <div className="mx-auto max-w-xl space-y-4 px-6 py-6">
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Signed In As</h2>
          <p className="mt-1 text-slate-700">{me} · {email}</p>
          <p className="text-[12px] text-slate-500">
            Hours worked this session: {hoursInSession}h. Signed out automatically after 30 min with no dialing; verification
            uses the email + password sign-in screen.
          </p>
          <p className="mt-2 text-[12px] text-slate-500">
            Prototype sign-in: this build only checks that the email ends in @licenseandscale.com and always opens the demo
            setter desk, with example data. Real Apple or Google OAuth and per-user accounts need to be wired before this is
            connected to live customer data.
          </p>
        </section>
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">External email & SMS sync</h2>
          <p className="mt-1 text-slate-600">
            Emails from Gmail and texts from Twilio would appear on each lead's activity feed (badged "synced"). This build
            renders the badge on new activity; a real sync needs the Gmail and Twilio API keys and a server to proxy events.
          </p>
          <span className="mt-2 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">
            Mock
          </span>
        </section>
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Whakamole numbers · auto-rotation</h2>
          <ul className="mt-1 grid gap-1 text-[13px] text-slate-700">
            {ROTATION_NUMBERS.map((num, i) => (
              <li key={num} className="flex items-center justify-between">
                <span>{num}</span>
                <span className={i === 0 ? "text-emerald-600" : "text-slate-500"}>{i === 0 ? "in use" : "on cooldown"}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12px] text-slate-500">
            A real build swaps to the next number automatically when the current one is on cooldown. This build lists the
            pool; rotation logic is a backend concern.
          </p>
        </section>
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">GitHub data layer</h2>
          <p className="mt-1 text-slate-600">
            Cameron's plan is to mirror leads, calls and bookings in the company GitHub so there is one data layer. Not wired
            in this build. Security review notes live with the publish card in Cursor.
          </p>
          <span className="mt-2 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">
            Mock
          </span>
        </section>
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Time</h2>
          <p className="mt-1 text-slate-700">US Eastern (America/New_York)</p>
          <p className="text-[12px] text-slate-500">Every clock time in this CRM is shown in that zone.</p>
        </section>
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Example Data</h2>
          <p className="mt-1 text-slate-600">Edits stay in this browser. Reset puts the original example records back.</p>
          {!confirm ? (
            <button type="button" onClick={() => setConfirm(true)} className="mt-3 rounded-lg border border-slate-300 px-3 py-1.5 text-[13px] font-medium">
              Reset example data
            </button>
          ) : (
            <div className="mt-3 flex items-center gap-2">
              <span className="text-slate-700">Replace your edits with the original example data?</span>
              <button type="button" onClick={() => { reset(); setConfirm(false); }} className="rounded-lg bg-[#0a84ff] px-3 py-1.5 text-[13px] font-medium text-white">
                Reset
              </button>
              <button type="button" onClick={() => setConfirm(false)} className="rounded-lg px-3 py-1.5 text-[13px] text-slate-600">
                Cancel
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function HelpPage() {
  return (
    <div className="h-full overflow-auto">
      <PageHeader title="Help" />
      <div className="mx-auto max-w-xl space-y-4 px-6 py-6 text-[14px] leading-6 text-slate-700">
        <p>
          License & Scale CRM is a placeholder workspace for Raff Talbot. The people, campaigns, and timelines are example data. Nothing here is a live customer record.
        </p>
        <p>Open a lead from My Responses, Leads, or a pinned smart list. The arrows step through that list. Log a call, SMS, email, note, meeting, or task and it shows up on the timeline. Status, fields, and tasks stay in this browser until you reset them in Settings.</p>
        <p>Opportunities is a board. Drag a card between Demo Booked, Demo Completed, No Show, Cancelled, Won, and Lost.</p>
        <p>Reports is the Setter Power Dialing view: dials, connects, pickup, conversations over 2 minutes, sets, set rate, show rate, speed to lead, talk time, dials per hour, DPL (dials ÷ leads dialed, target 2.5–3.5), outbound vs triage split, hours worked and daily points. Today, week to date and month to date are US Eastern. Green is on target, amber within 20%, red behind.</p>
        <p>Whakamole is the setter home: a mole pops on the dirt when a new lead arrives, click it to claim, score 5 points and dial. A dial to the same lead is blocked for 5 minutes; use the pre-filled Whisperflow text instead. Every 100 dials fires a confetti celebration and broadcasts to the whole team.</p>
        <p>Calendar shows your demos, the team view, and Unbooked for direct bookings that need confirmation; a demo booked today that is still unconfirmed shows a fire glow.</p>
        <p>Top-right notifications are the Apple-style claim stack. The side chat sits on a button at the bottom right.</p>
        <p>Signed out after 30 minutes with no dialing. The sign-in screen in this build only checks that the email ends in @licenseandscale.com and always opens the demo setter desk with example data; real Apple or Google OAuth and per-user accounts need to be wired before this is connected to live customer records.</p>
        <p>Press / to jump to search.</p>
      </div>
    </div>
  );
}
