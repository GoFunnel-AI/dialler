/**
 * The team: everyone with a CRM account (public.profiles), by display name and
 * role. Loaded at sign-in through the database's `crm_team()` function, which
 * shows each person's name and role and nothing else (see
 * ../state/TeamContext.tsx). No network here, so it can be unit tested.
 */

export const TEAM_ROLES = ["setter", "closer", "admin"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export interface TeamMember {
  name: string;
  role: TeamRole;
}

const isRole = (v: unknown): v is TeamRole => typeof v === "string" && (TEAM_ROLES as readonly string[]).includes(v);

/** The team from `crm_team()` rows: named people with a known role, each once, by name. */
export function parseTeam(rows: unknown): TeamMember[] {
  if (!Array.isArray(rows)) return [];
  const byName = new Map<string, TeamMember>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const { display_name: rawName, role } = row as { display_name?: unknown; role?: unknown };
    const name = typeof rawName === "string" ? rawName.trim() : "";
    if (!name || !isRole(role) || byName.has(name)) continue;
    byName.set(name, { name, role });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The names of the people with this role. */
export function namesWithRole(team: readonly TeamMember[], role: TeamRole): string[] {
  return team.filter((m) => m.role === role).map((m) => m.name);
}

/** True when this display name belongs to an admin (profiles.role). The database checks it again on every write. */
export function isAdminName(team: readonly TeamMember[], name: string | null | undefined): boolean {
  return !!name && team.some((m) => m.name === name && m.role === "admin");
}

/**
 * `names`, then every other non-empty name in `more` (people who appear on
 * saved records, such as the setter on a set), each once, in that order.
 */
export function withNames(names: readonly string[], more: Iterable<string | null | undefined>): string[] {
  const out = [...names];
  const seen = new Set(out);
  for (const raw of more) {
    const name = raw?.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}
