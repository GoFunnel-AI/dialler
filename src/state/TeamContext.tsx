import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { startProfilePhotos } from "../lib/profilePhotos";
import { supabase } from "../lib/supabase";
import { namesWithRole, parseTeam, type TeamMember } from "../lib/team";
import { useCrm } from "./CrmContext";

/**
 * The team (everyone's display name and role), loaded from the database when
 * someone signs in and dropped when they sign out. Until it has loaded the
 * lists are empty.
 */
interface TeamApi {
  status: "loading" | "ready" | "error";
  error: string | null;
  members: TeamMember[];
  setters: string[];
  closers: string[];
  retry: () => void;
}

const TeamContext = createContext<TeamApi | null>(null);

export function TeamProvider({ children }: { children: ReactNode }) {
  const { state } = useCrm();
  const signedInAs = state.session.signedInAs;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; members: TeamMember[]; error: string | null } | null>(null);
  const key = `${signedInAs ?? ""}:${attempt}`;

  useEffect(() => {
    if (!signedInAs) return;
    let current = true;
    void supabase.rpc("crm_team").then(({ data, error }) => {
      if (!current) return;
      if (error) console.error("[team] could not load the team", error.message);
      setLoaded({ key, members: error ? [] : parseTeam(data), error: error ? "Could not load the team." : null });
    });
    return () => {
      current = false;
    };
  }, [key, signedInAs]);

  // Everyone's profile photos, live, while someone is signed in.
  useEffect(() => {
    if (!signedInAs) return;
    return startProfilePhotos();
  }, [signedInAs]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const api = useMemo<TeamApi>(() => {
    const mine = loaded?.key === key ? loaded : null;
    const members = mine?.members ?? [];
    return {
      status: mine ? (mine.error ? "error" : "ready") : "loading",
      error: mine?.error ?? null,
      members,
      setters: namesWithRole(members, "setter"),
      closers: namesWithRole(members, "closer"),
      retry,
    };
  }, [key, loaded, retry]);

  return <TeamContext.Provider value={api}>{children}</TeamContext.Provider>;
}

export function useTeam(): TeamApi {
  const ctx = useContext(TeamContext);
  if (!ctx) throw new Error("useTeam must be used inside TeamProvider");
  return ctx;
}
