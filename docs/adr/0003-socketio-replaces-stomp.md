# Socket.IO replaces STOMP over SockJS

The Spring API used STOMP over SockJS for chat only, through an in-memory broker with no authentication. Node has no well-maintained STOMP broker, and we now need real-time for more than chat: live Bids, Extensions, Auction closes and notifications. We use Socket.IO with JWT-authenticated connections and rooms per Auction, per conversation and per user. Clients only receive events from the server. Every change goes through REST and is broadcast only after the database transaction commits, so a socket event never announces something that was rolled back.
