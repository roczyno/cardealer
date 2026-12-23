import type * as React from "react";

/** The centred card every account page (sign up, verify, log in, ...) sits in. */
export function AuthCard({ icon, title, children }: { icon?: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-md px-4 py-12 sm:py-16">
      <div className="rounded-xl border bg-card p-6 shadow-xs sm:p-8">
        {icon && <div className="mb-4 grid size-12 place-items-center rounded-full bg-secondary text-brand-ink">{icon}</div>}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <div className="mt-4 grid gap-4">{children}</div>
      </div>
    </section>
  );
}
