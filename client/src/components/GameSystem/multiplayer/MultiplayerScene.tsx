import RemotePlayers from './RemotePlayers'
import MultiplayerGunPickups from './MultiplayerGunPickups'
import RemoteShotEffects from './RemoteShotEffects'

/** R3F scene contents that only exist inside an open-map multiplayer session. */
export default function MultiplayerScene() {
  return (
    <>
      <RemotePlayers />
      <MultiplayerGunPickups />
      <RemoteShotEffects />
    </>
  )
}
