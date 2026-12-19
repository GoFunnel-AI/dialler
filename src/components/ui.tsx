import { useEffect, useRef, useState, type ReactNode } from "react";
import { colorFor, initials } from "../lib/people";
import { useProfilePhoto } from "../lib/profilePhotos";
import type { DotKind } from "../lib/views";
import type { LeadStatus, OppStatus, PillTone } from "../types";

export function Avatar({
  name,
  size = 28,
  rounded = "full",
}: {
  name: string;
  size?: number;
  rounded?: "full" | "lg" | "xl";
}) {
  // Subscribes to the profile photo store — any upload in Settings flips every
  // Avatar for that name across the app from initials to the photo instantly.
  const photo = useProfilePhoto(name);
  const roundedClass =
    rounded === "full" ? "rounded-full" : rounded === "xl" ? "rounded-xl" : "rounded-lg";
  if (photo) {
    return (
      <img
        src={photo}
        alt={name}
        width={size}
        height={size}
        className={`inline-block shrink-0 object-cover ${roundedClass}`}
        style={{ width: size, height: size }}
        draggable={false}
      />
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center font-semibold text-white ${roundedClass}`}
      style={{ width: size, height: size, background: colorFor(name), fontSize: size < 32 ? 10 : 12 }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function StatusDot({ kind }: { kind: DotKind }) {
  if (kind === "warn") {
    return (
      <svg width="10" height="10" viewBox="0 0 10 10" className="shrink-0 text-red-500" aria-hidden>
        <path fill="currentColor" d="M5 .8 9.2 9.2H.8Z" />
      </svg>
    );
  }
  const cls = kind === "red" ? "bg-red-500" : kind === "green" ? "bg-emerald-400" : "bg-slate-400";
  return <span className={`h-2 w-2 shrink-0 rounded-full ${cls}`} />;
}

// One pastel pill style used across the whole app: light solid fill,
// darker same-hue text, thin slightly darker border, rounded. Arbitrary
// hex values sidestep the dark-mode colour overrides in index.css so
// every tone reads crisply — unlike the earlier mix of overridden
// bg-{tone}-100 + text-{tone}-800/900 pairs.
export type { PillTone } from "../types";

export function pillToneClass(tone: PillTone): string {
  switch (tone) {
    case "amber":
      return "border border-amber-300/90 bg-[#fef3c7] text-[#78350f]";
    case "emerald":
      return "border border-emerald-300/90 bg-[#d1fae5] text-[#064e3b]";
    case "sky":
      return "border border-sky-300/90 bg-[#e0f2fe] text-[#0c4a6e]";
    case "rose":
      return "border border-rose-300/90 bg-[#ffe4e6] text-[#881337]";
    case "violet":
      return "border border-violet-300/90 bg-[#ede9fe] text-[#4c1d95]";
    case "slate":
      return "border border-slate-300/70 bg-[#e2e8f0] text-[#334155]";
    case "slateStrong":
      return "border border-slate-300/70 bg-[#cbd5e1] text-[#334155]";
    case "gold":
      return "border border-amber-300/90 bg-[#fde68a] text-[#78350f]";
  }
}

export const PILL_BASE =
  "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold";

export function leadStatusClass(status: LeadStatus): string {
  if (status === "Qualified") return pillToneClass("emerald");
  if (status === "Potential") return pillToneClass("sky");
  if (status === "Bad Fit") return pillToneClass("rose");
  return pillToneClass("slate");
}

export function oppChipClass(status: OppStatus): string {
  if (status === "Demo Completed") return pillToneClass("gold");
  if (status === "Demo Booked") return pillToneClass("sky");
  if (status === "No Show") return pillToneClass("rose");
  if (status === "Won") return pillToneClass("emerald");
  if (status === "Lost") return pillToneClass("rose");
  return pillToneClass("slate");
}

export function OppChip({ status }: { status: OppStatus }) {
  return <span className={`${PILL_BASE} ${oppChipClass(status)}`}>{status}</span>;
}

export function useDismiss(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) closeRef.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return ref;
}

export function Menu({
  open,
  onClose,
  children,
  menu,
  className = "",
  menuClassName = "left-0 top-full mt-1",
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  menu: ReactNode;
  className?: string;
  menuClassName?: string;
}) {
  const ref = useDismiss(open, onClose);
  return (
    <div ref={ref} className={`relative ${className}`}>
      {children}
      {open && (
        <div className={`glass-menu absolute min-w-44 rounded-2xl py-1 ${menuClassName}`}>
          {menu}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="block w-full px-3 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-50">
      {children}
    </button>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[10vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="glass-pane w-full max-w-lg rounded-3xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-500 hover:bg-slate-100">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  meta,
  dot,
  leftSlot,
  rightSlot,
}: {
  title: string;
  meta?: string;
  dot?: DotKind;
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-black px-4 py-4">
      {dot && <StatusDot kind={dot} />}
      <h1 className="text-[18px] font-semibold text-slate-900">{title}</h1>
      {meta && <span className="text-slate-400">{meta}</span>}
      {leftSlot && <div className="ml-3 flex items-center gap-2">{leftSlot}</div>}
      {rightSlot && <div className="ml-auto flex items-center gap-2">{rightSlot}</div>}
    </div>
  );
}

const fieldBtn = "block w-full whitespace-normal break-words text-left";

export function EditableText({
  value,
  placeholder,
  onSave,
  className = "",
}: {
  value: string;
  placeholder: string;
  onSave: (value: string) => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  if (!editing) {
    return (
      <button type="button" className={`${fieldBtn} ${className} ${value ? "" : "text-slate-400"}`} onClick={() => setEditing(true)}>
        {value || placeholder}
      </button>
    );
  }
  return (
    <input
      autoFocus
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        onSave(draft.trim());
        setEditing(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          onSave(draft.trim());
          setEditing(false);
        }
        if (event.key === "Escape") {
          setDraft(value);
          setEditing(false);
        }
      }}
      className="w-full rounded-md border border-[#0a84ff] bg-[#2c2c2e] px-1.5 py-0.5 text-[13px] text-[#f5f5f7] outline-none"
    />
  );
}

export function EditableSelect({
  value,
  options,
  onSave,
  placeholder = "Add",
}: {
  value: string;
  options: { value: string; label: string }[];
  onSave: (value: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const label = options.find((option) => option.value === value)?.label || value;
  return (
    <Menu
      open={open}
      onClose={close}
      menu={options.map((option) => (
        <MenuItem
          key={option.value || "blank"}
          onClick={() => {
            onSave(option.value);
            setOpen(false);
          }}
        >
          {option.label}
        </MenuItem>
      ))}
    >
      <button type="button" className={`${fieldBtn} ${label ? "text-slate-800" : "text-slate-400"}`} onClick={() => setOpen((v) => !v)}>
        {label || placeholder}
      </button>
    </Menu>
  );
}

export const actionBtn =
  "pill-button inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium text-[#f5f5f7]";

/** Compact variant of actionBtn for the single-line Lead Page action bar.
 *  Dec 2026 (Raff): all controls collapsed onto one horizontal line, so
 *  padding, text and gaps shrink without losing the dark-glass pill look. */
export const actionBtnCompact =
  "pill-button inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-[#f5f5f7] whitespace-nowrap";
