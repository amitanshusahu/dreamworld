import { useEffect, useState, type ReactNode } from 'react'
import { ArrowClockwiseIcon, PlayIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { useMultiplayerStore, type MultiplayerStatus } from '../../../store/multiplayerStore'
import { usePlayerHudStore } from '../../../store/playerHudStore'
import { retryMultiplayerConnection } from '../../../multiplayer/socket'
import {
  MAX_PLAYERS_PER_ROOM,
  PLAYER_MAX_HP,
} from '../../../sharedTypes/multiplayer/multiplayer.model'
import type { PlayerRosterEntry } from '../../../sharedTypes/multiplayer/multiplayer.model'

function requestPointerLock(): void {
  const canvas = document.querySelector('#root canvas')
  if (!(canvas instanceof HTMLCanvasElement)) return
  const lockRequest = canvas.requestPointerLock() as unknown as Promise<void> | undefined
  if (lockRequest && typeof lockRequest.catch === 'function') lockRequest.catch(() => {})
}

function Crosshair() {
  return (
    <div className='pointer-events-none absolute left-1/2 top-1/2 z-10 h-8 w-8 -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]'>
      <span className='absolute left-1/2 top-1/2 h-[3px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/95' />
      <span className='absolute left-1/2 top-0 h-2.5 w-[2px] -translate-x-1/2 rounded-full bg-white/80' />
      <span className='absolute bottom-0 left-1/2 h-2.5 w-[2px] -translate-x-1/2 rounded-full bg-white/80' />
      <span className='absolute left-0 top-1/2 h-[2px] w-2.5 -translate-y-1/2 rounded-full bg-white/80' />
      <span className='absolute right-0 top-1/2 h-[2px] w-2.5 -translate-y-1/2 rounded-full bg-white/80' />
    </div>
  )
}

function Key({ children }: { children: string }) {
  return (
    <kbd className='rounded-md border border-white/15 bg-white/5 px-1.5 py-0.5 font-sans text-[10px] font-medium leading-none text-white/70'>
      {children}
    </kbd>
  )
}

function ControlHint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className='flex items-center gap-1.5'>
      <span className='flex items-center gap-1'>
        {keys.map((key) => (
          <Key key={key}>{key}</Key>
        ))}
      </span>
      {label}
    </span>
  )
}

function Spinner() {
  return <div className='h-8 w-8 animate-spin rounded-full border-2 border-white/15 border-t-white/80' />
}

interface LeaderboardProps {
  players: PlayerRosterEntry[]
  selfId: string | null
}

/** Persistent side panel: everyone currently in the room and their kill score. */
function Leaderboard({ players, selfId }: LeaderboardProps) {
  return (
    <aside className='pointer-events-auto absolute right-4 top-20 z-50 w-56 overflow-hidden rounded-2xl border border-white/10 bg-black/60 shadow-2xl backdrop-blur-xl sm:right-5 sm:top-24 sm:w-64'>
      <div className='flex items-center justify-between border-b border-white/10 px-3.5 py-2.5'>
        <span className='font-mono text-[10.5px] font-semibold uppercase tracking-[0.22em] text-white/55'>
          Arena
        </span>
        <span className='font-mono text-[11px] tabular-nums text-white/45'>
          {players.length}/{MAX_PLAYERS_PER_ROOM}
        </span>
      </div>

      {players.length === 0 ? (
        <p className='px-3.5 py-4 text-[12px] text-white/45'>Waiting for players…</p>
      ) : (
        <ol className='max-h-[46vh] space-y-0.5 overflow-y-auto p-1.5'>
          {players.map((player, index) => {
            const isSelf = player.id === selfId
            return (
              <li
                key={player.id}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 ${
                  isSelf ? 'bg-white/10' : ''
                }`}
              >
                <span className='w-4 shrink-0 text-right font-mono text-[10px] text-white/35'>
                  {index + 1}
                </span>
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    player.alive ? 'bg-emerald-400' : 'bg-white/20'
                  }`}
                />
                <span
                  className={`min-w-0 flex-1 truncate text-[12.5px] font-medium ${
                    player.alive ? 'text-white/90' : 'text-white/40 line-through'
                  }`}
                >
                  {player.name}
                  {isSelf ? ' (you)' : ''}
                </span>
                <span className='shrink-0 font-mono text-[11.5px] font-semibold tabular-nums text-amber-200/90'>
                  {player.score}
                </span>
              </li>
            )
          })}
        </ol>
      )}

      <div className='border-t border-white/10 px-3.5 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-white/35'>
        20 rifles · +1 per kill
      </div>
    </aside>
  )
}

