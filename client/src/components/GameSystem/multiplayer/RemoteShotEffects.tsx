import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Howl } from 'howler'
import { SFX_REGISTRY } from '../../World/sfx/sfxRegistry'
import { usePlayerStore } from '../../../store/playerStore'
import { subscribeRemoteShots } from '../../../multiplayer/shotEvents'
import type { Vec3 } from '../../../sharedTypes/multiplayer/multiplayer.model'

const TRACER_LIFETIME_MS = 90
const TRACER_RADIUS = 0.018
const MUZZLE_FLASH_RADIUS = 0.11
const MAX_VISIBLE_SHOTS = 24
const TRACER_UP = new THREE.Vector3(0, 1, 0)

interface ActiveShot {
  key: number
  origin: Vec3
  end: Vec3
}

function ShotTracer({ origin, end }: { origin: Vec3; end: Vec3 }) {
  const transform = useMemo(() => {
    const start = new THREE.Vector3(origin.x, origin.y, origin.z)
    const finish = new THREE.Vector3(end.x, end.y, end.z)
    const span = finish.clone().sub(start)
    const length = span.length()
    const midpoint = start.clone().addScaledVector(span, 0.5)
    const quaternion = new THREE.Quaternion()
    if (length > 0.001) {
      quaternion.setFromUnitVectors(TRACER_UP, span.clone().normalize())
    }
    return { midpoint, quaternion, length }
  }, [origin, end])

  return (
    <group>
      <mesh position={[origin.x, origin.y, origin.z]}>
        <sphereGeometry args={[MUZZLE_FLASH_RADIUS, 8, 8]} />
        <meshBasicMaterial
          color="#ffcf87"
          transparent
          opacity={0.85}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {transform.length > 0.001 && (
        <mesh position={transform.midpoint} quaternion={transform.quaternion} scale={[1, transform.length, 1]}>
          <cylinderGeometry args={[TRACER_RADIUS, TRACER_RADIUS, 1, 6, 1, true]} />
          <meshBasicMaterial
            color="#ffd98a"
            transparent
            opacity={0.8}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  )
}

/** Renders short-lived tracers, muzzle flashes, and gunshot audio for other players' shots. */
export default function RemoteShotEffects() {
  const [shots, setShots] = useState<ActiveShot[]>([])
  const shotSoundRef = useRef<Howl | null>(null)
  const nextKeyRef = useRef(0)

  useEffect(() => {
    const sound = new Howl({ src: [SFX_REGISTRY.weapon[0]], volume: 0.5, preload: true })
    shotSoundRef.current = sound
    return () => {
      sound.unload()
      shotSoundRef.current = null
    }
  }, [])

  useEffect(() => {
    const timers = new Set<number>()

    const unsubscribe = subscribeRemoteShots((shot) => {
      nextKeyRef.current += 1
      const key = nextKeyRef.current
      setShots((current) => [...current.slice(-(MAX_VISIBLE_SHOTS - 1)), { key, origin: shot.origin, end: shot.end }])

      const listenerPosition = usePlayerStore.getState().position
      const distance = Math.hypot(
        shot.origin.x - listenerPosition.x,
        shot.origin.y - listenerPosition.y,
        shot.origin.z - listenerPosition.z,
      )
      const sound = shotSoundRef.current
      if (sound) {
        sound.volume(THREE.MathUtils.clamp(1 - distance / 160, 0.06, 0.6))
        sound.play()
      }

      const timer = window.setTimeout(() => {
        timers.delete(timer)
        setShots((current) => current.filter((activeShot) => activeShot.key !== key))
      }, TRACER_LIFETIME_MS)
      timers.add(timer)
    })

    return () => {
      unsubscribe()
      for (const timer of timers) window.clearTimeout(timer)
      timers.clear()
    }
  }, [])

  return (
    <>
      {shots.map((shot) => (
        <ShotTracer key={shot.key} origin={shot.origin} end={shot.end} />
      ))}
    </>
  )
}
