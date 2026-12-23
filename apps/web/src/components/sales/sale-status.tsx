import type { Sale, SaleStatus } from "@cardealer/contracts";
import { StatusBadge } from "@/components/account/account-section";

const statusLabels: Record<SaleStatus, string> = {
  PENDING: "Awaiting confirmation",
  COMPLETED: "Completed",
  FELL_THROUGH: "Fell Through",
};

const statusTones = { PENDING: "warning", COMPLETED: "positive", FELL_THROUGH: "neutral" } as const;

/** The Sale's state as a badge. */
export function SaleStatusBadge({ status }: { status: SaleStatus }) {
  return <StatusBadge tone={statusTones[status]}>{statusLabels[status]}</StatusBadge>;
}

/** The caller's counterpart: the Winner for the Seller, the Seller for the Winner. */
export function counterpartOf(sale: Sale) {
  return sale.role === "SELLER" ? sale.winner : sale.seller;
}

/** The caller's own side of the Sale. */
export function selfOf(sale: Sale) {
  return sale.role === "SELLER" ? sale.seller : sale.winner;
}
