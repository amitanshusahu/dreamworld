import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer } from "socket.io";
import { verifyAuthToken } from "@/lib/auth/jwt";
import type { ClientToServerEvents, ServerToClientEvents } from "@/sharedTypes/multiplayer/multiplayer.model";
import {
  gunPickupPayloadSchema,
  joinRoomPayloadSchema,
  playerStatePayloadSchema,
  shootPayloadSchema,
} from "@/sharedTypes/multiplayer/multiplayer.model";
import { RoomManager, type RoomManagerOptions } from "./rooms";
import type { MultiplayerInterServerEvents, MultiplayerSocketData } from "./types";

/**
 * Attaches the realtime multiplayer gateway to the existing HTTP server.
 * Connections authenticate with the same JWT as the REST API; every gameplay
 * payload is schema-validated before touching room state.
 */
export function attachMultiplayerServer(httpServer: HttpServer, options: RoomManagerOptions = {}) {
  const io = new SocketIOServer<
    ClientToServerEvents,
    ServerToClientEvents,
    MultiplayerInterServerEvents,
    MultiplayerSocketData
  >(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
    },
  });

  io.use((socket, next) => {
    try {
      const token: unknown = socket.handshake.auth?.token;
      if (typeof token !== "string" || token.length === 0) {
        next(new Error("Unauthorized"));
        return;
      }
      const payload = verifyAuthToken(token);
      socket.data.userId = payload.id;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });

  const rooms = new RoomManager(io, options);

  io.on("connection", (socket) => {
    socket.on("room:join", (payload) => {
      const parsed = joinRoomPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        socket.emit("room:error", { message: "Invalid join request" });
        return;
      }
      void rooms.join(socket, parsed.data.dreamId);
    });

    socket.on("player:state", (payload) => {
      const parsed = playerStatePayloadSchema.safeParse(payload);
      if (!parsed.success) return;
      rooms.handleState(socket.id, parsed.data);
    });

    socket.on("player:shoot", (payload) => {
      const parsed = shootPayloadSchema.safeParse(payload);
      if (!parsed.success) return;
      rooms.handleShoot(socket.id, parsed.data);
    });

    socket.on("gun:pickup", (payload) => {
      const parsed = gunPickupPayloadSchema.safeParse(payload);
      if (!parsed.success) return;
      rooms.handlePickup(socket.id, parsed.data);
    });

    socket.on("disconnect", () => {
      rooms.leave(socket.id);
    });
  });

  return io;
}
