import type { PlayerTransform } from '../sharedTypes/multiplayer/multiplayer.model'

export interface RemoteSample {
  at: number
  x: number
  y: number
  z: number
  yaw: number
  alive: boolean
  armed: boolean
}

/** Remote players are rendered a little in the past so snapshots interpolate smoothly. */
const INTERPOLATION_DELAY_MS = 100
const SAMPLE_RETENTION_MS = 2000

const buffers = new Map<string, RemoteSample[]>()

export function ingestSnapshot(players: readonly PlayerTransform[], receivedAt = performance.now()): void {
  const presentIds = new Set<string>()

  for (const player of players) {
    presentIds.add(player.id)
    let samples = buffers.get(player.id)
    if (!samples) {
      samples = []
      buffers.set(player.id, samples)
    }
    samples.push({
      at: receivedAt,
      x: player.position.x,
      y: player.position.y,
      z: player.position.z,
      yaw: player.yaw,
      alive: player.alive,
      armed: player.armed,
    })

    // Keep one sample older than the render window so there is always a pair
    // to interpolate between, while dropping ancient history.
    const cutoff = receivedAt - SAMPLE_RETENTION_MS
    while (samples.length > 2 && (samples[0]?.at ?? receivedAt) < cutoff) {
      samples.shift()
    }
  }

  for (const id of buffers.keys()) {
    if (!presentIds.has(id)) buffers.delete(id)
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpAngle(a: number, b: number, t: number): number {
  const delta = ((((b - a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI
  return a + delta * t
}

export function sampleRemotePlayer(id: string, now = performance.now()): RemoteSample | null {
  const samples = buffers.get(id)
  if (!samples || samples.length === 0) return null
  if (samples.length === 1) return samples[0]!

  const targetTime = now - INTERPOLATION_DELAY_MS
  const first = samples[0]!
  if (targetTime <= first.at) return first

  for (let index = 0; index < samples.length - 1; index++) {
    const older = samples[index]!
    const newer = samples[index + 1]!
    if (targetTime > newer.at) continue

    const span = newer.at - older.at
    const t = span <= 0 ? 1 : Math.min(1, Math.max(0, (targetTime - older.at) / span))
    return {
      at: targetTime,
      x: lerp(older.x, newer.x, t),
      y: lerp(older.y, newer.y, t),
      z: lerp(older.z, newer.z, t),
      yaw: lerpAngle(older.yaw, newer.yaw, t),
      alive: newer.alive,
      armed: newer.armed,
    }
  }

  return samples[samples.length - 1]!
}

/** Replaces a player's buffered history with an instant spawn, avoiding a glide from their death spot. */
export function resetRemotePlayerPosition(id: string, x: number, y: number, z: number): void {
  buffers.set(id, [
    {
      at: performance.now(),
      x,
      y,
      z,
      yaw: 0,
      alive: true,
      armed: false,
    },
  ])
}

export function resetRemotePlayers(): void {
  buffers.clear()
}
