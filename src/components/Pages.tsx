import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Camera, Check, CircleStop, Mic, Phone, Play, Plus, Star, Trash2, Voicemail } from "lucide-react";
import { CLOSERS, CURRENT_USER, SETTERS } from "../data/seed";
import { SMART_VIEWS, leadsInView } from "../lib/views";
import { useCrm } from "../state/CrmContext";
import {
  removeProfilePhoto,
  setProfilePhoto,
  useProfilePhoto,
} from "../lib/profilePhotos";
import {
  buildSimulatedDrop,
  canRecordWithMic,
  fmtDropDuration,
  removeVoicemailDrop,
  renderVoicemailDropScript,
  setVoicemailDrop,
  startMicRecording,
  useVoicemailDrop,
  type MicRecordingHandle,
} from "../lib/voicemailDrops";
import {
  addCallerIdNumber,
  removeCallerIdNumber,
  setAutoMatch,
  setCallerIdPrimary,
  toggleCallerIdActive,
  useCallerIdSettings,
  type CallerIdNumber,
  type PhoneCountry,
} from "../lib/callerIdPools";
import { Avatar, PageHeader, PILL_BASE, pillToneClass, StatusDot } from "./ui";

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

export function SettingsPage() {
  const { state, reset } = useCrm();
  const [confirm, setConfirm] = useState(false);
  const me = state.session.signedInAs ?? CURRENT_USER;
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
            Sign-in is real: a @licenseandscale.com account an admin set up, checked on every request. Calls and call numbers come from the GoFunnel dialer; leads, sets, tasks and the calendar are still example data kept in this browser.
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
          <h2 className="font-semibold">GitHub data layer</h2>
          <p className="mt-1 text-slate-600">
            Cameron's plan is to mirror leads, calls and bookings in the company GitHub so there is one data layer. Not wired
            in this build. Security review notes live with the publish card in Cursor.
          </p>
          <span className="mt-2 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">
            Mock
          </span>
        </section>
        <CallerIdPoolsSection />
        <PhoneAndVoicemailSection repName={me} />
        <TeamProfilePhotosSection />
        <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
          <h2 className="font-semibold">Notifications</h2>
          <p className="mt-1 text-slate-400">
            Three cards appear in the top-right stack: New Lead, New Offer Opt-In, and New Direct Booking. There is no dial-count milestone, confetti, flourish sound, or team broadcast in this build.
          </p>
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

/** Team profile photos — one row per rep with Add Profile Photo / Change /
 *  Remove. Uploads are center-cropped and compressed to 256² JPEG in the
 *  browser, stored in localStorage, and picked up by every <Avatar name=…>
 *  across the app instantly via the useProfilePhoto hook. */
function TeamProfilePhotosSection() {
  const groups: { role: string; tone: "amber" | "sky" | "violet"; members: readonly string[] }[] = [
    { role: "Sales Director", tone: "amber", members: [CURRENT_USER] },
    { role: "Setter", tone: "sky", members: SETTERS },
    { role: "Closer", tone: "violet", members: CLOSERS },
  ];
  return (
    <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
      <h2 className="font-semibold">Team Profile Photos</h2>
      <p className="mt-1 text-[12.5px] text-slate-400">
        Upload a photo for anyone on the team — it replaces their initials in every avatar across the app (sidebar, Activity, Smart Lists, Reports, Calendar, Book Them In). Images are center-cropped to 256×256 and stored in this browser.
      </p>
      <div className="mt-3 space-y-4">
        {groups.map((group) => (
          <div key={group.role}>
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">
              {group.role}
              {group.members.length > 1 && "s"}
            </h3>
            <ul className="divide-y divide-white/5 rounded-xl border border-white/10 bg-black/20">
              {group.members.map((name) => (
                <ProfilePhotoRow key={name} name={name} role={group.role} tone={group.tone} />
              ))}
            </ul>
          </div>
        ))}
      </div>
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
          onClick={() => removeProfilePhoto(name)}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1.5 text-[11.5px] text-slate-400 hover:bg-white/[0.06] hover:text-rose-200"
          title="Remove photo"
        >
          <Trash2 size={12} /> Remove
        </button>
      )}
    </li>
  );
}

/**
 * Phone & Voicemail — Caller ID Number Pools card.
 *
 * Centralized UI for the two outbound pools (UK +44 / US +1) the DialerBar
 * draws from when it auto-matches a Caller ID to the lead's country. Reps
 * can toggle numbers active, promote a new primary per country, and add
 * fresh numbers inline. State is held in `src/lib/callerIdPools.ts` and
 * persisted in `localStorage` on this device.
 */
