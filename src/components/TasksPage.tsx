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

type ColumnKey = "today" | "thisWeek" | "later";

function bucket(due: number, todayEnd: number, weekEnd: number): ColumnKey {
  // Overdue + anything due before end-of-today → Due Today column.
  if (due < todayEnd) return "today";
  if (due < weekEnd) return "thisWeek";
  return "later";
}

export function TasksPage() {
  const { state, completeTask } = useCrm();
  const me = state.session.signedInAs ?? CURRENT_USER;
  const now = new Date();
  const todayStart = startOfEtToday(now);
  const todayEnd = endOfEtToday(now);
  const weekEnd = todayStart + 7 * 24 * 3600_000;

  const groups = useMemo(() => {
    const mine = state.tasks.filter((t) => !t.completed && t.assignee === me);
    const today: Task[] = [];
    const thisWeek: Task[] = [];
    const later: Task[] = [];
    for (const task of mine) {
      const due = new Date(task.dueAt).getTime();
      const b = bucket(due, todayEnd, weekEnd);
      if (b === "today") today.push(task);
      else if (b === "thisWeek") thisWeek.push(task);
      else later.push(task);
    }
    const sort = (arr: Task[]) =>
      arr.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
    sort(today);
    sort(thisWeek);
    sort(later);
    return { today, thisWeek, later };
  }, [me, state.tasks, todayStart, todayEnd, weekEnd]);

  const total = groups.today.length + groups.thisWeek.length + groups.later.length;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Tasks" meta={String(total)} />
      <div className="thin-scroll min-h-0 flex-1 overflow-auto p-6">
        {/* Three-column scheduler Raff asked for on 17 Dec: Due Today (any
            overdue fold into this column at the top), Due This Week (next
            7 days), Due Over 7 Days. */}
        <div className="grid gap-4 lg:grid-cols-3">
          <TaskColumn
            title="Due Today"
            tone="today"
            icon={<Clock size={14} />}
            tasks={groups.today}
            todayStart={todayStart}
            state={state}
            onComplete={completeTask}
          />
          <TaskColumn
            title="Due This Week"
            tone="week"
            icon={<CalendarDays size={14} />}
            tasks={groups.thisWeek}
            todayStart={todayStart}
            state={state}
            onComplete={completeTask}
          />
          <TaskColumn
            title="Due Over 7 Days"
            tone="later"
            icon={<CalendarDays size={14} />}
            tasks={groups.later}
            todayStart={todayStart}
            state={state}
            onComplete={completeTask}
          />
        </div>
        {total === 0 && (
          <p className="mx-auto mt-6 max-w-3xl rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-slate-400">
            No open tasks for {me}. Add one from any lead.
          </p>
        )}
      </div>
    </div>
  );
}

type ColumnTone = "today" | "week" | "later";

function TaskColumn({
  title,
  tone,
  icon,
  tasks,
  state,
  todayStart,
  onComplete,
}: {
  title: string;
  tone: ColumnTone;
  icon: React.ReactNode;
  tasks: Task[];
  state: ReturnType<typeof useCrm>["state"];
  todayStart: number;
  onComplete: (id: string) => void;
}) {
  const headerCls =
    tone === "today"
      ? "text-emerald-300"
      : tone === "week"
        ? "text-sky-300"
        : "text-slate-300";
  return (
    <section className="flex min-h-[200px] flex-col gap-2 rounded-2xl border border-white/8 bg-white/[0.02] p-3">
      <h2 className={`flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.12em] ${headerCls}`}>
        {icon}
        <span>{title}</span>
        <span className="text-slate-500">· {tasks.length}</span>
      </h2>
      <ul className="flex flex-1 flex-col gap-2">
        {tasks.length === 0 ? (
          <li className="rounded-xl border border-dashed border-white/10 p-3 text-center text-[12px] text-slate-500">
            Nothing here.
          </li>
        ) : (
          tasks.map((task) => {
            const lead = state.leads.find((l) => l.id === task.leadId);
            const due = new Date(task.dueAt);
            const isOverdue = tone === "today" && due.getTime() < todayStart;
            return (
              <li
                key={task.id}
                className={`glass-pane flex items-start gap-3 rounded-xl px-3 py-2.5 ${
                  isOverdue ? "ring-1 ring-rose-400/40" : ""
                }`}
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
                  <p className="truncate text-[13.5px] font-medium text-white">{task.text}</p>
                  <p className="text-[11.5px] text-slate-400">
                    {lead ? (
                      <Link to={`/leads/${lead.id}?list=leads`} className="text-sky-300 hover:underline">
                        {lead.name}
                      </Link>
                    ) : (
                      "Unlinked"
                    )}
                    <span
                      className={`ml-2 tabular-nums ${
                        isOverdue ? "text-rose-300" : "text-slate-500"
                      }`}
                    >
                      · Due {formatDayYear(task.dueAt)} · {formatTime(due.toISOString())}
                    </span>
                  </p>
                </div>
                <Avatar name={task.assignee} size={22} />
              </li>
            );
          })
        )}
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

void CheckCircle2;
