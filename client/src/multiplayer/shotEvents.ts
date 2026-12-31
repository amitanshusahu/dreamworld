import type { CombatShotPayload } from '../sharedTypes/multiplayer/multiplayer.model'

type ShotListener = (shot: CombatShotPayload) => void

const listeners = new Set<ShotListener>()

/** Transient remote-shot effects bypass React state so they never re-render the HUD. */
export function publishRemoteShot(shot: CombatShotPayload): void {
  for (const listener of listeners) listener(shot)
}

export function subscribeRemoteShots(listener: ShotListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