function CallerIdPoolsSection() {
  const settings = useCallerIdSettings();
  const ukNumbers = settings.numbers.filter((n) => n.country === "UK");
  const usNumbers = settings.numbers.filter((n) => n.country === "US");
  return (
    <section
      id="caller-id-pools"
      className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Phone size={15} className="text-sky-300" />
            <h2 className="font-semibold">Phone &amp; Voicemail · Caller ID Number Pools</h2>
            <span className="ml-2 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">Example</span>
          </div>
          <p className="mt-1 text-[12.5px] text-slate-400">
            Example data, not connected to the dialer: the GoFunnel dialer picks the caller ID for real calls, and this card does not change it.
          </p>
        </div>
        <label className="flex shrink-0 cursor-pointer select-none items-center gap-2 text-[12px] font-medium text-slate-200">
          <input
            type="checkbox"
            className="sr-only"
            checked={settings.autoMatch}
            onChange={(e) => setAutoMatch(e.target.checked)}
            aria-label="Auto-match Caller ID to lead country"
          />
          <span className="text-[11.5px] uppercase tracking-[0.08em] text-slate-400">Auto-match</span>
          <span
            aria-hidden
            className={`relative inline-flex h-5 w-9 items-center rounded-full border transition ${
              settings.autoMatch
                ? "border-emerald-400/50 bg-emerald-500/40"
                : "border-white/15 bg-white/10"
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition ${
                settings.autoMatch ? "translate-x-4" : "translate-x-1"
              }`}
            />
          </span>
          <span className={`text-[11px] font-semibold tabular-nums ${settings.autoMatch ? "text-emerald-300" : "text-slate-500"}`}>
            {settings.autoMatch ? "On" : "Off"}
          </span>
        </label>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <CallerIdPoolBlock country="UK" flag="🇬🇧" title="UK Pool · +44" numbers={ukNumbers} />
        <CallerIdPoolBlock country="US" flag="🇺🇸" title="US Pool · +1" numbers={usNumbers} />
      </div>
    </section>
  );
}

function CallerIdPoolBlock({
  country,
  flag,
  title,
  numbers,
}: {
  country: PhoneCountry;
  flag: string;
  title: string;
  numbers: CallerIdNumber[];
}) {
  const [draftDisplay, setDraftDisplay] = useState("");
  const [draftLabel, setDraftLabel] = useState("");
  const [adding, setAdding] = useState(false);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const d = draftDisplay.trim();
    const l = draftLabel.trim();
    if (!d) return;
    addCallerIdNumber({ country, display: d, label: l });
    setDraftDisplay("");
    setDraftLabel("");
    setAdding(false);
  }
  return (
    <div className="rounded-xl border border-white/10 bg-black/25 p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[13px] leading-none">{flag}</span>
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-300">{title}</h3>
      </div>
      <ul className="space-y-1.5">
        {numbers.map((n) => (
          <CallerIdPoolRow key={n.id} number={n} />
        ))}
        {numbers.length === 0 && (
          <li className="rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-2.5 py-2 text-[12px] text-slate-500">
            No numbers in this pool.
          </li>
        )}
      </ul>
      {adding ? (
        <form onSubmit={submit} className="mt-2 flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            value={draftDisplay}
            onChange={(e) => setDraftDisplay(e.target.value)}
            placeholder={country === "UK" ? "+44 20 ..." : "+1 (305) 555-..."}
            autoFocus
            className="w-[150px] rounded-md border border-white/15 bg-white/[0.04] px-2 py-1 text-[12px] text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
          <input
            type="text"
            value={draftLabel}
            onChange={(e) => setDraftLabel(e.target.value)}
            placeholder={country === "UK" ? "London, UK" : "Miami, FL"}
            className="w-[130px] rounded-md border border-white/15 bg-white/[0.04] px-2 py-1 text-[12px] text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-full bg-sky-500/80 px-2.5 py-1 text-[11px] font-semibold text-sky-50 hover:bg-sky-500"
          >
            <Check size={11} /> Add
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setDraftDisplay("");
              setDraftLabel("");
            }}
            className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-white/25"
          >
            Cancel
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-2 inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11.5px] font-medium text-slate-200 hover:border-white/25"
        >
          <Plus size={11} /> Add Number
        </button>
      )}
    </div>
  );
}

