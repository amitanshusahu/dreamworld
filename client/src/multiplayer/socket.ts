import { io, type Socket } from 'socket.io-client'
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  ShootPayload,
  Vec3,
} from '../sharedTypes/multiplayer/multiplayer.model'
import { getToken } from '../lib/auth'

export type MultiplayerSocket = Socket<ServerToClientEvents, ClientToServerEvents>

let activeSocket: MultiplayerSocket | null = null

function resolveSocketUrl(): string {
  const configured = import.meta.env.VITE_SOCKET_URL as string | undefined
  if (configured) return configured
  const apiUrl = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000/api'
  return apiUrl.replace(/\/api\/?$/, '')
}

export function createMultiplayerSocket(): MultiplayerSocket {
  const socket: MultiplayerSocket = io(resolveSocketUrl(), {
    autoConnect: false,
    auth: (callback) => {
      callback({ token: getToken() ?? '' })
    },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 4000,
  })
  activeSocket = socket
  return socket
}

export function setActiveMultiplayerSocket(socket: MultiplayerSocket | null): void {
  activeSocket = socket
}

export function retryMultiplayerConnection(): void {
  activeSocket?.connect()
}

export function sendPlayerState(position: Vec3, yaw: number): void {
  if (!activeSocket?.connected) return
  activeSocket.volatile.emit('player:state', { position, yaw })
}

export function sendShoot(payload: ShootPayload): void {
  if (!activeSocket?.connected) return
  activeSocket.emit('player:shoot', payload)
}

export function sendGunPickup(gunId: number): void {
  if (!activeSocket?.connected) return
  activeSocket.emit('gun:pickup', { gunId })
}
