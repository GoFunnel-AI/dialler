const TEAM: Record<string, string> = {
  "Raff Talbot": "#ea580c",
  "Orlando Ncube": "#0f766e",
  "David Pedzai": "#64748b",
  "James Boon": "#1d4ed8",
  "Natalie Borovska": "#7c3aed",
  "Junior Samuels": "#b45309",
  Hamza: "#0e7490",
  "Harry Mundi": "#be123c",
  "Peter Bennett": "#4d7c0f",
  "Daniel Graham": "#4338ca",
  "Kur Arob": "#0369a1",
};

const PALETTE = ["#0369a1", "#0f766e", "#7c3aed", "#b45309", "#be123c", "#1d4ed8", "#4d7c0f", "#0e7490"];

export function colorFor(name: string): string {
  if (TEAM[name]) return TEAM[name];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 33 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length]!;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}