function CallerIdPoolRow({ number }: { number: CallerIdNumber }) {
  return (
    <li
      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${
        number.active
          ? "border-white/10 bg-white/[0.04]"
          : "border-white/[0.04] bg-white/[0.015] opacity-55"
      }`}
    >
      <label className="relative inline-flex cursor-pointer items-center" title={number.active ? "Active" : "Inactive"}>
        <input
          type="checkbox"
          className="sr-only"
          checked={number.active}
          onChange={() => toggleCallerIdActive(number.id)}
          aria-label={`${number.active ? "Deactivate" : "Activate"} ${number.display}`}
        />
        <span
          aria-hidden
          className={`inline-flex h-4 w-7 items-center rounded-full border transition ${
            number.active ? "border-emerald-400/50 bg-emerald-500/40" : "border-white/15 bg-white/10"
          }`}
        >
          <span
            className={`inline-block h-3 w-3 rounded-full bg-white transition ${
              number.active ? "translate-x-3" : "translate-x-0.5"
            }`}
          />
        </span>
      </label>
      <span className="flex-1 text-[12.5px] text-white">
        <span className="tabular-nums">{number.display}</span>
        {number.label && <span className="ml-2 text-[11px] text-slate-400">{number.label}</span>}
        {number.primary && (
          <span className="ml-1.5 inline-flex items-center gap-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-emerald-300">
            <Star size={8} className="fill-emerald-300 text-emerald-300" />
            Primary
          </span>
        )}
      </span>
      {!number.primary && number.active && (
        <button
          type="button"
          onClick={() => setCallerIdPrimary(number.country, number.id)}
          className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-slate-300 hover:border-emerald-400/40 hover:text-emerald-200"
          title={`Make ${number.display} the primary ${number.country} number`}
        >
          Set primary
        </button>
      )}
      <button
        type="button"
        onClick={() => removeCallerIdNumber(number.id)}
        className="text-slate-400 hover:text-rose-300"
        title={`Remove ${number.display}`}
        aria-label={`Remove ${number.display}`}
      >
        <Trash2 size={11} />
      </button>
    </li>
  );
}

/**
 * Phone & Voicemail — Voicemail Drop card.
 * Each rep records their own drop once and the DialerBar `Voicemail Drop`
 * button plays it into the call. Recordings persist per rep in localStorage
 * (see `src/lib/voicemailDrops.ts`). Default state is "no drop saved" so the
 * DialerBar flow boots into the "Go into settings and make one" banner.
 */
function PhoneAndVoicemailSection({ repName }: { repName: string }) {
  const drop = useVoicemailDrop(repName);
  const [recording, setRecording] = useState<MicRecordingHandle | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const playbackRef = useRef<HTMLAudioElement | null>(null);
  const script = renderVoicemailDropScript(repName);
  const micSupported = canRecordWithMic();

  // Tick the elapsed timer while recording.
  useEffect(() => {
    if (!recording) return;
    const t = window.setInterval(() => {
      setElapsed((Date.now() - recording.startedAtMs) / 1000);
    }, 100);
    return () => window.clearInterval(t);
  }, [recording]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2200);
    return () => window.clearTimeout(t);
  }, [notice]);

  async function onStartMic() {
    if (recording) return;
    setError(null);
    setBusy(true);
    try {
      const handle = await startMicRecording();
      setRecording(handle);
      setElapsed(0);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not access the microphone.";
      setError(`${msg} Try "Save Script Recording" instead — it stores a placeholder drop you can swap out later.`);
    } finally {
      setBusy(false);
    }
  }

  async function onStopMic() {
    if (!recording) return;
    setBusy(true);
    try {
      const drop = await recording.stop();
      setVoicemailDrop(repName, drop);
      setRecording(null);
      setElapsed(0);
      setNotice("Voicemail drop saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the recording.");
    } finally {
      setBusy(false);
    }
  }

  function onCancelMic() {
    if (!recording) return;
    recording.cancel();
    setRecording(null);
    setElapsed(0);
  }

  function onSaveSimulated() {
    setError(null);
    const simulated = buildSimulatedDrop(4);
    setVoicemailDrop(repName, simulated);
    setNotice("Script recording saved (placeholder audio).");
  }

  function onPlayback() {
    if (!drop) return;
    if (playbackRef.current) playbackRef.current.pause();
    const audio = new Audio(drop.dataUrl);
    audio.volume = 0.85;
    playbackRef.current = audio;
    void audio.play().catch(() => {
      setError("Browser blocked audio playback. Click the page first, then press Play again.");
    });
  }

  function onRemove() {
    removeVoicemailDrop(repName);
    setNotice("Voicemail drop removed.");
  }

  return (
    <section
      id="voicemail-drop"
      className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4"
    >
      <div className="flex items-center gap-2">
        <Voicemail size={15} className="text-indigo-300" />
        <h2 className="font-semibold">Phone &amp; Voicemail · Voicemail Drop</h2>
        <span className="ml-2 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">Example</span>
      </div>
      <p className="mt-1 text-[12.5px] text-slate-400">
        Example data, not connected to the dialer: real calls happen in the GoFunnel dialer, and a recording made here is only kept in this browser.
      </p>

      <div className="mt-3 rounded-xl border border-white/10 bg-black/25 p-3">
        <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">
          Voicemail Drop Script · {repName.split(/\s+/)[0]}
        </h3>
        <p className="whitespace-pre-line text-[13px] leading-[1.55] text-slate-200">{script}</p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!recording ? (
          <>
            <button
              type="button"
              onClick={onStartMic}
              disabled={busy || !micSupported}
              className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/80 px-3.5 py-1.5 text-[12px] font-semibold text-indigo-50 shadow-[0_6px_14px_-6px_rgba(99,102,241,0.65)] hover:bg-indigo-500 disabled:opacity-50"
              title={micSupported ? "Record from your microphone" : "Microphone recording is not available in this browser"}
            >
              <Mic size={13} /> {drop ? "Re-record Voicemail Drop" : "Record Voicemail Drop"}
            </button>
            <button
              type="button"
              onClick={onSaveSimulated}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-slate-100 hover:border-white/25 disabled:opacity-50"
              title="Save a placeholder recording when you can't use the mic (handy for QA / testing)"
            >
              <Check size={13} /> Save Script Recording
            </button>
            {drop && (
              <>
                <button
                  type="button"
                  onClick={onPlayback}
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/10 px-3 py-1.5 text-[12px] font-semibold text-emerald-100 hover:bg-emerald-500/20"
                >
                  <Play size={13} /> Play
                </button>
                <button
                  type="button"
                  onClick={onRemove}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-slate-300 hover:border-rose-400/40 hover:text-rose-200"
                >
                  <Trash2 size={13} /> Delete
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-2 rounded-full border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-[12px] font-semibold text-rose-100">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-300" />
              Recording · {fmtDropDuration(elapsed)}
            </span>
            <button
              type="button"
              onClick={onStopMic}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/80 px-3.5 py-1.5 text-[12px] font-semibold text-indigo-50 hover:bg-indigo-500 disabled:opacity-50"
            >
              <CircleStop size={13} /> Stop &amp; Save
            </button>
            <button
              type="button"
              onClick={onCancelMic}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-slate-100 hover:border-white/25"
            >
              Cancel
            </button>
          </>
        )}
      </div>

      <div className="mt-2.5 min-h-[18px] text-[12px]">
        {drop && !recording && (
          <p className="text-slate-400">
            Saved {new Date(drop.recordedAtMs).toLocaleString()} · {fmtDropDuration(drop.durationSec)} ·{" "}
            <span className={drop.source === "mic" ? "text-emerald-300" : "text-amber-200"}>
              {drop.source === "mic" ? "Microphone recording" : "Script placeholder"}
            </span>
          </p>
        )}
        {!drop && !recording && (
          <p className="text-amber-200">
            No voicemail drop saved yet. The DialerBar <span className="text-indigo-200">Voicemail Drop</span> button will nudge you back here.
          </p>
        )}
        {!micSupported && !recording && (
          <p className="mt-1 text-[11.5px] text-slate-500">
            Mic recording isn't available in this browser; <span className="text-slate-300">Save Script Recording</span> still works for testing.
          </p>
        )}
        {error && <p className="mt-1 text-rose-300">{error}</p>}
        {notice && <p className="mt-1 text-emerald-300">{notice}</p>}
      </div>
    </section>
  );
}

export function HelpPage() {
  return (
    <div className="h-full overflow-auto">
      <PageHeader title="Help" />
      <div className="mx-auto max-w-xl space-y-4 px-6 py-6 text-[14px] leading-6 text-slate-700">
        <p>
          License & Scale CRM is Raff Talbot's sales workspace. Calls are real: they happen in the GoFunnel dialer, and the call numbers come from it. The people, sets, tasks, calendar and timelines are still example data kept in this browser.
        </p>
        <p>Open a lead from the Inbox, Leads, or a pinned smart list. The arrows step through that list. Log a call, SMS, email, note, meeting, or task and it shows up on the timeline. Consecutive unanswered call attempts collapse into one line (e.g. "4x attempted to call — Natalie Borovska") so the feed stays clean. Status, fields, and tasks stay in this browser until you reset them in Settings.</p>
        <p>Lead page header: the source block (e.g. Resource Opt-In: Agency Pricing Playbook) sits at the very top, with phone, email, time zone and the lead's live local time always visible under it. Opt-in form fields and secondary contacts live in the collapsible details line.</p>
        <p>Opportunities is a board. Drag a card between Demo Booked, Demo Completed, No Show, Cancelled, Won, and Lost. Booking Type is one of Direct, Triage, Outbound, or DM Setter (each has its own pastel pill). Sources: Organic (YouTube), Organic (Instagram), DM Setter Lead, LI/X Lead, Webinar Opt-In, Resource Opt-In, Referral, FB Ads.</p>
        <p>Reports shows the dialer's own numbers for today, this week and this month (US Eastern): dials, pickups (people reached, each person once), connect rate (people reached ÷ people dialed) and conversations, plus each agent's row on the Setter Leaderboard. Anything tagged Example (sets, show rate, opt-ins) is example data. A dash means the dialer recorded nothing, which is not the same as zero.</p>
        <p>Power Dialer: pick an auto-dial campaign and press Start shift. The GoFunnel dialer opens on the page, paused; press Resume dialing when you're ready, and it puts everyone who answers through to you. Pause, resume or end the shift from the page. While a shift runs you can't leave the page or sign out: end the shift first.</p>
        <p>Calling a lead: press Dial on the lead page (or Start Dialling on a list). The call opens in the GoFunnel dialer on the lead page; the first time, sign in there with your dialer password. Only 10-digit US numbers can be called. Mark Pickup or No Pickup in the bar, and the call is logged when it ends. You can't leave the lead while a call is live: hang up in the dialer first. A "Test mode" badge on the dialer means no phone rings.</p>
        <p>First dial on a new lead: if there's no pickup, the auto SMS fires ({"\"Hey {FirstName}, saw you just opted in for {Resource}. I'll give you a call within the next 30 minutes.\""}) and the lead is locked to that setter for 30 minutes with a countdown badge. Only one setter can claim a new lead via Claim & Dial; after 30 min anyone can.</p>
        <p>Nurture / Callback / WhatsApp is a one-click button on the lead page and in the Power Dialer — no modal, no required notes. The setter and the current time are auto-filled, the lead leaves the shared smart lists and lands in that setter's Nurture / Callback / WhatsApp list, exclusive to them for 24 hours (shown as a lock badge).</p>
        <p>Confirmations: Unconfirmed sets land in a dedicated Setter view and in the Inbox as "Needs Confirming" items. Flip Status with the single checkbox or the dropdown — values are Confirmed (mint), Unconfirmed, WhatsApp, or Reschedule Requested.</p>
        <p>Time Zone Relevant (Working Lists) surfaces leads whose local clock is between 9 AM and 8 PM, with a live Local Time column; it's dialable like the rest.</p>
        <p>Booking: the Book button on the lead page and in the dialer opens an in-app Calendly panel, pre-filled with the lead's name, email and phone. There's no manual set entry.</p>
        <p>Templates: the Email and SMS composers have a Templates row with four to five starter templates (Opt-in follow-up, Confirmation reminder, Missed call, Reschedule, Whisperflow). Picking one fills Subject and Body with {"{FirstName}"}, {"{Resource}"} and {"{User}"} interpolated. Edit the first-dial auto-SMS template from Settings.</p>
        <p>Calendar: Team View is the default tab and sits first, followed by "Raff's Calendly" (named after the signed-in user), Setter View, Closer View, and Unbooked. Unbooked collects direct bookings that need confirmation; a demo booked today that's still unconfirmed shows a fire glow.</p>
        <p>Tasks and Inbox are separate sidebar items. Tasks shows Overdue (red) at the top, Due Today, and Upcoming; complete a task inline.</p>
        <p>Top-right notifications are the Apple-style claim stack — three kinds only: New Lead, New Offer Opt-In, and New Direct Booking (plus the 30-min first-dial SMS behaviour on the Power Dialer). There's no dial-count milestone, confetti, or team broadcast in this build. The side chat sits on a button at the bottom right.</p>
        <p>Signed out after 10 minutes with no activity (clicks, keypresses or tab changes; an open dialer or a call never counts as idle). Sign in with your @licenseandscale.com email and password; an admin creates accounts. The Apple and Google buttons aren't connected yet.</p>
        <p>Press / to jump to search.</p>
      </div>
    </div>
  );
}