interface OverlayShellProps {
  children: ReactNode
  onClick?: () => void
}

function OverlayShell({ children, onClick }: OverlayShellProps) {
  return (
    <div
      onClick={onClick}
      className={`absolute inset-0 z-10 flex select-none flex-col items-center justify-center gap-5 overflow-y-auto bg-gradient-to-b from-black/85 via-black/65 to-black/85 px-6 py-10 text-center backdrop-blur-sm ${
        onClick ? 'cursor-pointer' : ''
      }`}
    >
      {children}
    </div>
  )
}

function ConnectionOverlay({ status, error }: { status: MultiplayerStatus; error: string | null }) {
  const reconnecting = status === 'reconnecting'
  const failed = status === 'error'

  return (
    <OverlayShell>
      {failed ? (
        <WarningCircleIcon className='h-9 w-9 text-red-300/75' />
      ) : reconnecting && error ? (
        <WarningCircleIcon className='h-9 w-9 text-amber-300/75' />
      ) : (
        <Spinner />
      )}
      <div className='flex flex-col items-center gap-1.5'>
        <h1 className='font-mono text-xl font-semibold tracking-tight text-white'>
          {failed ? 'Could not join arena' : reconnecting ? 'Reconnecting…' : 'Joining arena…'}
        </h1>
        <p className='max-w-md text-[13px] leading-relaxed text-white/50'>
          {failed
            ? error ?? 'The room is unavailable right now.'
            : reconnecting
              ? error
                ? `Connection problem: ${error}. Retrying automatically.`
                : 'Connection lost. Finding you a room again.'
              : 'Unlocking a room for this dream. Up to 20 dreamers can share one match.'}
        </p>
      </div>
      {failed && (
        <button
          type='button'
          onClick={() => {
            useMultiplayerStore.getState().beginConnect()
            retryMultiplayerConnection()
          }}
          className='pointer-events-auto flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-5 py-2.5 font-mono text-[13px] font-medium text-white shadow-2xl transition-colors hover:bg-white/20'
        >
          <ArrowClockwiseIcon className='h-3.5 w-3.5' weight='fill' />
          Try again
        </button>
      )}
    </OverlayShell>
  )
}

interface StartOverlayProps {
  selfName: string | null
  canPlay: boolean
}

function StartOverlay({ selfName, canPlay }: StartOverlayProps) {
  return (
    <OverlayShell onClick={canPlay ? requestPointerLock : undefined}>
      <div className='flex flex-col items-center gap-2'>
        <span className='font-mono text-[11px] font-semibold uppercase tracking-[0.36em] text-amber-200/70'>
          Multiplayer arena
        </span>
        <h1 className='font-mono text-2xl font-semibold tracking-tight text-white'>
          {selfName ? `You are ${selfName}` : 'Open arena'}
        </h1>
        <p className='max-w-md text-[13px] leading-relaxed text-white/50'>
          Grab a rifle, hunt rival dreamers, and earn a point for every elimination.
          The room holds 20 players and 20 rifles — the next arrival opens a new room.
        </p>
      </div>

      {canPlay ? (
        <>
          <span className='flex items-center gap-2.5 rounded-full border border-white/15 bg-white/10 px-5 py-2.5 font-mono text-[13px] font-medium text-white shadow-2xl'>
            <PlayIcon className='h-3.5 w-3.5' weight='fill' />
            Click to play
          </span>

          <div className='flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5 text-[11px] text-white/40'>
            <ControlHint keys={['W', 'A', 'S', 'D']} label='Move' />
            <ControlHint keys={['Space']} label='Jump' />
            <ControlHint keys={['Shift']} label='Run' />
            <ControlHint keys={['LMB']} label='Shoot' />
            <ControlHint keys={['Esc']} label='Release' />
          </div>

          <p className='text-[11px] tracking-wide text-white/30'>
            You are visible to the room now — standing still is not safe.
          </p>
        </>
      ) : (
        <p className='font-mono text-[12px] uppercase tracking-[0.2em] text-white/40'>Respawning…</p>
      )}
    </OverlayShell>
  )
}

interface DeathOverlayProps {
  killerName: string | null
  remainingSeconds: number
}

