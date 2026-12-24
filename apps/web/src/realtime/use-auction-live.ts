import {
  AuctionRealtimeEvent,
  RealtimeRoom,
  type Auction,
  type AuctionClosedMessage,
  type AuctionRemovedMessage,
  type BidsVoidedMessage,
  type AuctionStartedMessage,
  type BidHistory,
  type BidPlacedMessage,
} from "@cardealer/contracts";
import { useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { auctionKeys, type ServerClock } from "@/api/auctions";
import { followRoom, realtimeSocket } from "./socket";

type CachedAuction = Auction & ServerClock;

/** Whether the page is following the Auction live: `joined` once the room was joined (again, after a reconnect). */
export type AuctionLiveStatus = "connecting" | "joined" | "refused";

/**
 * Keeps an Auction's TanStack Query caches (`useAuction(id)`, `useBidHistory(id)`) live: joins its
 * Socket.IO room and applies Bid placed, started and closed events as they arrive. After every
 * (re)join it refetches both, to catch up on anything missed while disconnected (or between the first
 * fetch and the join). Events only ever describe committed changes, so they are applied as they come.
 */
export function useAuctionLive(auctionId: string): AuctionLiveStatus {
  const queryClient = useQueryClient();
  // Kept per Auction, so moving to another Auction starts at "connecting".
  const [live, setLive] = useState<{ auctionId: string; status: AuctionLiveStatus } | null>(null);

  useEffect(() => {
    const setStatus = (status: AuctionLiveStatus) => setLive({ auctionId, status });
    const room = RealtimeRoom.auction(auctionId);
    const stopFollowing = followRoom(room, {
      onJoined: () => {
        setStatus("joined");
        void queryClient.invalidateQueries({ queryKey: auctionKeys.detail(auctionId), exact: true });
        void queryClient.invalidateQueries({ queryKey: auctionKeys.bids(auctionId), exact: true });
      },
      onRefused: () => setStatus("refused"),
    });
    const socket = realtimeSocket();
    const onDisconnect = () => setStatus("connecting");

    const onBidPlaced = (message: BidPlacedMessage) => {
      if (message.auctionId !== auctionId) return;
      applyBidPlaced(queryClient, message);
    };
    const onStarted = (message: AuctionStartedMessage) => {
      if (message.auctionId !== auctionId) return;
      patchAuction(queryClient, auctionId, (auction) =>
        auction.status === "SCHEDULED" ? { ...auction, status: "ACTIVE", startsAt: message.startsAt, endsAt: message.endsAt } : auction,
      );
      // Other fields (Featured, Buy Now availability) change with the status: read them afresh.
      void queryClient.invalidateQueries({ queryKey: auctionKeys.detail(auctionId), exact: true });
    };
    const onClosed = (message: AuctionClosedMessage) => {
      if (message.auctionId !== auctionId) return;
      patchAuction(queryClient, auctionId, (auction) => ({
        ...auction,
        status: "CLOSED",
        closeReason: message.closeReason,
        outcome: message.outcome,
        closedAt: message.closedAt,
        currentBid: message.currentBid,
        buyNowAvailable: false,
        featured: false,
        timeLeft: 0,
      }));
      void queryClient.invalidateQueries({ queryKey: auctionKeys.detail(auctionId), exact: true });
    };

    // Removal and voided Bids change several fields (and the history): read both afresh.
    const onModerated = (message: AuctionRemovedMessage | BidsVoidedMessage) => {
      if (message.auctionId !== auctionId) return;
      void queryClient.invalidateQueries({ queryKey: auctionKeys.detail(auctionId), exact: true });
      void queryClient.invalidateQueries({ queryKey: auctionKeys.bids(auctionId), exact: true });
    };

    socket.on("disconnect", onDisconnect);
    socket.on(AuctionRealtimeEvent.AuctionRemoved, onModerated);
    socket.on(AuctionRealtimeEvent.BidsVoided, onModerated);
    socket.on(AuctionRealtimeEvent.BidPlaced, onBidPlaced);
    socket.on(AuctionRealtimeEvent.AuctionStarted, onStarted);
    socket.on(AuctionRealtimeEvent.AuctionClosed, onClosed);
    return () => {
      socket.off("disconnect", onDisconnect);
      socket.off(AuctionRealtimeEvent.AuctionRemoved, onModerated);
      socket.off(AuctionRealtimeEvent.BidsVoided, onModerated);
      socket.off(AuctionRealtimeEvent.BidPlaced, onBidPlaced);
      socket.off(AuctionRealtimeEvent.AuctionStarted, onStarted);
      socket.off(AuctionRealtimeEvent.AuctionClosed, onClosed);
      stopFollowing();
    };
  }, [auctionId, queryClient]);

  return live?.auctionId === auctionId ? live.status : "connecting";
}

/** A Bid placed: the bid panel's fields (and an Extension's new end time), and the Bid on top of the history. */
function applyBidPlaced(queryClient: QueryClient, message: BidPlacedMessage) {
  const { auctionId } = message;
  patchAuction(queryClient, auctionId, (auction) =>
    // Bid counts only grow: an older event (or one a refetch already included) changes nothing.
    message.bidCount <= auction.bidCount
      ? auction
      : {
          ...auction,
          currentBid: message.currentBid,
          bidCount: message.bidCount,
          minimumBid: message.minimumBid,
          buyNowAvailable: message.buyNowAvailable,
          endsAt: message.endsAt,
          timeLeft: Math.max(0, Date.parse(message.endsAt) - Date.parse(message.serverTime)),
        },
  );
  patch<BidHistory>(queryClient, auctionKeys.bids(auctionId), (history) =>
    history.items.some((bid) => bid.id === message.bid.id) ? history : { ...history, items: [message.bid, ...history.items] },
  );
}

function patchAuction(queryClient: QueryClient, auctionId: string, update: (auction: CachedAuction) => CachedAuction) {
  patch<CachedAuction>(queryClient, auctionKeys.detail(auctionId), update);
}

/**
 * Updates cached data in place. If a fetch is in flight it may have been answered before this event,
 * so it is restarted: the cache always ends on a read taken after the event.
 */
function patch<T>(queryClient: QueryClient, queryKey: QueryKey, update: (data: T) => T) {
  queryClient.setQueryData<T>(queryKey, (data) => (data === undefined ? data : update(data)));
  if (queryClient.isFetching({ queryKey, exact: true }) > 0) {
    void queryClient.invalidateQueries({ queryKey, exact: true });
  }
}
