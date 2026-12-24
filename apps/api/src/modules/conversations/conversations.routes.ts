import {
  AuctionErrorCode,
  AuctionIdParamsSchema,
  ConversationErrorCode,
  ConversationIdParamsSchema,
  InboxQuerySchema,
  MessageListQuerySchema,
  SendMessageRequestSchema,
  type Conversation,
  type Inbox,
  type Message,
  type MessageList,
  type UnreadCount,
} from "@cardealer/contracts";
import { Router, type Request } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { createRateLimiter, type RateLimitRule } from "../../http/rate-limit.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { conversationService } from "./conversations.ts";

const MINUTE = 60 * 1000;

export const conversationRateLimits = {
  /** Messages per user: far above anyone typing, low enough to stop a script flooding a Seller. */
  sendPerUser: { name: "message:user", limit: 30, windowMs: MINUTE },
} satisfies Record<string, RateLimitRule>;

/** The Conversation id from the path; anything that is not a UUID names no Conversation. */
function conversationId(req: Request): string {
  const params = ConversationIdParamsSchema.safeParse(req.params);
  if (!params.success) throw new AppError(404, ConversationErrorCode.NotFound, "There is no such Conversation.");
  return params.data.id;
}

export function conversationRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const limiter = createRateLimiter(deps);
  const conversations = conversationService(deps);

  router.post("/auctions/:id/conversation", auth.requireVerified, async (req, res) => {
    const params = AuctionIdParamsSchema.safeParse(req.params);
    if (!params.success) throw new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
    const { conversation, created } = await conversations.start(params.data.id, currentUser(req).id);
    res.status(created ? 201 : 200).json(conversation satisfies Conversation);
  });

  router.get("/conversations", auth.requireAuth, async (req, res) => {
    const { auctionId } = InboxQuerySchema.parse(req.query);
    res.json((await conversations.inbox(currentUser(req).id, { auctionId })) satisfies Inbox);
  });

  router.get("/conversations/unread-count", auth.requireAuth, async (req, res) => {
    res.json({ unreadTotal: await conversations.unreadTotal(currentUser(req).id) } satisfies UnreadCount);
  });

  router.get("/conversations/:id", auth.requireAuth, async (req, res) => {
    res.json((await conversations.getFor(conversationId(req), currentUser(req).id)) satisfies Conversation);
  });

  router.get("/conversations/:id/messages", auth.requireAuth, async (req, res) => {
    const id = conversationId(req);
    const page = MessageListQuerySchema.parse(req.query);
    res.json((await conversations.messages(id, currentUser(req).id, page)) satisfies MessageList);
  });

  router.post("/conversations/:id/messages", auth.requireAuth, async (req, res) => {
    const user = currentUser(req);
    const id = conversationId(req);
    // The sender is the authenticated user; the body may carry nothing else (strict schema).
    const { body } = SendMessageRequestSchema.parse(req.body);
    await limiter.hit(conversationRateLimits.sendPerUser, user.id);
    res.status(201).json((await conversations.send(id, user.id, body)) satisfies Message);
  });

  router.post("/conversations/:id/read", auth.requireAuth, async (req, res) => {
    res.json((await conversations.markRead(conversationId(req), currentUser(req).id)) satisfies Conversation);
  });

  return router;
}
