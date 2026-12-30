// A save keeps each dimension's block data in a directory literally named
// `region`. Since 26.1 that sits in `dimensions/minecraft/<dimension>/`; before,
// it was identified by its parent (`DIM-1` = Nether, `DIM1` = End, the world
// folder itself = Overworld). Any other `dimensions/<namespace>/<name>/` belongs
// to a mod or datapack and is none of the three, so it is skipped. Everything
// else in a save — `entities`, `poi`, `playerdata`, `level.dat`, … — is
// irrelevant to a block search and is never read.
//
// `world` is everything above the dimension directory: the save root this file
// belongs to. It exists to catch a selection holding more than one world, which
// would otherwise plot two worlds' overworlds on one map. Picking a folder
// makes that easy to do by accident — `saves/` is one click above the world.
export type RegionPath = { dimension: string; world: string }

const VANILLA: Record<string, string> = {
  'minecraft/overworld': 'overworld',
  'minecraft/the_nether': 'nether',
  'minecraft/the_end': 'end',
}

export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

export function parseRegionPath(name: string): RegionPath | null {
  if (!name.endsWith('.mca') && !name.endsWith('.mcc')) return null
  const parts = name.split('/').filter(Boolean)
  if (parts.length < 2 || parts[parts.length - 2] !== 'region') return null
  if (parts.length >= 5 && parts[parts.length - 5] === 'dimensions') {
    const dimension = VANILLA[parts.slice(-4, -2).join('/')]
    return dimension ? { dimension, world: parts.slice(0, -5).join('/') } : null
  }
  const parent = parts.length >= 3 ? parts[parts.length - 3] : ''
  if (parent === 'DIM-1') return { dimension: 'nether', world: parts.slice(0, -3).join('/') }
  if (parent === 'DIM1') return { dimension: 'end', world: parts.slice(0, -3).join('/') }
  return { dimension: 'overworld', world: parts.slice(0, -2).join('/') }
}
