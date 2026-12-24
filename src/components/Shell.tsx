import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, type NavLinkProps } from "react-router-dom";
import {
  isNavigationLocked,
  reportBlockedNavigation,
  useLockAwareNavigate,
} from "../lib/navigationLock";
import {
  BarChart3,
  BookUser,
  CalendarRange,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Inbox,
  Lock,
  LogOut,
  PhoneCall,
  Search,
  Settings,
  Users,
} from "lucide-react";
import { myDueOrOverdueCount } from "./TasksPage";
import { useActiveSession } from "../hooks/useActiveSession";
import { GROUPS, SMART_VIEWS, unreadCount, viewCount, type DotKind, type ViewGroup } from "../lib/views";
import { useCrm } from "../state/CrmContext";
import type { SyncStatus } from "../lib/crmSync";
import { Avatar, Menu, MenuItem, StatusDot, useDismiss } from "./ui";
import { Notifications } from "./Notifications";
import { ClaimBadge } from "./ClaimBadge";
import { isAdminName } from "../lib/team";
import { useTeam } from "../state/TeamContext";
import { TopTicker } from "./TopTicker";
import { EndShiftFirst, ShiftBar, ShiftHost } from "./ShiftHost";
import { blockedByShift } from "../lib/shiftStore";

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

/** Click handler that blocks navigation while the dialer nav-lock is active
 *  and nudges the attention banner on the lead page. Use this on every
 *  sidebar Link / NavLink / search result inside the Shell. */
function guardNav(event: React.MouseEvent<HTMLAnchorElement>) {
  if (!isNavigationLocked()) return;
  event.preventDefault();
  event.stopPropagation();
  reportBlockedNavigation();
}

type GuardedNavLinkProps = Omit<NavLinkProps, "onClick">;
function GuardedNavLink(props: GuardedNavLinkProps) {
  return <NavLink {...props} onClick={guardNav} />;
}

