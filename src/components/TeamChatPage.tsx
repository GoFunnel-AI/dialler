import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Hash, Send } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { formatDayYear, formatRowWhen, formatTime, partsET } from "../lib/format";
import { CURRENT_USER } from "../data/seed";
import { Avatar, PageHeader } from "./ui";
import type { Conversation } from "../types";

function sameETDay(a: string, b: string): boolean {
  const pa = partsET(new Date(a));
  const pb = partsET(new Date(b));
  return pa.y === pb.y && pa.m === pb.m && pa.d === pb.d;
}

function sortConversations(convos: Conversation[]): { channels: Conversation[]; dms: Conversation[] } {
  const channels = convos.filter((c) => c.kind === "channel");
  const dms = convos.filter((c) => c.kind === "dm").sort((a, b) => a.name.localeCompare(b.name));
  return { channels, dms };
}

export function TeamChatPage() {
  const { state, postChat } = useCrm();
  const { conversationId } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();
  const { channels, dms } = useMemo(() => sortConversations(state.conversations), [state.conversations]);
  const activeId = conversationId ?? channels[0]?.id ?? "chan-general";
  const active = state.conversations.find((c) => c.id === activeId) ?? channels[0] ?? null;
  const me = state.session.signedInAs ?? CURRENT_USER;

  const messages = useMemo(
    () =>
      state.chat
        .filter((m) => (m.conversationId ?? "chan-general") === activeId)
        .sort((a, b) => +new Date(a.at) - +new Date(b.at)),
    [state.chat, activeId],
  );

  const lastPerConvo = useMemo(() => {
    const map = new Map<string, string>();
    for (const msg of state.chat) {
      const cid = msg.conversationId ?? "chan-general";
      const prev = map.get(cid);
      if (!prev || new Date(msg.at).getTime() > new Date(prev).getTime()) map.set(cid, msg.at);
    }
    return map;
  }, [state.chat]);

  const [draft, setDraft] = useState("");
  const scrollerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, activeId]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    postChat(draft, activeId);
    setDraft("");
  }

  if (!active) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="Team Chat" />
        <p className="px-6 py-6 text-slate-400">No conversations.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Team Chat" meta="Example · Local only" />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="thin-scroll flex w-[240px] shrink-0 flex-col overflow-y-auto border-r border-white/10 bg-black/20">
          <Section title="Channels">
            {channels.map((c) => (
              <ConversationRow
                key={c.id}
                convo={c}
                active={c.id === activeId}
                lastAt={lastPerConvo.get(c.id)}
                onClick={() => navigate(`/chat/${c.id}`)}
              />
            ))}
          </Section>
          <Section title="Direct Messages">
            {dms.map((c) => (
              <ConversationRow
                key={c.id}
                convo={c}
                active={c.id === activeId}
                lastAt={lastPerConvo.get(c.id)}
                onClick={() => navigate(`/chat/${c.id}`)}
              />
            ))}
          </Section>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-3 border-b border-white/10 px-6 py-3">
            {active.kind === "channel" ? (
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.08] text-slate-200">
                <Hash size={16} />
              </span>
            ) : (
              <Avatar name={active.name} size={32} />
            )}
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold text-white">{active.name}</h2>
              {active.description && (
                <p className="truncate text-[12px] text-slate-500">{active.description}</p>
              )}
              {active.kind === "dm" && (
                <p className="truncate text-[12px] text-slate-500">Direct message with {active.name}</p>
              )}
            </div>
          </header>

          <div ref={scrollerRef} className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 py-4">
            {messages.length === 0 ? (
              <p className="text-[13px] text-slate-500">Nothing here yet. Send the first message below.</p>
            ) : (
              <ul className="space-y-3">
                {messages.map((msg, i) => {
                  const prev = messages[i - 1];
                  const showDay = !prev || !sameETDay(prev.at, msg.at);
                  const sameAuthor = prev && prev.user === msg.user && !showDay && (new Date(msg.at).getTime() - new Date(prev.at).getTime()) < 5 * 60_000;
                  return (
                    <li key={msg.id}>
                      {showDay && (
                        <div className="my-3 flex items-center gap-2 text-[11px] uppercase tracking-wide text-slate-500">
                          <span className="h-px flex-1 bg-white/[0.06]" />
                          <span>{formatDayYear(msg.at)}</span>
                          <span className="h-px flex-1 bg-white/[0.06]" />
                        </div>
                      )}
                      <div className="flex items-start gap-3">
                        <div className="w-8 shrink-0">
                          {!sameAuthor && <Avatar name={msg.user} size={32} />}
                        </div>
                        <div className="min-w-0 flex-1">
                          {!sameAuthor && (
                            <div className="flex items-baseline gap-2">
                              <span className="text-[13px] font-semibold text-white">{msg.user}</span>
                              <span className="text-[11px] text-slate-500">{formatTime(msg.at)} ET</span>
                            </div>
                          )}
                          <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-200">
                            {msg.body}
                          </p>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <form onSubmit={onSubmit} className="border-t border-white/10 px-6 py-3">
            <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2 focus-within:border-[#0a84ff]">
              <Avatar name={me} size={24} />
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={`Message ${active.kind === "channel" ? active.name : active.name}`}
                aria-label={`Message ${active.name}`}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-slate-500"
              />
              <button
                type="submit"
                aria-label="Send"
                disabled={!draft.trim()}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0a84ff] text-white transition hover:bg-[#409cff] disabled:bg-white/[0.08] disabled:text-slate-500"
              >
                <Send size={14} />
              </button>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Example data. Sending stays local to this browser; nothing leaves the app.</p>
          </form>
        </section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="pb-2 pt-3">
      <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
        {title}
      </div>
      {children}
    </div>
  );
}

function ConversationRow({
  convo,
  active,
  lastAt,
  onClick,
}: {
  convo: Conversation;
  active: boolean;
  lastAt?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] transition ${
        active ? "bg-white/[0.1] text-white" : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
      }`}
    >
      {convo.kind === "channel" ? (
        <Hash size={14} className="text-slate-400" />
      ) : (
        <Avatar name={convo.name} size={22} />
      )}
      <span className="min-w-0 flex-1 truncate">{convo.name}</span>
      {lastAt && (
        <span className="text-[10px] tabular-nums text-slate-500">{formatRowWhen(lastAt)}</span>
      )}
    </button>
  );
}
