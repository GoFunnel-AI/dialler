import { useEffect, useRef, useState } from "react";
import { CalendarClock } from "lucide-react";
import type { Opportunity } from "../types";
import { bookedCallsForLead, callDate, callWhen, headlineCall, relativeDayET } from "../lib/bookedCalls";
import { formatTime } from "../lib/format";
import { localTimeString, tzForPhone } from "../lib/leadTz";
import { Menu, OppChip } from "./ui";

/**
 * The lead's booked call at the end of the lead page's action row: green while one is coming up,
 * orange once it has passed. Click for every call booked with the lead.
 * It reads the clock on each render; the lead page re-renders every 15s, so it turns by itself.
 */
export function CallBookedPill({
  leadId,
  closer,
  phone,
  opportunities,
}: {
  leadId: string;
  closer: string;
  phone?: string;
  opportunities: Opportunity[];
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // The list opens at the end of <body>: move focus into it so a keyboard can scroll it.
  // Next frame, because the menu stays hidden until it has been placed.
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => listRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const now = new Date();
  const calls = bookedCallsForLead(leadId, opportunities, now);
  const headline = headlineCall(calls);
  if (!headline) return null;
  const { call, label } = headline;
  const when = callWhen(call.at, now);
  const tz = tzForPhone(phone);
  const leadLocal = tz === "America/New_York" ? "" : ` (${localTimeString(tz, new Date(call.at))} for the lead)`;

  function close() {
    if (listRef.current?.contains(document.activeElement)) buttonRef.current?.focus({ preventScroll: true });
    setOpen(false);
  }

  return (
    <Menu
      open={open}
      onClose={close}
      placement="bottom-end"
      className="shrink-0"
      menu={
        <div
          ref={listRef}
          role="dialog"
          aria-label="Booked calls"
          tabIndex={-1}
          onKeyDown={(event) => {
            // Tab carries on from the pill, not from the end of the page.
            if (event.key === "Tab") close();
          }}
          className="w-80 max-w-[calc(100vw-16px)] px-3 py-1.5"
        >
          <div className="pb-1 text-[11px] font-semibold text-white/50">Booked calls</div>
          <ul>
            {calls.map((c) => {
              const day = relativeDayET(c.at, now);
              return (
                <li key={c.id} className="flex items-center gap-2.5 py-1.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${c.upcoming ? "bg-[#30d158]" : "bg-[#ff9f0a]"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px]">
                      {c.upcoming && <span className="sr-only">Upcoming: </span>}
                      {callDate(c.at, now)}, {formatTime(c.at)}
                    </span>
                    {(day || closer) && (
                      <span className="block truncate text-[12px] text-white/55">
                        {[day, closer && `with ${closer}`].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0">
                    <OppChip status={c.status} />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      }
    >
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={`${call.upcoming ? "Upcoming closer call" : label}: ${when}${leadLocal}`}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-xs font-medium ${
          call.upcoming
            ? "border-[#30d158]/50 bg-[#0b2413] hover:bg-[#10331b]"
            : "border-[#ff9f0a]/50 bg-[#2b1b06] hover:bg-[#3a250a]"
        }`}
      >
        {/* Colours sit on the spans: index.css makes every button inherit its text colour. */}
        <span className={`inline-flex items-center gap-1 ${call.upcoming ? "text-[#6fcf87]" : "text-[#e0a050]"}`}>
          <CalendarClock size={13} aria-hidden /> {label} ·
        </span>
        <span className={call.upcoming ? "text-[#d5fbdf]" : "text-[#ffe2b5]"}>{when}</span>
      </button>
    </Menu>
  );
}
