import { useMemo } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, CheckCircle2, Circle, Clock } from "lucide-react";
import { CURRENT_USER } from "../data/seed";
import { formatDayYear, formatTime } from "../lib/format";
import { useCrm } from "../state/CrmContext";
import { Avatar, PageHeader } from "./ui";
import type { Task } from "../types";

function startOfEtToday(now = new Date()): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const offset = now.getTime() - Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
  );
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) + offset;
}

function endOfEtToday(now = new Date()): number {
  return startOfEtToday(now) + 24 * 3600_000;
}

function bucket(due: number, todayStart: number, todayEnd: number): "overdue" | "today" | "upcoming" {
  if (due < todayStart) return "overdue";
  if (due < todayEnd) return "today";
  return "upcoming";
}

export function TasksPage() {
  const { state, completeTask } = useCrm();
  const me = state.session.signedInAs ?? CURRENT_USER;
  const now = new Date();
  const todayStart = startOfEtToday(now);
  const todayEnd = endOfEtToday(now);

  const groups = useMemo(() => {
    const mine = state.tasks.filter((t) => !t.completed && t.assignee === me);
    const overdue: Task[] = [];
    const today: Task[] = [];
    const upcoming: Task[] = [];
    for (const task of mine) {
      const due = new Date(task.dueAt).getTime();
      const b = bucket(due, todayStart, todayEnd);
      if (b === "overdue") overdue.push(task);
      else if (b === "today") today.push(task);
      else upcoming.push(task);
    }
    const sort = (arr: Task[]) =>
      arr.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
    sort(overdue);
    sort(today);
    sort(upcoming);
    return { overdue, today, upcoming };
  }, [me, state.tasks, todayEnd, todayStart]);

  const total = groups.overdue.length + groups.today.length + groups.upcoming.length;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Tasks" meta={String(total)} />
      <div className="thin-scroll min-h-0 flex-1 overflow-auto p-6">
        <div className="mx-auto max-w-3xl space-y-6">
          <TaskGroup
            title="Overdue"
            tone="overdue"
            icon={<Clock size={14} />}
            tasks={groups.overdue}
            state={state}
            onComplete={completeTask}
          />
          <TaskGroup
            title="Due today"
            tone="today"
            icon={<CalendarDays size={14} />}
            tasks={groups.today}
            state={state}
            onComplete={completeTask}
          />
          <TaskGroup
            title="Upcoming"
            tone="upcoming"
            icon={<CalendarDays size={14} />}
            tasks={groups.upcoming}
            state={state}
            onComplete={completeTask}
          />
          {total === 0 && (
            <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-slate-400">
              No open tasks for {me}. Add one from any lead.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function TaskGroup({
  title,
  tone,
  icon,
  tasks,
  state,
  onComplete,
}: {
  title: string;
  tone: "overdue" | "today" | "upcoming";
  icon: React.ReactNode;
  tasks: Task[];
  state: ReturnType<typeof useCrm>["state"];
  onComplete: (id: string) => void;
}) {
  if (tasks.length === 0) return null;
  const headerCls =
    tone === "overdue"
      ? "text-rose-300"
      : tone === "today"
        ? "text-emerald-300"
        : "text-slate-300";
  return (
    <section>
      <h2 className={`mb-2 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider ${headerCls}`}>
        {icon}
        <span>{title}</span>
        <span className="text-slate-500">· {tasks.length}</span>
      </h2>
      <ul className="space-y-2">
        {tasks.map((task) => {
          const lead = state.leads.find((l) => l.id === task.leadId);
          const due = new Date(task.dueAt);
          return (
            <li
              key={task.id}
              className={`glass-pane flex items-start gap-3 rounded-2xl px-4 py-3 ${tone === "overdue" ? "ring-1 ring-rose-400/40" : ""}`}
            >
              <button
                type="button"
                aria-label={`Complete task: ${task.text}`}
                onClick={() => onComplete(task.id)}
                className="mt-0.5 text-slate-400 hover:text-emerald-300"
              >
                <Circle size={18} />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium text-white">{task.text}</p>
                <p className="text-[12px] text-slate-400">
                  {lead ? (
                    <Link to={`/leads/${lead.id}?list=leads`} className="text-sky-300 hover:underline">
                      {lead.name}
                    </Link>
                  ) : (
                    "Unlinked"
                  )}
                  <span className={`ml-2 tabular-nums ${tone === "overdue" ? "text-rose-300" : "text-slate-500"}`}>
                    · Due {formatDayYear(task.dueAt)} · {formatTime(due.toISOString())}
                  </span>
                </p>
              </div>
              <Avatar name={task.assignee} size={22} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** For sidebar badge: open tasks for `me` that are due today or overdue. */
export function myDueOrOverdueCount(state: ReturnType<typeof useCrm>["state"], me: string, now = new Date()): number {
  const todayEnd = endOfEtToday(now);
  return state.tasks.filter(
    (t) => !t.completed && t.assignee === me && new Date(t.dueAt).getTime() < todayEnd,
  ).length;
}

// Silence unused checker when icon is not yet used in a tone branch.
void CheckCircle2;
