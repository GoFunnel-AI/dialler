import { useState, type FormEvent } from "react";
import { Apple, LockKeyhole, Mail, Monitor, UserRound } from "lucide-react";
import { useCrm, COMPANY_DOMAIN } from "../state/CrmContext";

export function SignIn({ reason }: { reason?: string }) {
  const { signIn } = useCrm();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await signIn(email, password);
    setBusy(false);
    if (!result.ok) setError(result.reason ?? "Sign in failed.");
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-6 text-[13px] text-[#f5f5f7]">
      <div className="glass-pane w-full max-w-sm rounded-3xl p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-teal-800 text-[14px] font-bold text-white">LS</span>
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight">License & Scale CRM</h1>
            <p className="text-slate-400">Setter desk · US Eastern</p>
          </div>
        </div>
        {reason && (
          <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            {reason}
          </p>
        )}
        <div className="mt-5 grid gap-2">
          <button
            type="button"
            className="pill-button flex items-center justify-center gap-2 rounded-2xl px-3 py-2 text-white"
            onClick={() => setError(`Apple sign-in is a placeholder in this build — use an @${COMPANY_DOMAIN} email.`)}
          >
            <Apple size={16} /> Continue with Apple
          </button>
          <button
            type="button"
            className="pill-button flex items-center justify-center gap-2 rounded-2xl px-3 py-2 text-white"
            onClick={() => setError(`Google sign-in is a placeholder in this build — use an @${COMPANY_DOMAIN} email.`)}
          >
            <Monitor size={16} /> Continue with Google
          </button>
        </div>
        <div className="my-5 flex items-center gap-3 text-[11px] text-slate-500">
          <span className="h-px flex-1 bg-white/10" />
          or email
          <span className="h-px flex-1 bg-white/10" />
        </div>
        <form onSubmit={onSubmit} className="grid gap-3">
          <label className="block">
            <span className="mb-1 flex items-center gap-1 text-[12px] font-medium text-slate-500">
              <Mail size={12} /> Work email
            </span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={`you@${COMPANY_DOMAIN}`}
              className="w-full rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2 text-[13px] text-white outline-none focus:border-[#0a84ff]"
            />
          </label>
          <label className="block">
            <span className="mb-1 flex items-center gap-1 text-[12px] font-medium text-slate-500">
              <LockKeyhole size={12} /> Password
            </span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2 text-[13px] text-white outline-none focus:border-[#0a84ff]"
            />
          </label>
          {error && <p className="text-[12px] text-rose-400">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="mt-1 rounded-xl bg-[#0a84ff] px-3 py-2 text-[13px] font-semibold text-white hover:bg-[#409cff] disabled:opacity-60"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="text-center text-[11px] text-slate-500">
            <UserRound size={10} className="mr-1 inline align-[-2px]" />
            Only @{COMPANY_DOMAIN} accounts can get in.
          </p>
        </form>
      </div>
    </div>
  );
}
