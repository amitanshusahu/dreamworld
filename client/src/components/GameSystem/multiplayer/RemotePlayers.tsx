import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useMultiplayerStore } from '../../../store/multiplayerStore'
import { sampleRemotePlayer } from '../../../multiplayer/remoteState'

const TAG_WIDTH = 512
const TAG_HEIGHT = 144
const TAG_SCALE: [number, number, number] = [3.2, 0.9, 1]
const TAG_HEIGHT_ABOVE_BODY = 1.55
const AVATAR_COLORS = ['#60a5fa', '#f472b6', '#34d399', '#fbbf24', '#a78bfa', '#fb7185', '#22d3ee', '#c084fc']

function hashString(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  context.beginPath()
  context.moveTo(x + radius, y)
  context.lineTo(x + width - radius, y)
  context.quadraticCurveTo(x + width, y, x + width, y + radius)
  context.lineTo(x + width, y + height - radius)
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  context.lineTo(x + radius, y + height)
  context.quadraticCurveTo(x, y + height, x, y + height - radius)
  context.lineTo(x, y + radius)
  context.quadraticCurveTo(x, y, x + radius, y)
  context.closePath()
}

function drawNameTag(canvas: HTMLCanvasElement, name: string, score: number): void {
  const context = canvas.getContext('2d')
  if (!context) return

  context.clearRect(0, 0, TAG_WIDTH, TAG_HEIGHT)

  context.fillStyle = 'rgba(6, 10, 18, 0.78)'
  roundedRect(context, 12, 8, TAG_WIDTH - 24, TAG_HEIGHT - 16, 26)
  context.fill()
  context.lineWidth = 3
  context.strokeStyle = 'rgba(255, 255, 255, 0.2)'
  context.stroke()

  context.textAlign = 'center'
  context.textBaseline = 'middle'

  let fontSize = 48
  context.font = `700 ${fontSize}px Inter, ui-sans-serif, system-ui, sans-serif`
  while (context.measureText(name).width > TAG_WIDTH - 72 && fontSize > 26) {
    fontSize -= 2
    context.font = `700 ${fontSize}px Inter, ui-sans-serif, system-ui, sans-serif`
  }
  context.fillStyle = '#ffffff'
  context.fillText(name, TAG_WIDTH / 2, 51, TAG_WIDTH - 56)

  context.font = '600 34px ui-monospace, SFMono-Regular, Menlo, monospace'
  context.fillStyle = '#fcd34d'
  context.fillText(`Score ${score}`, TAG_WIDTH / 2, 101)
}

interface RemoteNameTagProps {
  name: string
  score: number
}

function RemoteNameTag({ name, score }: RemoteNameTagProps) {
  const tag = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = TAG_WIDTH
    canvas.height = TAG_HEIGHT
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.generateMipmaps = false
    return { canvas, texture }
  }, [])

  useEffect(() => {
    drawNameTag(tag.canvas, name, score)
    tag.texture.needsUpdate = true
  }, [tag, name, score])

  useEffect(() => () => tag.texture.dispose(), [tag])

  return (
    <sprite position={[0, TAG_HEIGHT_ABOVE_BODY, 0]} scale={TAG_SCALE} renderOrder={5}>
      <spriteMaterial map={tag.texture} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  )
}

interface RemotePlayerProps {
  id: string
  name: string
  score: number
  armed: boolean
}

function RemotePlayer({ id, name, score, armed }: RemotePlayerProps) {
  const groupRef = useRef<THREE.Group>(null)
  const accentColor = useMemo(
    () => AVATAR_COLORS[hashString(id) % AVATAR_COLORS.length] ?? AVATAR_COLORS[0],
    [id],
  )

  useFrame(() => {
    const group = groupRef.current
    if (!group) return

    const sample = sampleRemotePlayer(id)
    if (!sample) {
      group.visible = false
      return
    }

    group.visible = true
    group.position.set(sample.x, sample.y, sample.z)
    group.rotation.y = sample.yaw
  })

  return (
    <group ref={groupRef}>
      {/* Server player position is the centre of a 2m capsule; this avatar is
          laid out from -1 to +1 around the group origin to match it. */}
      <mesh position={[-0.17, -0.6, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.15, 0.72, 10]} />
        <meshStandardMaterial color="#1f2937" roughness={0.85} />
      </mesh>
      <mesh position={[0.17, -0.6, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.15, 0.72, 10]} />
        <meshStandardMaterial color="#1f2937" roughness={0.85} />
      </mesh>

      <mesh position={[0, 0.18, 0]} castShadow>
        <capsuleGeometry args={[0.34, 0.58, 6, 12]} />
        <meshStandardMaterial color={accentColor} roughness={0.6} metalness={0.1} />
      </mesh>

      <mesh position={[-0.44, 0.28, 0]} castShadow>
        <capsuleGeometry args={[0.11, 0.46, 4, 8]} />
        <meshStandardMaterial color={accentColor} roughness={0.7} />
      </mesh>
      <mesh position={[0.44, 0.28, 0]} castShadow>
        <capsuleGeometry args={[0.11, 0.46, 4, 8]} />
        <meshStandardMaterial color={accentColor} roughness={0.7} />
      </mesh>

      <mesh position={[0, 0.9, 0]} castShadow>
        <sphereGeometry args={[0.23, 14, 12]} />
        <meshStandardMaterial color="#f1c7a4" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.99, 0.02]} castShadow>
        <sphereGeometry args={[0.235, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
        <meshStandardMaterial color="#111827" roughness={0.9} />
      </mesh>

      {armed && (
        <group position={[0.34, 0.24, -0.32]}>
          <mesh castShadow>
            <boxGeometry args={[0.11, 0.15, 0.72]} />
            <meshStandardMaterial color="#111827" roughness={0.55} metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.02, -0.52]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.035, 0.035, 0.46, 8]} />
            <meshStandardMaterial color="#0b0f19" roughness={0.4} metalness={0.7} />
          </mesh>
          <mesh position={[0, -0.15, 0.04]} castShadow>
            <boxGeometry args={[0.09, 0.24, 0.13]} />
            <meshStandardMaterial color="#1f2937" roughness={0.5} metalness={0.5} />
          </mesh>
        </group>
      )}

      <RemoteNameTag name={name} score={score} />
    </group>
  )
}

/** Other players in the local room, interpolated from server snapshots. */
export default function RemotePlayers() {
  const players = useMultiplayerStore((state) => state.players)
  const selfId = useMultiplayerStore((state) => state.selfId)

  return (
    <>
      {players
        .filter((player) => player.id !== selfId && player.alive)
        .map((player) => (
          <RemotePlayer
            key={player.id}
            id={player.id}
            name={player.name}
            score={player.score}
            armed={player.armed}
          />
        ))}
    </>
  )
}
