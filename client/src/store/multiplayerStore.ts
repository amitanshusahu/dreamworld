import { create } from 'zustand'
import type {
  GunNetworkState,
  PlayerDiedPayload,
  PlayerRespawnedPayload,
  PlayerRosterEntry,
  RoomJoinedPayload,
  Vec3,
} from '../sharedTypes/multiplayer/multiplayer.model'
import { PLAYER_MAX_HP } from '../sharedTypes/multiplayer/multiplayer.model'

export type MultiplayerStatus =
  | 'idle'
  | 'connecting'
  | 'joining'
  | 'connected'
  | 'reconnecting'
  | 'error'

export interface SelfDeath {
  killerName: string | null
  /** Local wall-clock deadline for the respawn countdown. */
  respawnAt: number
}

interface MultiplayerStore {
  status: MultiplayerStatus
  error: string | null
  roomId: string | null
  selfId: string | null
  selfName: string | null
  players: PlayerRosterEntry[]
  guns: GunNetworkState[]
  /** Server-chosen spawn for the local player; null until the room is joined. */
  spawn: Vec3 | null
  /** Bumped on every server respawn so the player controller can teleport. */
  spawnVersion: number
  death: SelfDeath | null

  beginConnect: () => void
  markJoining: () => void
  handleDisconnect: (message?: string | null) => void
  setError: (message: string) => void
  reset: () => void
  applyJoined: (payload: RoomJoinedPayload) => void
  applyRoster: (players: PlayerRosterEntry[]) => void
  applyGuns: (guns: GunNetworkState[]) => void
  applySelfDeath: (payload: PlayerDiedPayload) => void
  applyRespawn: (payload: PlayerRespawnedPayload) => void
}

const initialState = {
  status: 'idle' as MultiplayerStatus,
  error: null as string | null,
  roomId: null as string | null,
  selfId: null as string | null,
  selfName: null as string | null,
  players: [] as PlayerRosterEntry[],
  guns: [] as GunNetworkState[],
  spawn: null as Vec3 | null,
  spawnVersion: 0,
  death: null as SelfDeath | null,
}

function sortRoster(players: PlayerRosterEntry[]): PlayerRosterEntry[] {
  return [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
}

export const useMultiplayerStore = create<MultiplayerStore>()((set, get) => ({
  ...initialState,

  beginConnect: () => set({ ...initialState, status: 'connecting' }),

  markJoining: () => set({ status: 'joining', error: null }),

  handleDisconnect: (message = null) =>
    set({ ...initialState, status: 'reconnecting', error: message }),

  setError: (message) => set({ ...initialState, status: 'error', error: message }),

  reset: () => set({ ...initialState }),

  applyJoined: (payload) =>
    set({
      status: 'connected',
      error: null,
      roomId: payload.roomId,
      selfId: payload.selfId,
      selfName: payload.name,
      players: sortRoster(payload.players),
      guns: payload.guns,
      spawn: { ...payload.spawn },
      spawnVersion: 0,
      death: null,
    }),

  applyRoster: (players) => {
    const sorted = sortRoster(players)
    const { selfId, death } = get()
    const self = selfId ? sorted.find((player) => player.id === selfId) : undefined
    set({
      players: sorted,
      selfName: self?.name ?? get().selfName,
      death: self?.alive ? null : death,
    })
  },

  applyGuns: (guns) => set({ guns }),

  applySelfDeath: (payload) =>
    set((state) => ({
      death: {
        killerName: payload.killerName,
        respawnAt: Date.now() + payload.respawnDelayMs,
      },
      players: state.players.map((player) =>
        player.id === payload.victimId
          ? { ...player, hp: 0, alive: false, armed: false }
          : player,
      ),
    })),

  applyRespawn: (payload) =>
    set((state) => {
      const isSelf = payload.playerId === state.selfId
      return {
        players: state.players.map((player) =>
          player.id === payload.playerId
            ? { ...player, hp: PLAYER_MAX_HP, alive: true, armed: false }
            : player,
        ),
        death: isSelf ? null : state.death,
        spawn: isSelf ? { ...payload.position } : state.spawn,
        spawnVersion: isSelf ? state.spawnVersion + 1 : state.spawnVersion,
      }
    }),
}))
