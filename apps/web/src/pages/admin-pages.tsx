import type { AdminAction, AdminAuction, AuctionStatus, ReportStatus } from "@cardealer/contracts";
import { LoaderCircle } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "@/api/client";
import {
  useAdminAuctions,
  useAdminReports,
  useAdminUser,
  useAdminUsers,
  useAuditLog,
  useDismissReport,
  useRemoveAuction,
  useSuspendUser,
  useUnsuspendUser,
} from "@/api/moderation";
import { AdminSection, Pager, ReasonDialog, formatDateTime, usePage, useSearchParam } from "@/components/admin/admin-shell";
import { AuctionStatusBadge } from "@/components/auctions/auction-status-badge";
import { reportCategoryLabels } from "@/components/moderation/report-auction";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatPesewas } from "@/lib/format";
import { NotFoundPage } from "./not-found-page";

// The admin screens (spec 6.1): Reports queue, Auction moderation, user search and detail, audit log.

const reportStatusLabels: Record<ReportStatus, string> = { OPEN: "Open", DISMISSED: "Dismissed", AUCTION_REMOVED: "Auction removed" };

const actionLabels: Record<AdminAction, string> = {
  REPORT_DISMISSED: "Dismissed a Report",
  AUCTION_REMOVED: "Removed an Auction",
  USER_SUSPENDED: "Suspended a user",
  USER_UNSUSPENDED: "Unsuspended a user",
};

