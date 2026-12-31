import { useEffect } from 'react'
import { useMultiplayerStore } from '../store/multiplayerStore'
import { usePlayerLoadoutStore } from '../store/playerLoadoutStore'
import { usePlayerHudStore } from '../store/playerHudStore'
import { usePlayerStore } from '../store/playerStore'
import {
  createMultiplayerSocket,
  sendPlayerState,
  setActiveMultiplayerSocket,
} from '../multiplayer/socket'
import {
  ingestSnapshot,
  resetRemotePlayerPosition,
  resetRemotePlayers,
} from '../multiplayer/remoteState'
import { publishRemoteShot } from '../multiplayer/shotEvents'
import { SNAPSHOT_INTERVAL_MS } from '../sharedTypes/multiplayer/multiplayer.model'
import type { PlayerRosterEntry } from '../sharedTypes/multiplayer/multiplayer.model'

function syncSelfLoadout(players: readonly PlayerRosterEntry[], selfId: string | null): void {
  if (!selfId) return
  const self = players.find((player) => player.id === selfId)
  if (!self) return

  const loadout = usePlayerLoadoutStore.getState()
  if (self.armed) loadout.equipWeapon()
  else loadout.resetLoadout()
}

/**
 * Owns the Socket.IO connection for one open-map explore session. When
 * `dreamId` is null (preset/single-player worlds) it does nothing, so the solo
 * experience stays untouched.
 */
export function useMultiplayerSession(dreamId: string | null): void {
  useEffect(() => {
    if (!dreamId) return

    const store = useMultiplayerStore.getState()
    store.beginConnect()
    resetRemotePlayers()
    if (document.pointerLockElement) document.exitPointerLock()
    usePlayerHudStore.getState().setPlayerHud({ isPointerLocked: false })

    const socket = createMultiplayerSocket()
    let disposed = false

    const joinRoom = () => {
      if (disposed) return
      useMultiplayerStore.getState().markJoining()
      socket.emit('room:join', { dreamId })
    }

    socket.on('connect', joinRoom)

    const releasePointer = () => {
      if (document.pointerLockElement) document.exitPointerLock()
    }

    socket.on('disconnect', (reason) => {
      if (disposed) return
      resetRemotePlayers()
      usePlayerLoadoutStore.getState().resetLoadout()
      releasePointer()
      if (reason === 'io client disconnect') return
      useMultiplayerStore.getState().handleDisconnect()
    })

    socket.on('connect_error', (error) => {
      if (disposed) return
      resetRemotePlayers()
      usePlayerLoadoutStore.getState().resetLoadout()
      releasePointer()
      useMultiplayerStore.getState().setError(error.message || 'Connection failed')
    })

    socket.on('room:error', (payload) => {
      if (disposed) return
      resetRemotePlayers()
      usePlayerLoadoutStore.getState().resetLoadout()
      releasePointer()
      useMultiplayerStore.getState().setError(payload.message)
      socket.disconnect()
    })

    socket.on('room:joined', (payload) => {
      if (disposed) return
      resetRemotePlayers()
      useMultiplayerStore.getState().applyJoined(payload)
      syncSelfLoadout(payload.players, payload.selfId)
    })

    socket.on('room:roster', (payload) => {
      if (disposed) return
      const multiplayer = useMultiplayerStore.getState()
      multiplayer.applyRoster(payload.players)
      syncSelfLoadout(payload.players, useMultiplayerStore.getState().selfId)
    })

    socket.on('room:guns', (payload) => {
      if (disposed) return
      useMultiplayerStore.getState().applyGuns(payload.guns)
    })

    socket.on('room:snapshot', (payload) => {
      if (disposed) return
      ingestSnapshot(payload.players)
    })

    socket.on('player:died', (payload) => {
      if (disposed) return
      const multiplayer = useMultiplayerStore.getState()
      if (payload.victimId !== multiplayer.selfId) return

      multiplayer.applySelfDeath(payload)
      usePlayerLoadoutStore.getState().resetLoadout()
      releasePointer()
    })

    socket.on('player:respawned', (payload) => {
      if (disposed) return
      resetRemotePlayerPosition(
        payload.playerId,
        payload.position.x,
        payload.position.y,
        payload.position.z,
      )
      const multiplayer = useMultiplayerStore.getState()
      multiplayer.applyRespawn(payload)
      if (payload.playerId === multiplayer.selfId) {
        usePlayerLoadoutStore.getState().resetLoadout()
      }
    })

    socket.on('combat:shot', (payload) => {
      if (disposed) return
      if (payload.shooterId === useMultiplayerStore.getState().selfId) return
      publishRemoteShot(payload)
    })

    const publishTimer = setInterval(() => {
      const multiplayer = useMultiplayerStore.getState()
      if (multiplayer.status !== 'connected' || !multiplayer.selfId) return
      const self = multiplayer.players.find((player) => player.id === multiplayer.selfId)
      if (!self?.alive) return

      const { position, heading } = usePlayerStore.getState()
      sendPlayerState({ x: position.x, y: position.y, z: position.z }, heading)
    }, SNAPSHOT_INTERVAL_MS)

    socket.connect()

    return () => {
      disposed = true
      clearInterval(publishTimer)
      socket.removeAllListeners()
      socket.disconnect()
      setActiveMultiplayerSocket(null)
      resetRemotePlayers()
      usePlayerLoadoutStore.getState().resetLoadout()
      useMultiplayerStore.getState().reset()
      if (document.pointerLockElement) document.exitPointerLock()
      usePlayerHudStore.getState().setPlayerHud({ isPointerLocked: false })
    }
  }, [dreamId])
}
