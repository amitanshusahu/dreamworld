import { Suspense, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Model as M4A1Gun } from '../../Rendering/models/weapon/M4A1Gun'
import { useMultiplayerStore } from '../../../store/multiplayerStore'
import { usePlayerStore } from '../../../store/playerStore'
import { sendGunPickup } from '../../../multiplayer/socket'
import {
  GUN_PICKUP_RADIUS,
  type GunNetworkState,
} from '../../../sharedTypes/multiplayer/multiplayer.model'

/** How often a nearby client asks the server for the same pickup. */
const PICKUP_REQUEST_INTERVAL_MS = 250
const GUN_MODEL_BASE_Y = 2.05
const GUN_BOB_HEIGHT = 0.1
const GUN_BOB_SPEED = 1.6

interface GunPickupProps {
  gun: GunNetworkState
}

function MultiplayerGunPickup({ gun }: GunPickupProps) {
  const groupRef = useRef<THREE.Group>(null)
  const lastRequestAtRef = useRef(0)

  useFrame((state) => {
    const group = groupRef.current
    if (!group) return

    const elapsed = state.clock.getElapsedTime()
    group.position.y = GUN_MODEL_BASE_Y + Math.sin(elapsed * GUN_BOB_SPEED + gun.id * 0.7) * GUN_BOB_HEIGHT

    const now = performance.now()
    if (now - lastRequestAtRef.current < PICKUP_REQUEST_INTERVAL_MS) return

    const multiplayer = useMultiplayerStore.getState()
    if (multiplayer.status !== 'connected') return
    const self = multiplayer.players.find((player) => player.id === multiplayer.selfId)
    if (!self?.alive || self.armed) return

    const playerPosition = usePlayerStore.getState().position
    const dx = playerPosition.x - gun.position.x
    const dz = playerPosition.z - gun.position.z
    if (dx * dx + dz * dz > GUN_PICKUP_RADIUS * GUN_PICKUP_RADIUS) return

    lastRequestAtRef.current = now
    sendGunPickup(gun.id)
  })

  return (
    <group ref={groupRef} position={[gun.position.x, GUN_MODEL_BASE_Y, gun.position.z]}>
      {/* The model's indicator ring sits 2m below its root, so the root is
          raised by 2m to rest the beacon on the ground. Each gun gets its own
          Suspense boundary so streaming the rifle never hides other pickups. */}
      <Suspense fallback={null}>
        <M4A1Gun />
      </Suspense>
    </group>
  )
}

/** Server-owned ground pickups. Taken guns disappear for everyone at once. */
export default function MultiplayerGunPickups() {
  const guns = useMultiplayerStore((state) => state.guns)
  return (
    <>
      {guns
        .filter((gun) => gun.holderId === null)
        .map((gun) => (
          <MultiplayerGunPickup key={gun.id} gun={gun} />
        ))}
    </>
  )
}