export function Shell() {
  const { state, toast, syncStatus, syncError } = useCrm();
  const { pathname, search } = useLocation();
  // Force a re-render every second so urgent counters (sidebar badge) stay live.
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((v) => (v + 1) % 1000), 1000);
    return () => window.clearInterval(t);
  }, []);
  const params = new URLSearchParams(search);
  const list = pathname.startsWith("/leads/") ? params.get("list") || "leads" : "";
  const active =
    list ||
    (pathname.startsWith("/views/") ? `view:${pathname.split("/")[2] ?? ""}` : "") ||
    (pathname === "/dialer"
      ? "dialer"
      : pathname === "/calendar"
        ? "calendar"
        : pathname === "/tasks"
          ? "tasks"
          : pathname === "/inbox"
            ? "inbox"
            : pathname === "/leads"
              ? "leads"
              : pathname === "/contacts"
                ? "contacts"
                : pathname === "/reports"
                  ? "reports"
                  : pathname === "/claims"
                  ? "claims"
                  : pathname === "/settings"
                    ? "settings"
                    : pathname === "/help"
                      ? "help"
                      : pathname === "/views"
                        ? "views"
                        : "");

  const unread = unreadCount(state);
  const me = state.session.signedInAs ?? "";
  // All Claims is for admins (Raff's QC view, [@7:51]).
  const isAdmin = isAdminName(useTeam().members, me);
  const taskCount = myDueOrOverdueCount(state, me);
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
          <DialerSideLink active={active === "dialer"} />

          <SideLink to="/calendar" active={active === "calendar"} icon={<CalendarRange size={16} />} label="Calendar" />
          <SideLink to="/tasks" active={active === "tasks"} icon={<CheckSquare size={16} />} label="Tasks" badge={taskCount} />
          <SideLink to="/inbox" active={active === "inbox"} icon={<Inbox size={16} />} label="Inbox" badge={unread} />
          <SideLink to="/leads" active={active === "leads"} icon={<Users size={16} />} label="Leads" />
          <SideLink to="/contacts" active={active === "contacts"} icon={<BookUser size={16} />} label="Contacts" />
          <div className="my-2 border-t border-white/10" />
          <SideLink to="/reports" active={active === "reports"} icon={<BarChart3 size={16} />} label="Reports" />
          {isAdmin && <SideLink to="/claims" active={active === "claims"} icon={<Lock size={16} />} label="All Claims" />}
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
                </button>
                {!isCollapsed &&
                  views.map((view) => {
                    const n = viewCount(view, state, undefined, me);
                    return (
                      <Link
                        key={view.id}
                        to={`/views/${view.id}`}
                        title={view.name}
                        onClick={guardNav}
                        className={navClass(active === `view:${view.id}`)}
                      >
                        <StatusDot kind={view.dot as DotKind} />
                        <span className="min-w-0 flex-1 truncate">{view.name}</span>
                        {n > 0 && (
                          <span
                            className={`ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                              view.badgeTone === "red"
                                ? "bg-red-500/90 text-white shadow-[0_0_8px_rgba(239,68,68,0.5)]"
                                : "bg-white/[0.08] text-slate-300"
                            }`}
                          >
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
          <Link to="/views" onClick={guardNav} className={navClass(active === "views")}>
            Show all
          </Link>
        </div>
        <div className="border-t border-white/10 px-2 py-2">
          <SideLink to="/settings" active={active === "settings"} icon={<Settings size={16} />} label="Settings" />
          <SideLink to="/help" active={active === "help"} icon={<CircleHelp size={16} />} label="Help" />
          <UserMenu />
          <SyncNote status={syncStatus} error={syncError} />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <TopBar />
        <ShiftBar />
        <main className="glass-pane relative min-h-0 flex-1 overflow-hidden rounded-3xl">
          <Outlet />
          <ShiftHost />
        </main>
      </div>
      <Notifications />
      <EndShiftFirst />
      {toast && (
        <div className="glass-pane fixed right-3 top-3 z-[60] rounded-full px-3 py-1.5 text-[12px] text-white shadow-lg">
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
    <GuardedNavLink to={to} className={navClass(active)}>
      <span className="opacity-90">{icon}</span>
      <span className="truncate">{label}</span>
      {badge ? (
        <span className="ml-auto rounded-full bg-blue-500 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">{badge}</span>
      ) : null}
    </GuardedNavLink>
  );
}

/**
 * Power Dialer side link. ALWAYS routes to /dialer, which opens directly
 * onto the Parallel Multi-Line Power Dialer (Dec 2026 rebuild) — even when
 * a single-line DialerBar session is live on some lead page. A live
 * single-line session still shows a small emerald badge with the current
 * position so the setter can see the DialerBar is running, but the click
 * target stays the parallel dialer so the Queue + 3-4 live lines are one
 * click away.
 */
function DialerSideLink({ active }: { active: boolean }) {
  const session = useActiveSession();
  const activeLead = session?.leadIds[session.index];
  const inSession = Boolean(session && activeLead);
  const activeStyle = active || inSession;
  const indexLabel = session ? `${session.index + 1} / ${session.leadIds.length}` : null;
  return (
    <GuardedNavLink to="/dialer" className={navClass(activeStyle)} title="Open the Power Dialer">
      <span className="opacity-90"><PhoneCall size={16} /></span>
      <span className="truncate">Power Dialer</span>
      {inSession && (
        <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-500/25 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-emerald-100">
          <span className="h-1 w-1 animate-pulse rounded-full bg-emerald-300" />
          {indexLabel}
        </span>
      )}
    </GuardedNavLink>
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
        placement="bottom-stretch"
        menu={
          <div className="px-3 py-2 text-[13px] text-slate-700">
            <div className="font-medium">License & Scale</div>
            <div className="text-[12px] text-slate-500">Only organization on this account</div>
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

/** Whether the team database has this browser's changes. */
function SyncNote({ status, error }: { status: SyncStatus; error: string | null }) {
  if (status === "idle") return null;
  const text =
    status === "loading"
      ? "Loading the CRM…"
      : status === "saving"
        ? "Saving…"
        : status === "error"
          ? "Not saved yet · retrying"
          : "All changes saved";
  return (
    <p
      role="status"
      title={status === "error" && error ? `Couldn't reach the CRM database: ${error}` : undefined}
      className={`px-2 pt-2 text-[10px] tracking-wide ${status === "error" ? "text-amber-300" : "text-white/30"}`}
    >
      {text}
    </p>
  );
}

function UserMenu() {
  const { state, signOut, inactive } = useCrm();
  const [open, setOpen] = useState(false);
  const navigate = useLockAwareNavigate();
  const name = state.session.signedInAs ?? "";
  const email = state.session.email ?? `${name.split(" ")[0]?.toLowerCase()}@licenseandscale.com`;
  return (
    <Menu
      open={open}
      onClose={() => setOpen(false)}
      className="w-full"
      placement="top-start"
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
              // Signing out removes the dialer frame, which would end a
              // running shift or a live call: refused until it's over.
              if (blockedByShift("sign-out")) return;
              if (isNavigationLocked()) {
                reportBlockedNavigation();
                return;
              }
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
        {inactive && <span role="status" className="shrink-0 text-[10.5px] text-amber-300">Inactive</span>}
        <ChevronDown size={14} className="text-slate-400" />
      </button>
    </Menu>
  );
}

function TopBar() {
  const { state } = useCrm();
  const navigate = useLockAwareNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  // Results close on Escape or a click anywhere outside the search box.
  const searchBoxRef = useDismiss(open, () => setOpen(false));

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

  // Keep the ticker exactly the same height as the search input: measure the
  // input's rendered height and expose it as the --toolbar-h CSS variable on
  // the <header>. The ticker (next sibling) reads the same variable, so the
  // two glass pills line up on the pixel.
  useLayoutEffect(() => {
    const header = headerRef.current;
    const input = searchInputRef.current;
    if (!header || !input) return;
    const sync = () => {
      // getBoundingClientRect returns sub-pixel height; offsetHeight rounds
      // to an integer and can cause a 0.5px vertical mismatch with the
      // ticker.
      const h = input.getBoundingClientRect().height;
      if (h > 0) header.style.setProperty("--toolbar-h", `${h}px`);
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(sync);
    ro.observe(input);
    return () => ro.disconnect();
  }, []);

  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D+/g, "");
  const contactsByLead = useMemo(() => {
    const map = new Map<string, typeof state.contacts>();
    for (const c of state.contacts) {
      const arr = map.get(c.leadId) ?? [];
      arr.push(c);
      map.set(c.leadId, arr);
    }
    return map;
  }, [state.contacts]);
  const leadHits = useMemo(() => {
    if (!q) return [];
    return state.leads
      .filter((lead) => {
        const text = `${lead.name} ${lead.owner} ${lead.setter} ${lead.closer} ${lead.source} ${lead.serviceInterested} ${lead.campaignName}`.toLowerCase();
        if (text.includes(q)) return true;
        const contacts = contactsByLead.get(lead.id) ?? [];
        for (const c of contacts) {
          const cText = `${c.name} ${c.email}`.toLowerCase();
          if (cText.includes(q)) return true;
          if (digits.length >= 3 && c.phone.replace(/\D+/g, "").includes(digits)) return true;
        }
        return false;
      })
      .slice(0, 6);
  }, [q, digits, state.leads, contactsByLead]);
  const contactHits = useMemo(() => {
    if (!q) return [];
    return state.contacts
      .filter((contact) => {
        const text = `${contact.name} ${contact.email}`.toLowerCase();
        if (text.includes(q)) return true;
        if (digits.length >= 3 && contact.phone.replace(/\D+/g, "").includes(digits)) return true;
        return false;
      })
      .slice(0, 4);
  }, [q, digits, state.contacts]);

  function openLead(id: string) {
    setOpen(false);
    setQuery("");
    navigate(`/leads/${id}?list=leads`);
  }

  return (
    <header ref={headerRef} className="glass-pane relative z-30 flex h-[72px] shrink-0 items-center gap-3 rounded-3xl px-4">
      <form
        className="relative w-[320px] shrink-0"
        onSubmit={(event) => {
          event.preventDefault();
          const first = leadHits[0]?.id ?? contactHits[0]?.leadId;
          if (first) openLead(first);
        }}
      >
        <div ref={searchBoxRef} className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            id="global-search"
            ref={searchInputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            placeholder="Search Name, Number or Email"
            aria-label="Search leads and contacts"
            className="w-full rounded-full border border-transparent bg-[#2c2c2e] py-2.5 pl-11 pr-12 text-[15px] text-[#f5f5f7] outline-none placeholder:text-white/30 focus:border-[#0a84ff]"
          />
          <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-white/10 bg-[#3a3a3c] px-1.5 py-0.5 text-[12px] text-white/50">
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
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium">{lead.name}</span>
                      <ClaimBadge lead={lead} me={state.session.signedInAs ?? ""} othersOnly compact />
                    </span>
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
      <TopTicker />
    </header>
  );
}