function Loading({ label }: { label: string }) {
  return (
    <div className="flex justify-center py-12">
      <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-label={label} />
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">{children}</p>;
}

/** Remove an Auction, with the reason its Seller and Bidders will read. */
function RemoveAuctionButton({ auction }: { auction: Pick<AdminAuction, "id" | "title" | "status"> }) {
  const remove = useRemoveAuction();
  if (auction.status !== "SCHEDULED" && auction.status !== "ACTIVE") return null;
  return (
    <ReasonDialog
      trigger={(open) => (
        <Button variant="outline" size="sm" className="border-destructive/50 text-destructive" onClick={open}>
          Remove Auction
        </Button>
      )}
      title={`Remove ${auction.title}?`}
      description="It stops taking Bids, gets no Winner and no Sale, and disappears from every list. Its Seller and Bidders are told the reason below."
      label="Reason"
      confirmLabel="Remove Auction"
      onConfirm={(reason) => remove.mutateAsync({ id: auction.id, reason })}
    />
  );
}

// ---------------------------------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------------------------------

export function AdminReportsPage() {
  const [statusParam, setStatus] = useSearchParam("status");
  const status: ReportStatus = statusParam === "DISMISSED" || statusParam === "AUCTION_REMOVED" ? statusParam : "OPEN";
  const [page, setPage] = usePage();
  const reports = useAdminReports({ status, page, pageSize: 20 });
  const dismiss = useDismissReport();

  return (
    <AdminSection
      title="Reports"
      controls={
        <label className="flex items-center gap-2 text-sm">
          Show
          <NativeSelect value={status} onChange={(event) => setStatus(event.target.value === "OPEN" ? null : event.target.value)}>
            {(Object.keys(reportStatusLabels) as ReportStatus[]).map((value) => (
              <option key={value} value={value}>
                {reportStatusLabels[value]}
              </option>
            ))}
          </NativeSelect>
        </label>
      }
    >
      {reports.isPending ? (
        <Loading label="Loading Reports" />
      ) : reports.isError ? (
        <Alert variant="destructive">{reports.error.message}</Alert>
      ) : reports.data.items.length === 0 ? (
        <Empty>{status === "OPEN" ? "The queue is empty. Nothing to review." : "No Reports here."}</Empty>
      ) : (
        <ul aria-label="Reports" className="grid gap-3">
          {reports.data.items.map((report) => (
            <li key={report.id} className="grid gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid gap-1">
                  <p className="font-semibold">{reportCategoryLabels[report.category]}</p>
                  <p className="text-sm text-muted-foreground">
                    By {report.reporter.name} ({report.reporter.email}) · {formatDateTime(report.createdAt)}
                  </p>
                </div>
                <AuctionStatusBadge status={report.auction.status} />
              </div>
              <p className="text-sm whitespace-pre-wrap">{report.details}</p>
              <p className="text-sm">
                Auction:{" "}
                <Link className="font-medium text-brand-ink underline-offset-4 hover:underline" to={`/auctions/${report.auction.id}`}>
                  {report.auction.title}
                </Link>{" "}
                by{" "}
                <Link className="text-brand-ink underline-offset-4 hover:underline" to={`/admin/users/${report.auction.seller.id}`}>
                  {report.auction.seller.name}
                </Link>{" "}
                · {report.auction.openReportCount} open Report{report.auction.openReportCount === 1 ? "" : "s"}
              </p>
              {report.status === "OPEN" ? (
                <div className="flex flex-wrap gap-2">
                  <ReasonDialog
                    trigger={(open) => (
                      <Button variant="outline" size="sm" onClick={open}>
                        Dismiss
                      </Button>
                    )}
                    title="Dismiss this Report?"
                    description="The Auction stays up. Your note is kept in the audit log."
                    label="Note"
                    optional
                    confirmLabel="Dismiss Report"
                    onConfirm={(note) => dismiss.mutateAsync({ id: report.id, note: note || undefined })}
                  />
                  <RemoveAuctionButton auction={report.auction} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {reportStatusLabels[report.status]}
                  {report.resolvedBy && ` by ${report.resolvedBy.name}`}
                  {report.resolvedAt && ` · ${formatDateTime(report.resolvedAt)}`}
                  {report.resolutionNote && `: ${report.resolutionNote}`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {reports.data && <Pager page={reports.data.page} totalPages={reports.data.totalPages} onPage={setPage} />}
    </AdminSection>
  );
}

// ---------------------------------------------------------------------------------------------------
// Auctions
// ---------------------------------------------------------------------------------------------------

const auctionStatuses: AuctionStatus[] = ["SCHEDULED", "ACTIVE", "CLOSED", "REMOVED"];

function SearchBox({ label, value, onSearch }: { label: string; value: string; onSearch: (value: string) => void }) {
  const [text, setText] = useState(value);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(text.trim());
  };
  return (
    <form role="search" onSubmit={submit} className="flex gap-2">
      <Input aria-label={label} placeholder={label} value={text} onChange={(event) => setText(event.target.value)} className="w-64" />
      <Button type="submit" variant="outline">
        Search
      </Button>
    </form>
  );
}

export function AdminAuctionsPage() {
  const [q, setQ] = useSearchParam("q");
  const [statusParam, setStatus] = useSearchParam("status");
  const [reportedParam, setReported] = useSearchParam("reported");
  const [page, setPage] = usePage();
  const status = auctionStatuses.find((value) => value === statusParam);
  const auctions = useAdminAuctions({
    q: q ?? undefined,
    status,
    reported: reportedParam === "true" ? true : undefined,
    page,
    pageSize: 20,
  });

  return (
    <AdminSection
      title="Auctions"
      controls={
        <div className="flex flex-wrap items-center gap-3">
          <SearchBox label="Title, make, model or Seller email" value={q ?? ""} onSearch={setQ} />
          <NativeSelect aria-label="Status" value={status ?? ""} onChange={(event) => setStatus(event.target.value || null)}>
            <option value="">Every status</option>
            {auctionStatuses.map((value) => (
              <option key={value} value={value}>
                {value.charAt(0) + value.slice(1).toLowerCase()}
              </option>
            ))}
          </NativeSelect>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={reportedParam === "true"} onChange={(event) => setReported(event.target.checked ? "true" : null)} />
            Reported only
          </label>
        </div>
      }
    >
      {auctions.isPending ? (
        <Loading label="Loading Auctions" />
      ) : auctions.isError ? (
        <Alert variant="destructive">{auctions.error.message}</Alert>
      ) : auctions.data.items.length === 0 ? (
        <Empty>No Auctions match.</Empty>
      ) : (
        <AuctionTable auctions={auctions.data.items} />
      )}
      {auctions.data && <Pager page={auctions.data.page} totalPages={auctions.data.totalPages} onPage={setPage} />}
    </AdminSection>
  );
}

function AuctionTable({ auctions, showSeller = true }: { auctions: AdminAuction[]; showSeller?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full text-sm">
        <thead className="bg-secondary text-left text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Auction</th>
            {showSeller && <th className="px-3 py-2 font-medium">Seller</th>}
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Bids</th>
            <th className="px-3 py-2 font-medium">Open Reports</th>
            <th className="px-3 py-2 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {auctions.map((auction) => (
            <tr key={auction.id} className="border-t align-top">
              <td className="px-3 py-2">
                <Link className="font-medium text-brand-ink underline-offset-4 hover:underline" to={`/auctions/${auction.id}`}>
                  {auction.title}
                </Link>
                <p className="text-xs text-muted-foreground">Ends {formatDateTime(auction.endsAt)}</p>
                {auction.removalReason && <p className="text-xs text-destructive">Removed: {auction.removalReason}</p>}
              </td>
              {showSeller && (
                <td className="px-3 py-2">
                  <Link className="text-brand-ink underline-offset-4 hover:underline" to={`/admin/users/${auction.seller.id}`}>
                    {auction.seller.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">{auction.seller.email}</p>
                </td>
              )}
              <td className="px-3 py-2">
                <AuctionStatusBadge status={auction.status} />
              </td>
              <td className="px-3 py-2">
                {auction.bidCount}
                {auction.currentBid !== null && <span className="text-muted-foreground"> · {formatPesewas(auction.currentBid)}</span>}
              </td>
              <td className="px-3 py-2">{auction.openReportCount}</td>
              <td className="px-3 py-2 text-right">
                <RemoveAuctionButton auction={auction} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------------------------------

export function AdminUsersPage() {
  const [q, setQ] = useSearchParam("q");
  const [suspendedParam, setSuspended] = useSearchParam("suspended");
  const [page, setPage] = usePage();
  const users = useAdminUsers({ q: q ?? undefined, suspended: suspendedParam === "true" ? true : undefined, page, pageSize: 20 });

  return (
    <AdminSection
      title="Users"
      controls={
        <div className="flex flex-wrap items-center gap-3">
          <SearchBox label="Email or name" value={q ?? ""} onSearch={setQ} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={suspendedParam === "true"} onChange={(event) => setSuspended(event.target.checked ? "true" : null)} />
            Suspended only
          </label>
        </div>
      }
    >
      {users.isPending ? (
        <Loading label="Loading users" />
      ) : users.isError ? (
        <Alert variant="destructive">{users.error.message}</Alert>
      ) : users.data.items.length === 0 ? (
        <Empty>No users match.</Empty>
      ) : (
        <ul aria-label="Users" className="divide-y rounded-xl border">
          {users.data.items.map((user) => (
            <li key={user.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <Link className="font-medium text-brand-ink underline-offset-4 hover:underline" to={`/admin/users/${user.id}`}>
                  {user.name}
                </Link>
                <p className="text-sm text-muted-foreground">{user.email}</p>
              </div>
              <div className="flex gap-2 text-xs font-semibold">
                {user.isAdmin && <span className="rounded-full bg-secondary px-2.5 py-0.5">Admin</span>}
                {!user.verified && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-900">Unverified</span>}
                {user.suspendedAt && <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-destructive">Suspended</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {users.data && <Pager page={users.data.page} totalPages={users.data.totalPages} onPage={setPage} />}
    </AdminSection>
  );
}

export function AdminUserPage() {
  const { id = "" } = useParams();
  const user = useAdminUser(id);
  const suspend = useSuspendUser();
  const unsuspend = useUnsuspendUser();

  if (user.error instanceof ApiError && user.error.status === 404) return <NotFoundPage />;
  if (user.isPending) return <Loading label="Loading user" />;
  if (user.isError) return <Alert variant="destructive">{user.error.message}</Alert>;
  const data = user.data;

  const facts: Array<[string, ReactNode]> = [
    ["Email", data.email],
    ["Phone", data.phone ?? "Not given"],
    ["Joined", formatDateTime(data.createdAt)],
    ["Email verified", data.verified ? "Yes" : "No"],
    ["Auctions", data.auctionCount],
    ["Bids placed", `${data.bidCount}${data.voidedBidCount ? ` (${data.voidedBidCount} voided)` : ""}`],
    ["Reports made", data.reportsMade],
    ["Open Reports on their Auctions", data.openReportsAgainst],
  ];

  return (
    <AdminSection
      title={data.name}
      controls={
        data.isAdmin ? (
          <span className="text-sm text-muted-foreground">Admins can't be suspended.</span>
        ) : data.suspendedAt ? (
          <Button variant="outline" disabled={unsuspend.isPending} onClick={() => unsuspend.mutate({ id: data.id })}>
            Unsuspend
          </Button>
        ) : (
          <ReasonDialog
            trigger={(open) => (
              <Button variant="outline" className="border-destructive/50 text-destructive" onClick={open}>
                Suspend
              </Button>
            )}
            title={`Suspend ${data.name}?`}
            description="They are logged out everywhere and can't log in. Their Scheduled and Active Auctions are removed, and their Bids on Active Auctions are voided. Unsuspending later restores access only."
            label="Reason"
            confirmLabel="Suspend user"
            onConfirm={(reason) => suspend.mutateAsync({ id: data.id, reason })}
          />
        )
      }
    >
      {data.suspendedAt && (
        <Alert variant="destructive">
          Suspended {formatDateTime(data.suspendedAt)}
          {data.suspensionReason && `: ${data.suspensionReason}`}
        </Alert>
      )}
      {unsuspend.isError && <Alert variant="destructive">{unsuspend.error.message}</Alert>}
      <dl className="grid gap-x-6 gap-y-2 rounded-xl border p-4 text-sm sm:grid-cols-[auto_1fr]">
        {facts.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="text-lg font-semibold">Their Auctions</h3>
      {data.auctions.length === 0 ? <Empty>No Auctions.</Empty> : <AuctionTable auctions={data.auctions} showSeller={false} />}
      <Link className="text-sm text-brand-ink underline-offset-4 hover:underline" to={`/admin/audit-log?targetId=${data.id}`}>
        Admin actions about this user
      </Link>
    </AdminSection>
  );
}

// ---------------------------------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------------------------------

export function AdminAuditLogPage() {
  const [actionParam, setAction] = useSearchParam("action");
  const [targetId] = useSearchParam("targetId");
  const [page, setPage] = usePage();
  const action = (Object.keys(actionLabels) as AdminAction[]).find((value) => value === actionParam);
  const log = useAuditLog({ action, targetId: targetId ?? undefined, page, pageSize: 20 });

  const targetLink = (type: string, id: string) =>
    type === "USER" ? `/admin/users/${id}` : type === "AUCTION" ? `/auctions/${id}` : null;

  return (
    <AdminSection
      title="Audit log"
      controls={
        <NativeSelect aria-label="Action" value={action ?? ""} onChange={(event) => setAction(event.target.value || null)}>
          <option value="">Every action</option>
          {(Object.keys(actionLabels) as AdminAction[]).map((value) => (
            <option key={value} value={value}>
              {actionLabels[value]}
            </option>
          ))}
        </NativeSelect>
      }
    >
      {log.isPending ? (
        <Loading label="Loading the audit log" />
      ) : log.isError ? (
        <Alert variant="destructive">{log.error.message}</Alert>
      ) : log.data.items.length === 0 ? (
        <Empty>No admin actions yet.</Empty>
      ) : (
        <ol aria-label="Audit log" className="divide-y rounded-xl border">
          {log.data.items.map((entry) => {
            const link = targetLink(entry.target.type, entry.target.id);
            const details = entry.details as { voidedBidCount?: number; removedAuctionIds?: string[] };
            return (
              <li key={entry.id} className="grid gap-1 px-4 py-3 text-sm">
                <p>
                  <span className="font-medium">{entry.admin.name}</span> {actionLabels[entry.action].toLowerCase()}:{" "}
                  {link ? (
                    <Link className="text-brand-ink underline-offset-4 hover:underline" to={link}>
                      {entry.target.label}
                    </Link>
                  ) : (
                    entry.target.label
                  )}
                </p>
                {entry.reason && <p className="text-muted-foreground">“{entry.reason}”</p>}
                {entry.action === "USER_SUSPENDED" && (
                  <p className="text-muted-foreground">
                    {details.removedAuctionIds?.length ?? 0} Auction(s) removed, {details.voidedBidCount ?? 0} Bid(s) voided
                  </p>
                )}
                <p className="text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</p>
              </li>
            );
          })}
        </ol>
      )}
      {log.data && <Pager page={log.data.page} totalPages={log.data.totalPages} onPage={setPage} />}
    </AdminSection>
  );
}
