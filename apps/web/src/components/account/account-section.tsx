import type * as React from "react";

/**
 * One titled card on the account page. Each feature adds its own section (profile, sign-in methods,
 * password, sessions, ...) to `pages/account-page.tsx`.
 */
export function AccountSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  const headingId = `${id}-heading`;
  return (
    <section id={id} aria-labelledby={headingId} className="rounded-xl border bg-card p-6 shadow-xs sm:p-8">
      <h2 id={headingId} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-5 grid gap-4">{children}</div>
    </section>
  );
}

/** A small status label, e.g. "Verified". */
export function StatusBadge({ tone, children }: { tone: "positive" | "warning" | "neutral"; children: React.ReactNode }) {
  const tones = {
    positive: "bg-secondary text-brand-ink",
    warning: "bg-accent/20 text-accent-foreground",
    neutral: "bg-muted text-muted-foreground",
  };
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}
