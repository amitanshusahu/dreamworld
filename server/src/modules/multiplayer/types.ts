import type { Server, Socket } from "socket.io";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from "@/sharedTypes/multiplayer/multiplayer.model";

export interface MultiplayerInterServerEvents {}

export interface MultiplayerSocketData {
  userId: string;
}

export type MultiplayerIo = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  MultiplayerInterServerEvents,
  MultiplayerSocketData
>;

export type MultiplayerSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  MultiplayerInterServerEvents,
  MultiplayerSocketData
>;