function DeathOverlay({ killerName, remainingSeconds }: DeathOverlayProps) {
  return (
    <div className='absolute inset-0 z-40 flex select-none flex-col items-center justify-center gap-5 overflow-hidden bg-black'>
      <img src='/img/wake-up.png' alt='' className='absolute inset-0 h-full w-full object-cover opacity-70' />
      <div className='absolute inset-0 bg-gradient-to-b from-red-950/90 via-black/75 to-black/95' />

      <div className='relative z-10 flex flex-col items-center gap-3 px-6 text-center'>
        <span className='font-mono text-[11px] font-semibold uppercase tracking-[0.4em] text-red-200/70'>
          Eliminated
        </span>
        <h1 className='font-mono text-3xl font-semibold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]'>
          {killerName ? `${killerName} got you` : 'You were eliminated'}
        </h1>
        <p className='text-[13px] text-white/55'>
          Your rifle dropped where you fell. You respawn unarmed.
        </p>
        <div className='mt-3 flex items-center gap-2.5 rounded-full border border-white/15 bg-white/10 px-5 py-2.5 font-mono text-[13px] font-medium text-white shadow-2xl'>
          <span className='h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/20 border-t-white/80' />
          {remainingSeconds > 0 ? `Respawning in ${remainingSeconds}s` : 'Respawning…'}
        </div>
      </div>
    </div>
  )
}

/** HUD for published open-map dreams: arena states, health, crosshair, and the player scoreboard. */
export default function MultiplayerHud() {
  const status = useMultiplayerStore((state) => state.status)
  const error = useMultiplayerStore((state) => state.error)
  const players = useMultiplayerStore((state) => state.players)
  const selfId = useMultiplayerStore((state) => state.selfId)
  const selfName = useMultiplayerStore((state) => state.selfName)
  const death = useMultiplayerStore((state) => state.death)

  const isPointerLocked = usePlayerHudStore((state) => state.isPointerLocked)
  // Countdown text is derived from the death deadline on each render; this
  // ticker only forces a repaint while the overlay is visible.
  const [, setCountdownTick] = useState(0)

  useEffect(() => {
    if (!death) return
    const timer = window.setInterval(() => setCountdownTick((tick) => tick + 1), 200)
    return () => window.clearInterval(timer)
  }, [death])

  const self = selfId ? players.find((player) => player.id === selfId) : undefined
  const selfHp = self?.hp ?? 0
  const selfAlive = self?.alive ?? false
  const selfArmed = self?.armed ?? false
  const remainingSeconds = death ? Math.max(0, Math.ceil((death.respawnAt - Date.now()) / 1000)) : 0

  if (status !== 'connected') {
    return <ConnectionOverlay status={status} error={error} />
  }

  return (
    <>
      <Leaderboard players={players} selfId={selfId} />

      {death ? (
        <DeathOverlay killerName={death.killerName} remainingSeconds={remainingSeconds} />
      ) : !isPointerLocked ? (
        <StartOverlay selfName={selfName} canPlay={selfAlive} />
      ) : (
        <>
          <div className='pointer-events-none absolute left-4 top-20 z-10 drop-shadow-[0_2px_10px_rgba(0,0,0,0.55)] sm:left-5 sm:top-24'>
            <div className='w-56 rounded-2xl border border-white/10 bg-black/50 px-4 py-3 backdrop-blur-xl sm:w-64'>
              <div className='flex items-center justify-between'>
                <span className='font-mono text-[10px] font-semibold uppercase tracking-[0.22em] text-white/50'>
                  Health
                </span>
                <span className='font-mono text-xs tabular-nums text-white/80'>
                  {selfHp}/{PLAYER_MAX_HP}
                </span>
              </div>
              <div className='mt-2 h-1.5 overflow-hidden rounded-full bg-white/10'>
                <div
                  className='h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-300 transition-[width] duration-200'
                  style={{ width: `${Math.max(0, Math.min(100, (selfHp / PLAYER_MAX_HP) * 100))}%` }}
                />
              </div>
              <div className='mt-2 flex items-center justify-between text-[11px] text-white/45'>
                <span>
                  You are <span className='text-white/80'>{selfName}</span>
                </span>
                <span>{selfArmed ? 'Armed' : 'Unarmed'}</span>
              </div>
            </div>
          </div>

          {selfArmed && selfAlive && <Crosshair />}
        </>
      )}
    </>
  )
}
