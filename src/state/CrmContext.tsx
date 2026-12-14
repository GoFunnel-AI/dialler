import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CURRENT_USER } from "../data/seed";
import { freshState, loadState, saveState } from "../lib/storage";
import type { Activity, CrmState, Lead, LeadStatus, Opportunity, Task } from "../types";

interface CrmApi {
  state: CrmState;
  toast: string | null;
  highlightId: string | null;
  flash: (message: string) => void;
  updateLead: (id: string, patch: Partial<Lead>) => void;
  setStatus: (id: string, status: LeadStatus) => void;
  addActivity: (activity: Omit<Activity, "id">) => string;
  addTask: (task: Omit<Task, "id" | "completed" | "completedAt">) => void;
  completeTask: (id: string) => void;
  addOpportunity: (opp: Omit<Opportunity, "id">) => void;
  updateOpportunity: (id: string, patch: Partial<Opportunity>) => void;
  addFile: (leadId: string, name: string) => void;
  reset: () => void;
}

const CrmContext = createContext<CrmApi | null>(null);

function nid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function CrmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CrmState>(() => loadState());
  const [toast, setToast] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  useEffect(() => {
    saveState(state);
  }, [state]);

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2400);
  }, []);

  const mark = useCallback((id: string) => {
    setHighlightId(id);
    window.setTimeout(() => setHighlightId((current) => (current === id ? null : current)), 2400);
  }, []);

  const updateLead = useCallback((id: string, patch: Partial<Lead>) => {
    setState((current) => ({
      ...current,
      leads: current.leads.map((lead) => (lead.id === id ? { ...lead, ...patch } : lead)),
    }));
  }, []);

  const addActivity = useCallback(
    (activity: Omit<Activity, "id">) => {
      const id = nid("act");
      setState((current) => ({ ...current, activities: [{ ...activity, id }, ...current.activities] }));
      mark(id);
      return id;
    },
    [mark],
  );

  const setStatus = useCallback(
    (id: string, status: LeadStatus) => {
      const lead = state.leads.find((item) => item.id === id);
      if (!lead || lead.status === status) return;
      const contact = state.contacts.find((item) => item.leadId === id);
      updateLead(id, { status });
      addActivity({
        leadId: id,
        contactId: contact?.id ?? "",
        kind: "status",
        at: new Date().toISOString(),
        user: CURRENT_USER,
        body: `Status set to ${status}`,
      });
      flash(`Status set to ${status}`);
    },
    [addActivity, flash, state.contacts, state.leads, updateLead],
  );

  const addTask = useCallback((task: Omit<Task, "id" | "completed" | "completedAt">) => {
    setState((current) => ({
      ...current,
      tasks: [{ ...task, id: nid("task"), completed: false }, ...current.tasks],
    }));
  }, []);

  const completeTask = useCallback(
    (id: string) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task || task.completed) return;
      const when = new Date().toISOString();
      const contact = state.contacts.find((item) => item.leadId === task.leadId);
      setState((current) => ({
        ...current,
        tasks: current.tasks.map((item) => (item.id === id ? { ...item, completed: true, completedAt: when } : item)),
      }));
      addActivity({
        leadId: task.leadId,
        contactId: contact?.id ?? "",
        kind: "task",
        at: when,
        user: CURRENT_USER,
        title: task.text,
      });
      flash("Task completed");
    },
    [addActivity, flash, state.contacts, state.tasks],
  );

  const addOpportunity = useCallback((opp: Omit<Opportunity, "id">) => {
    setState((current) => ({
      ...current,
      opportunities: [{ ...opp, id: nid("opp") }, ...current.opportunities],
    }));
  }, []);

  const updateOpportunity = useCallback((id: string, patch: Partial<Opportunity>) => {
    setState((current) => ({
      ...current,
      opportunities: current.opportunities.map((opp) => (opp.id === id ? { ...opp, ...patch } : opp)),
    }));
  }, []);

  const addFile = useCallback((leadId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setState((current) => ({
      ...current,
      leads: current.leads.map((lead) =>
        lead.id === leadId
          ? { ...lead, files: [...lead.files, { id: nid("file"), name: trimmed, addedAt: new Date().toISOString() }] }
          : lead,
      ),
    }));
  }, []);

  const reset = useCallback(() => {
    setState(freshState());
    flash("Example data restored");
  }, [flash]);

  const api = useMemo<CrmApi>(
    () => ({
      state,
      toast,
      highlightId,
      flash,
      updateLead,
      setStatus,
      addActivity,
      addTask,
      completeTask,
      addOpportunity,
      updateOpportunity,
      addFile,
      reset,
    }),
    [
      state,
      toast,
      highlightId,
      flash,
      updateLead,
      setStatus,
      addActivity,
      addTask,
      completeTask,
      addOpportunity,
      updateOpportunity,
      addFile,
      reset,
    ],
  );

  return <CrmContext.Provider value={api}>{children}</CrmContext.Provider>;
}

export function useCrm(): CrmApi {
  const ctx = useContext(CrmContext);
  if (!ctx) throw new Error("useCrm must be used inside CrmProvider");
  return ctx;
}
