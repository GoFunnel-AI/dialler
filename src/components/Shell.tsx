import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  BarChart3,
  BookUser,
  Calendar,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  CircleHelp,
  GitBranch,
  Hammer,
  Inbox,
  LogOut,
  MessagesSquare,
  Search,
  Settings,
  Users,
} from "lucide-react";
import { CURRENT_USER } from "../data/seed";
import { formatRowWhen } from "../lib/format";
import { GROUPS, SMART_VIEWS, unreadCount, viewCount, type DotKind, type ViewGroup } from "../lib/views";
import { useCrm } from "../state/CrmContext";
import { Avatar, Menu, MenuItem, StatusDot } from "./ui";
import { Notifications } from "./Notifications";
import { ChatPanel } from "./ChatPanel";

function BrandMark() {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-800 text-[11px] font-bold tracking-tight text-white" aria-hidden>
      LS
    </span>
  );
}

function navClass(active: boolean) {
  return `flex items-center gap-2.5 rounded-md px-2 py-1.5 ${
    active ? "bg-[#3a3a3c] text-white" : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
  }`;
}

export function Shell() {
  const { state, toast, reset } = useCrm();
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const list = pathname.startsWith("/leads/") ? params.get("list") || "leads" : "";
  const active =
    list ||
    (pathname.startsWith("/views/") ? `view:${pathname.split("/")[2] ?? ""}` : "") ||
    (pathname === "/dialer"
      ? "dialer"
      : pathname === "/calendar"
        ? "calendar"
        : pathname === "/inbox"
          ? "inbox"
          : pathname === "/leads"
            ? "leads"
            : pathname === "/opportunities"
              ? "opportunities"
              : pathname === "/contacts"
                ? "contacts"
                : pathname === "/activities"
                  ? "activities"
                  : pathname === "/conversations"
                    ? "conversations"
                    : pathname === "/workflows"
                      ? "workflows"
                      : pathname === "/reports"
                        ? "reports"
                        : pathname === "/settings"
                          ? "settings"
                          : pathname === "/help"
                            ? "help"
                            : pathname === "/views"
                              ? "views"
                              : "");

  const unread = unreadCount(state);
  const me = state.session.signedInAs ?? CURRENT_USER;
  const [pinQuery, setPinQuery] = useState("");
  const [pinSearch, setPinSearch] = useState(false);
  const COLLAPSED_KEY = "ls-sidebar-collapsed-groups";
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    try {
      const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(COLLAPSED_KEY);
      if (!raw) return {};
      return JSON.parse(raw) as Record<string, boolean>;
    } catch {
      return {};
    }
  });
  useEffect(() => {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed));
  }, [collapsed]);
  function toggleGroup(id: ViewGroup) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }
  const query = pinQuery.trim().toLowerCase();
  const viewsByGroup = useMemo(() => {
    const map = new Map<ViewGroup, (typeof SMART_VIEWS)[number][]>();
    for (const g of GROUPS) map.set(g.id, []);
    for (const view of SMART_VIEWS) {
      if (query && !view.name.toLowerCase().includes(query)) continue;
      map.get(view.group)?.push(view);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  return (
    <div className="flex h-screen gap-3 overflow-hidden p-3 text-[13px] text-[#f5f5f7]">
      <aside className="glass-pane flex h-full w-[248px] shrink-0 flex-col overflow-hidden rounded-3xl text-[13px]">
        <OrgSwitcher />
        <nav className="px-2 pt-1" aria-label="Main">
          <SideLink to="/dialer" active={active === "dialer"} icon={<Hammer size={16} />} label="Whakamole" />
          <SideLink to="/calendar" active={active === "calendar"} icon={<CalendarRange size={16} />} label="Calendar" />
          <SideLink to="/inbox" active={active === "inbox"} icon={<Inbox size={16} />} label="My Responses" badge={unread} />
          <SideLink to="/opportunities" active={active === "opportunities"} icon={<CircleDollarSign size={16} />} label="Opportunities" />
          <SideLink to="/leads" active={active === "leads"} icon={<Users size={16} />} label="Leads" />
          <SideLink to="/contacts" active={active === "contacts"} icon={<BookUser size={16} />} label="Contacts" />
          <SideLink to="/activities" active={active === "activities"} icon={<Activity size={16} />} label="Activities" />
          <SideLink to="/conversations" active={active === "conversations"} icon={<MessagesSquare size={16} />} label="Conversations" />
          <div className="my-2 border-t border-white/10" />
          <SideLink to="/workflows" active={active === "workflows"} icon={<GitBranch size={16} />} label="Workflows" />
          <SideLink to="/reports" active={active === "reports"} icon={<BarChart3 size={16} />} label="Reports" />
        </nav>
        <div className="mt-3 flex items-center justify-between px-3">
          <span className="text-[10px] font-semibold tracking-[0.14em] text-slate-500">SMART LISTS</span>
          <button
            type="button"
            aria-label="Filter smart views"
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            onClick={() => setPinSearch((v) => !v)}
          >
            <Search size={13} />
          </button>
        </div>
        {pinSearch && (
          <input
            autoFocus
            value={pinQuery}
            onChange={(event) => setPinQuery(event.target.value)}
            placeholder="Filter views"
            className="mx-2 mb-1 rounded-md border border-white/10 bg-white/10 px-2 py-1 text-[12px] text-white outline-none placeholder:text-slate-500"
          />
        )}
        <div className="sidebar-scroll min-h-0 flex-1 overflow-auto px-2 pb-2">
          {GROUPS.map((group) => {
            const views = viewsByGroup.get(group.id) ?? [];
            if (views.length === 0) return null;
            const isCollapsed = !!collapsed[group.id];
            const groupCount = views.reduce((n, v) => n + viewCount(v, state, undefined, me), 0);
            return (
              <div key={group.id} className="mt-2 first:mt-1">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={!isCollapsed}
                  className="flex w-full items-center gap-1 rounded-md px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 hover:text-white"
                >
                  {isCollapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                  <span className="flex-1 truncate">{group.label}</span>
                  {groupCount > 0 && (
                    <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                      {groupCount}
                    </span>
                  )}
                </button>
                {!isCollapsed &&
                  views.map((view) => {
                    const n = viewCount(view, state, undefined, me);
                    return (
                      <Link
                        key={view.id}
                        to={`/views/${view.id}`}
                        title={view.name}
                        className={navClass(active === `view:${view.id}`)}
                      >
                        <StatusDot kind={view.dot as DotKind} />
                        <span className="min-w-0 flex-1 truncate">{view.name}</span>
                        {n > 0 && (
                          <span className="ml-auto rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                            {n}
                          </span>
                        )}
                      </Link>
                    );
                  })}
              </div>
            );
          })}
          {query && [...viewsByGroup.values()].every((v) => v.length === 0) && (
            <p className="px-2 py-2 text-[12px] text-slate-500">No views match.</p>
          )}
        </div>
        <div className="px-2 pb-1">
          <Link to="/views" className={navClass(active === "views")}>
            Show all
          </Link>
        </div>
        <div className="border-t border-white/10 px-2 py-2">
          <SideLink to="/settings" active={active === "settings"} icon={<Settings size={16} />} label="Settings" />
          <SideLink to="/help" active={active === "help"} icon={<CircleHelp size={16} />} label="Help" />
          <UserMenu onReset={reset} />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <TopBar />
        <main className="glass-pane relative min-h-0 flex-1 overflow-hidden rounded-3xl">
          <Outlet />
        </main>
      </div>
      <Notifications />
      <ChatPanel />
      {toast && (
        <div className="glass-pane fixed bottom-16 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-[13px] text-white">
          {toast}
        </div>
      )}
    </div>
  );
}

function SideLink({
  to,
  active,
  icon,
  label,
  badge,
}: {
  to: string;
  active: boolean;
  icon: ReactNode;
  label: string;
  badge?: number;
}) {
  return (
    <NavLink to={to} className={navClass(active)}>
      <span className="opacity-90">{icon}</span>
      <span className="truncate">{label}</span>
      {badge ? (
        <span className="ml-auto rounded-full bg-blue-500 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">{badge}</span>
      ) : null}
    </NavLink>
  );
}

function OrgSwitcher() {
  const [open, setOpen] = useState(false);
  return (
    <div className="px-2 py-3">
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        className="w-full"
        menuClassName="left-0 right-0 top-full mt-1"
        menu={
          <div className="px-3 py-2 text-[13px] text-slate-700">
            <div className="font-medium">License & Scale</div>
            <div className="text-[12px] text-slate-500">Only organization on this example account</div>
          </div>
        }
      >
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-white/5">
          <BrandMark />
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white">License & Scale</span>
          <ChevronDown size={14} className="text-slate-400" />
        </button>
      </Menu>
    </div>
  );
}

function UserMenu({ onReset }: { onReset: () => void }) {
  const { state, signOut } = useCrm();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const name = state.session.signedInAs ?? CURRENT_USER;
  const email = state.session.email ?? `${name.split(" ")[0]?.toLowerCase()}@licenseandscale.com`;
  return (
    <Menu
      open={open}
      onClose={() => setOpen(false)}
      className="w-full"
      menuClassName="bottom-full left-0 mb-1"
      menu={
        <>
          <div className="px-3 py-2">
            <div className="font-medium text-slate-900">{name}</div>
            <div className="text-[12px] text-slate-500">{email}</div>
          </div>
          <MenuItem
            onClick={() => {
              setOpen(false);
              navigate("/settings");
            }}
          >
            Settings
          </MenuItem>
          <MenuItem
            onClick={() => {
              setOpen(false);
              onReset();
            }}
          >
            Reset example data
          </MenuItem>
          <MenuItem
            onClick={() => {
              setOpen(false);
              signOut();
            }}
          >
            <span className="inline-flex items-center gap-2"><LogOut size={12} /> Sign out</span>
          </MenuItem>
        </>
      }
    >
      <button type="button" onClick={() => setOpen((v) => !v)} className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-white/5">
        <Avatar name={name} size={26} />
        <span className="min-w-0 flex-1 truncate font-medium text-white">{name}</span>
        <ChevronDown size={14} className="text-slate-400" />
      </button>
    </Menu>
  );
}

function TopBar() {
  const { state } = useCrm();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [cal, setCal] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        document.getElementById("global-search")?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const q = query.trim().toLowerCase();
  const leadHits = useMemo(() => {
    if (!q) return [];
    return state.leads
      .filter((lead) =>
        `${lead.name} ${lead.owner} ${lead.setter} ${lead.closer} ${lead.source} ${lead.serviceInterested} ${lead.campaignName}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 6);
  }, [q, state.leads]);
  const contactHits = useMemo(() => {
    if (!q) return [];
    return state.contacts.filter((contact) => `${contact.name} ${contact.email} ${contact.phone}`.toLowerCase().includes(q)).slice(0, 4);
  }, [q, state.contacts]);

  const meetings = state.activities
    .filter((activity) => activity.kind === "meeting" && new Date(activity.at).getTime() >= Date.now() - 3600_000)
    .sort((a, b) => +new Date(a.at) - +new Date(b.at))
    .slice(0, 5);
  const tasks = state.tasks
    .filter((task) => !task.completed)
    .sort((a, b) => +new Date(a.dueAt) - +new Date(b.dueAt))
    .slice(0, 5);

  function openLead(id: string) {
    setOpen(false);
    setQuery("");
    navigate(`/leads/${id}?list=leads`);
  }

  return (
    <header className="glass-pane relative flex h-14 shrink-0 items-center justify-end gap-2 rounded-3xl px-4">
      <form
        className="absolute left-1/2 w-[400px] -translate-x-1/2"
        onSubmit={(event) => {
          event.preventDefault();
          const first = leadHits[0]?.id ?? contactHits[0]?.leadId;
          if (first) openLead(first);
        }}
      >
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            id="global-search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            placeholder="Search"
            aria-label="Search leads and contacts"
            className="w-full rounded-full border border-transparent bg-[#2c2c2e] py-1.5 pl-9 pr-10 text-[13px] text-[#f5f5f7] outline-none placeholder:text-white/30 focus:border-[#0a84ff]"
          />
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-white/10 bg-[#3a3a3c] px-1.5 text-[11px] text-white/50">
            /
          </kbd>
          {open && q && (
            <div className="absolute left-0 right-0 top-full z-40 mt-2 overflow-hidden rounded-xl border border-white/10 bg-[#2c2c2e] text-left shadow-2xl">
              {leadHits.length === 0 && contactHits.length === 0 && <p className="px-3 py-3 text-slate-500">No matches.</p>}
              {leadHits.length > 0 && <p className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Leads</p>}
              {leadHits.map((lead) => (
                <button key={lead.id} type="button" onClick={() => openLead(lead.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50">
                  <Avatar name={lead.name} size={24} rounded="lg" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{lead.name}</span>
                    <span className="block truncate text-[12px] text-slate-500">
                      {lead.status} · {lead.owner}
                    </span>
                  </span>
                </button>
              ))}
              {contactHits.length > 0 && <p className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Contacts</p>}
              {contactHits.map((contact) => (
                <button key={contact.id} type="button" onClick={() => openLead(contact.leadId)} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50">
                  <Avatar name={contact.name} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{contact.name}</span>
                    <span className="block truncate text-[12px] text-slate-500">{contact.email}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </form>
      <span
        title="These records are example data, not a live CRM."
        className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        Example data
      </span>
      <Menu
        open={cal}
        onClose={() => setCal(false)}
        menuClassName="right-0 top-full mt-1 w-80"
        menu={
          <div className="max-h-96 overflow-auto py-1">
            <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Meetings · US Eastern</p>
            {meetings.length === 0 && <p className="px-3 py-1 text-slate-500">No upcoming meetings.</p>}
            {meetings.map((meeting) => {
              const lead = state.leads.find((item) => item.id === meeting.leadId);
              return (
                <button
                  key={meeting.id}
                  type="button"
                  className="block w-full px-3 py-1.5 text-left hover:bg-slate-50"
                  onClick={() => {
                    setCal(false);
                    navigate(`/leads/${meeting.leadId}?list=leads`);
                  }}
                >
                  <span className="block font-medium">{meeting.title || "Meeting"}</span>
                  <span className="block text-[12px] text-slate-500">
                    {lead?.name} · {formatRowWhen(meeting.at)}
                  </span>
                </button>
              );
            })}
            <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Open tasks</p>
            {tasks.length === 0 && <p className="px-3 py-1 text-slate-500">No open tasks.</p>}
            {tasks.map((task) => {
              const lead = state.leads.find((item) => item.id === task.leadId);
              return (
                <button
                  key={task.id}
                  type="button"
                  className="block w-full px-3 py-1.5 text-left hover:bg-slate-50"
                  onClick={() => {
                    setCal(false);
                    navigate(`/leads/${task.leadId}?list=leads`);
                  }}
                >
                  <span className="block font-medium">{task.text}</span>
                  <span className="block text-[12px] text-slate-500">
                    {lead?.name} · {formatRowWhen(task.dueAt)}
                  </span>
                </button>
              );
            })}
          </div>
        }
      >
        <button type="button" aria-label="Calendar" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setCal((v) => !v)}>
          <Calendar size={18} />
        </button>
      </Menu>
      <Link to="/help" aria-label="Help" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
        <CircleHelp size={18} />
      </Link>
    </header>
  );
}
