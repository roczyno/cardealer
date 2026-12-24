import type { MarkFellThroughRequest, Sale } from "@cardealer/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/session";
import { api, unwrap } from "./client";

export const saleKeys = {
  all: ["sales"] as const,
  list: ["sales", "list"] as const,
  detail: (id: string) => ["sales", id] as const,
};

/** Every Sale the signed-in user is a party to (`GET /sales`), newest first. */
export function useMySales() {
  const session = useSession();
  return useQuery({
    queryKey: saleKeys.list,
    queryFn: async () => (await unwrap(api.GET("/api/v1/sales"))).items,
    enabled: session.status === "signed-in",
  });
}

/** One Sale, as its party sees it (with the other party's phone number). 404 for anyone else. */
export function useSale(id: string) {
  const session = useSession();
  return useQuery({
    queryKey: saleKeys.detail(id),
    queryFn: () => unwrap(api.GET("/api/v1/sales/{id}", { params: { path: { id } } })),
    enabled: session.status === "signed-in",
    retry: false,
  });
}

function useSaleMutation<T>(id: string, send: (body: T) => Promise<Sale>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (sale) => {
      queryClient.setQueryData(saleKeys.detail(id), sale);
      void queryClient.invalidateQueries({ queryKey: saleKeys.list });
    },
    // A 409 means the other party resolved it meanwhile: show the Sale as it is now.
    onError: () => void queryClient.invalidateQueries({ queryKey: saleKeys.detail(id) }),
  });
}

/** Confirms the Sale went through; the second party's confirmation makes it Completed. */
export function useConfirmSale(id: string) {
  return useSaleMutation<undefined>(id, () => unwrap(api.POST("/api/v1/sales/{id}/confirm", { params: { path: { id } } })));
}

/** Marks the Sale Fell Through, with a reason. */
export function useMarkSaleFellThrough(id: string) {
  return useSaleMutation<MarkFellThroughRequest>(id, (body) =>
    unwrap(api.POST("/api/v1/sales/{id}/fell-through", { params: { path: { id } }, body })),
  );
}
