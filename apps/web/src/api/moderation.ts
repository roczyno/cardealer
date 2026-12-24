import type {
  AdminAuctionsQuery,
  AdminReportsQuery,
  AdminUsersQuery,
  AuditLogQuery,
  CreateReportRequest,
} from "@cardealer/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/session";
import { auctionKeys } from "./auctions";
import { api, unwrap } from "./client";

// Reports (any signed-in user) and the admin screens (spec 6.1).

export const adminKeys = {
  all: ["admin"] as const,
  reports: (query: AdminReportsQuery) => ["admin", "reports", query] as const,
  auctions: (query: AdminAuctionsQuery) => ["admin", "auctions", query] as const,
  users: (query: AdminUsersQuery) => ["admin", "users", query] as const,
  user: (id: string) => ["admin", "user", id] as const,
  auditLog: (query: AuditLogQuery) => ["admin", "audit-log", query] as const,
};

/** Reports an Auction to the Admins (once per user per Auction). */
export function useReportAuction(auctionId: string) {
  return useMutation({
    mutationFn: (body: CreateReportRequest) =>
      unwrap(api.POST("/api/v1/auctions/{id}/reports", { params: { path: { id: auctionId } }, body })),
  });
}

function useIsAdmin() {
  const session = useSession();
  return session.status === "signed-in" && session.user.role === "ADMIN";
}

export function useAdminReports(query: AdminReportsQuery) {
  const enabled = useIsAdmin();
  return useQuery({
    queryKey: adminKeys.reports(query),
    queryFn: () => unwrap(api.GET("/api/v1/admin/reports", { params: { query } })),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useAdminAuctions(query: AdminAuctionsQuery) {
  const enabled = useIsAdmin();
  return useQuery({
    queryKey: adminKeys.auctions(query),
    queryFn: () => unwrap(api.GET("/api/v1/admin/auctions", { params: { query } })),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useAdminUsers(query: AdminUsersQuery) {
  const enabled = useIsAdmin();
  return useQuery({
    queryKey: adminKeys.users(query),
    queryFn: () => unwrap(api.GET("/api/v1/admin/users", { params: { query } })),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useAdminUser(id: string) {
  const enabled = useIsAdmin();
  return useQuery({
    queryKey: adminKeys.user(id),
    queryFn: () => unwrap(api.GET("/api/v1/admin/users/{id}", { params: { path: { id } } })),
    enabled,
    retry: false,
  });
}

export function useAuditLog(query: AuditLogQuery) {
  const enabled = useIsAdmin();
  return useQuery({
    queryKey: adminKeys.auditLog(query),
    queryFn: () => unwrap(api.GET("/api/v1/admin/audit-log", { params: { query } })),
    enabled,
    placeholderData: keepPreviousData,
  });
}

/** Every admin action changes several screens (queue, lists, the audit log): refresh them all. */
function useAdminMutation<T, R>(send: (input: T) => Promise<R>, afterwards?: (input: T) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSettled: (_data, _error, input) => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.all });
      afterwards?.(input);
    },
  });
}

export function useDismissReport() {
  return useAdminMutation(({ id, note }: { id: string; note?: string }) =>
    unwrap(api.POST("/api/v1/admin/reports/{id}/dismiss", { params: { path: { id } }, body: note ? { note } : {} })),
  );
}

export function useRemoveAuction() {
  const queryClient = useQueryClient();
  return useAdminMutation(
    ({ id, reason }: { id: string; reason: string }) =>
      unwrap(api.POST("/api/v1/admin/auctions/{id}/remove", { params: { path: { id } }, body: { reason } })),
    ({ id }) => void queryClient.invalidateQueries({ queryKey: auctionKeys.detail(id), exact: true }),
  );
}

export function useSuspendUser() {
  return useAdminMutation(({ id, reason }: { id: string; reason: string }) =>
    unwrap(api.POST("/api/v1/admin/users/{id}/suspend", { params: { path: { id } }, body: { reason } })),
  );
}

export function useUnsuspendUser() {
  return useAdminMutation(({ id }: { id: string }) =>
    unwrap(api.POST("/api/v1/admin/users/{id}/unsuspend", { params: { path: { id } } })),
  );
}
