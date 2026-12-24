import type { PaidPlan, Payment } from "@cardealer/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/session";
import { api, unwrap } from "./client";
import { planKeys } from "./plans";

export const billingKeys = {
  offers: ["plans", "offers"] as const,
  payments: ["billing", "payments"] as const,
  payment: (reference: string) => ["billing", "payments", reference] as const,
};

/** Every Plan with its limit, price and duration (`GET /plans`, public). */
export function usePlanOffers() {
  return useQuery({
    queryKey: billingKeys.offers,
    queryFn: async () => (await unwrap(api.GET("/api/v1/plans"))).plans,
    staleTime: 5 * 60 * 1000,
  });
}

/** The signed-in user's payment history, newest first. */
export function usePayments() {
  const session = useSession();
  return useQuery({
    queryKey: billingKeys.payments,
    queryFn: async () => (await unwrap(api.GET("/api/v1/billing/payments"))).items,
    enabled: session.status === "signed-in",
  });
}

/** One Payment. `pollMs` keeps re-reading it while it is PENDING (the callback page waits for Paystack). */
export function usePayment(reference: string, options: { pollMs?: number } = {}) {
  const session = useSession();
  return useQuery({
    queryKey: billingKeys.payment(reference),
    queryFn: () => unwrap(api.GET("/api/v1/billing/payments/{reference}", { params: { path: { reference } } })),
    enabled: session.status === "signed-in" && reference !== "",
    retry: false,
    refetchInterval: (query) => (options.pollMs && query.state.data?.status === "PENDING" ? options.pollMs : false),
  });
}

/** After a Payment settles: the Plan, usage and history all change. */
function useSettled() {
  const queryClient = useQueryClient();
  return (payment: Payment) => {
    queryClient.setQueryData(billingKeys.payment(payment.reference), payment);
    if (payment.status !== "PENDING") {
      void queryClient.invalidateQueries({ queryKey: planKeys.mine });
      void queryClient.invalidateQueries({ queryKey: billingKeys.payments });
    }
  };
}

/** Starts Paystack checkout for a Plan and sends the browser to Paystack's page. */
export function useStartCheckout() {
  return useMutation({
    mutationFn: (plan: PaidPlan) => unwrap(api.POST("/api/v1/billing/checkout", { body: { plan } })),
    onSuccess: ({ authorizationUrl }) => window.location.assign(authorizationUrl),
  });
}

/** Asks the server to check a pending Payment with Paystack (the fallback for a late webhook). */
export function useVerifyPayment(reference: string) {
  const settled = useSettled();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/billing/payments/{reference}/verify", { params: { path: { reference } } })),
    onSuccess: settled,
  });
}

/** Refreshes the Plan and history once a polled Payment is no longer pending. */
export function useOnPaymentSettled() {
  return useSettled();
}
