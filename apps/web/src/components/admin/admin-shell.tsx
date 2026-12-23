import type * as React from "react";
import { useId, useState } from "react";
import { NavLink, Outlet, useSearchParams } from "react-router";
import { describeError } from "@/api/auth";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const sections = [
  { to: "/admin/reports", label: "Reports" },
  { to: "/admin/auctions", label: "Auctions" },
  { to: "/admin/users", label: "Users" },
  { to: "/admin/audit-log", label: "Audit log" },
];

/** The admin area: a heading, the section tabs, then the section's page. */
export function AdminLayout() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-col gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Admin</h1>
        <nav aria-label="Admin" className="flex flex-wrap gap-1 border-b">
          {sections.map((section) => (
            <NavLink
              key={section.to}
              to={section.to}
              className={({ isActive }) =>
                cn(
                  "-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground",
                  isActive && "border-primary text-foreground",
                )
              }
            >
              {section.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <Outlet />
    </div>
  );
}

/** A section heading with optional controls on the right. */
export function AdminSection({ title, controls, children }: { title: string; controls?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-xl font-semibold">{title}</h2>
        {controls}
      </div>
      {children}
    </section>
  );
}

/** Reads and writes one search parameter (e.g. `?status=`), dropping `page` whenever a filter changes. */
export function useSearchParam(name: string): [string | null, (value: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const set = (value: string | null) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value === null || value === "") next.delete(name);
      else next.set(name, value);
      if (name !== "page") next.delete("page");
      return next;
    });
  return [params.get(name), set];
}

/** The 1-based `?page=`. */
export function usePage(): [number, (page: number) => void] {
  const [value, set] = useSearchParam("page");
  const page = Number(value);
  return [Number.isInteger(page) && page >= 1 ? page : 1, (next) => set(next === 1 ? null : String(next))];
}

export function Pager({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (page: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="text-muted-foreground">
        Page {page} of {totalPages}
      </span>
      <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

const dateTime = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));

interface ReasonDialogProps {
  trigger: (open: () => void) => React.ReactNode;
  title: string;
  description: React.ReactNode;
  label: string;
  confirmLabel: string;
  /** Whether the reason may be left empty. */
  optional?: boolean;
  onConfirm: (reason: string) => Promise<unknown>;
}

/** An admin action that needs a reason (remove, suspend, dismiss): a confirmation with a text box. */
export function ReasonDialog({ trigger, title, description, label, confirmLabel, optional = false, onConfirm }: ReasonDialogProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (!optional && reason.trim() === "") {
      setError(`Enter the ${label.toLowerCase()}.`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      setOpen(false);
      setReason("");
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      {trigger(() => setOpen(true))}
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setError(null);
        }}
        title={title}
        description={description}
        confirmLabel={confirmLabel}
        destructive
        pending={pending}
        onConfirm={() => void confirm()}
      >
        <div className="grid gap-2">
          <Label htmlFor={id}>{label}</Label>
          <Textarea id={id} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
          {error && <Alert variant="destructive">{error}</Alert>}
        </div>
      </ConfirmDialog>
    </>
  );
}
