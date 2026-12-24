import type { AuctionStatus } from "@cardealer/contracts";
import { cn } from "@/lib/utils";

const STYLES: Record<AuctionStatus, { label: string; className: string }> = {
  SCHEDULED: { label: "Starting soon", className: "bg-secondary text-secondary-foreground" },
  ACTIVE: { label: "Open for bids", className: "bg-primary/15 text-brand-ink" },
  CLOSED: { label: "Ended", className: "bg-muted text-muted-foreground" },
  REMOVED: { label: "Removed", className: "bg-destructive/10 text-destructive" },
};

/** The Auction's status as a small pill. */
export function AuctionStatusBadge({ status, className }: { status: AuctionStatus; className?: string }) {
  const { label, className: tone } = STYLES[status];
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", tone, className)}>{label}</span>;
}
