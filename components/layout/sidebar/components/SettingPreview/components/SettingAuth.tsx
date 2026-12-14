export default function SettingAuth() {
  return (
    <div className="grid gap-x-9 gap-y-6 grid-cols-1 lg:grid-cols-custom-grid pb-6 border-b border-cu-border mb-8">
      <div className="flex flex-col gap-y-1">
        <h2 className="font-sans text-sm/snug font-medium text-cu-text">
          Authentication &amp; Session Security
        </h2>
        <p className="font-sans text-xs/5 text-cu-text-secondary">
          Your workspace account is protected by Supabase Auth HTTP-only session cookies and
          row-level security policies.
        </p>
      </div>
      <div className="space-y-3 rounded-lg border border-cu-border bg-cu-surface p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-medium text-cu-text">Email &amp; Password Authentication</p>
            <p className="text-cu-text-muted">Active for this workspace account.</p>
          </div>
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
            Enabled
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-cu-border pt-3">
          <div>
            <p className="font-medium text-cu-text">Two-Factor Authentication (SMS / TOTP)</p>
            <p className="text-cu-text-muted">
              Managed by your workspace authentication provider (Enterprise MFA).
            </p>
          </div>
          <span className="rounded-full bg-cu-hover px-2 py-0.5 text-[11px] font-medium text-cu-text-muted">
            Provider-managed
          </span>
        </div>
      </div>
    </div>
  );
}
