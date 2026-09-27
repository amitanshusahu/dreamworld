const BASE_URL = "http://r2.geckostack.store"
const MODEL_PATH = `${BASE_URL}/models`

const assetUrl = {
  // creatures
  animated_bird_pigeon: `${MODEL_PATH}/creatures/animated_bird_pigeon.glb`,
  'animated-haunted-zombie': `${MODEL_PATH}/creatures/animated-haunted-zombie.glb`,
  horse: `${MODEL_PATH}/creatures/horse.glb`,
  deer: `${MODEL_PATH}/creatures/deer.glb`,
  forest_guardian: `${MODEL_PATH}/creatures/forest_guardian.glb`,
  girl_nilou: `${MODEL_PATH}/creatures/girl_nilou.glb`,
  phoenix_bird: `${MODEL_PATH}/creatures/phoenix_bird.glb`,
  skeleton_dragon: `${MODEL_PATH}/creatures/skeleton_dragon.glb`,
  the_human_deer_animated_horror: `${MODEL_PATH}/creatures/the_human_deer_animated_horror.glb`,
  unicorn: `${MODEL_PATH}/creatures/unicorn.glb`,
  girl_yelan: `${MODEL_PATH}/creatures/girl_yelan.glb`,

  // maps
  stronghold: `${MODEL_PATH}/map/the_last_stronghold_animated_floating.glb`,
  stronghold_collider: `${MODEL_PATH}/map/the_last_stronghold_animated_floating_collider.glb`,
  mobile_home: `${MODEL_PATH}/map/mobile_home_with_collider.glb`,

  // fantasy
  blue_scrub_bush: `${MODEL_PATH}/fantacy/blue_scrub_bush.glb`,
  'glowing-big-mushroom': `${MODEL_PATH}/fantacy/glowing-big-mushroom.glb`,

} as const

export type AssetName = keyof typeof assetUrl

export const getAssetUrl = (name: AssetName): string => assetUrl[name]