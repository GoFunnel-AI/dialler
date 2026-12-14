import { useEffect, useRef, useState, type FormEvent } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { formatRowWhen } from "../lib/format";
import { Avatar } from "./ui";

/** A single team-wide side chat, local to this browser. */
export function ChatPanel() {
  const { state, postChat } = useCrm();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, state.chat.length]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    postChat(draft);
    setDraft("");
  }

  const latest = state.chat.slice(-25);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Team chat"
        className="pill-button fixed bottom-16 right-6 z-30 flex h-11 w-11 items-center justify-center rounded-full text-white"
      >
        <MessageCircle size={18} />
      </button>
      {open && (
        <section className="glass-pane fixed bottom-32 right-6 z-30 flex h-[420px] w-[320px] flex-col rounded-3xl p-3">
          <header className="flex items-center justify-between px-1 pb-2">
            <h3 className="text-[13px] font-semibold">Team chat</h3>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X size={14} />
            </button>
          </header>
          <div ref={scrollerRef} className="thin-scroll min-h-0 flex-1 overflow-auto px-1">
            {latest.length === 0 && <p className="text-[12px] text-slate-500">Nothing here yet.</p>}
            <ul className="grid gap-2">
              {latest.map((message) => (
                <li key={message.id} className="flex items-start gap-2 text-[12px]">
                  <Avatar name={message.user} size={22} />
                  <div className="min-w-0 flex-1">
                    <p>
                      <span className="font-semibold text-white">{message.user}</span>{" "}
                      <span className="text-slate-500">· {formatRowWhen(message.at)}</span>
                    </p>
                    <p className="text-slate-300">{message.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <form onSubmit={onSubmit} className="mt-2 flex gap-2">
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Say something"
              className="flex-1 rounded-full border border-white/10 bg-white/[0.08] px-3 py-1.5 text-[12px] text-white outline-none focus:border-[#0a84ff]"
            />
            <button
              type="submit"
              aria-label="Send"
              className="rounded-full bg-[#0a84ff] px-3 text-white hover:bg-[#409cff]"
            >
              <Send size={14} />
            </button>
          </form>
        </section>
      )}
    </>
  );
}
