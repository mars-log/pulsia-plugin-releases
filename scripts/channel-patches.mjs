import { INDEX_FORMAT, PATCH_FORMAT, patchPath, sha256, snapshotSha256, sortedJson,
  validSnapshot } from './channel-directory-format.mjs'

const keepDays = 30
const keepCount = 200

export function buildChannelPublication(previous, index, snapshot, now = new Date()) {
  if (!validSnapshot(snapshot)) {
    throw new Error('Invalid channel export')
  }
  let digest = snapshotSha256(snapshot)
  if (previous && previous.revision >= snapshot.revision) {
    if (previous.revision === snapshot.revision && snapshotSha256(previous) === digest) {
      return null
    }
    throw new Error('Channel export contents changed without increasing the revision')
  }
  let timestamp = now.toISOString()
  let snapshotBytes = json({ ...snapshot, generatedAt: timestamp })
  let previousPatches = index?.patches || []
  let patch = previous ? buildPatch(previous, snapshot, timestamp, snapshotBytes.length) : null
  let patches = []
  if (patch) {
    let earlier = index?.format === INDEX_FORMAT && index.latestRevision === previous.revision
      && index.snapshotSha256 === snapshotSha256(previous) ? previousPatches : []
    let cutoff = now.getTime() - keepDays * 24 * 60 * 60 * 1000
    patches = [...earlier, patch.metadata].filter(item => Date.parse(item.createdAt) >= cutoff).slice(-keepCount)
    patches = contiguousTail(patches, snapshot.revision)
  }
  return {
    snapshotBytes, patch,
    index: { format: INDEX_FORMAT, latestRevision: snapshot.revision, oldestRevision: patches[0]?.from ?? snapshot.revision,
      snapshotSha256: digest, patches },
    removedPaths: previousPatches.filter(item => !patches.some(kept => kept.path === item.path)).map(item => item.path)
  }
}

function buildPatch(previous, snapshot, createdAt, snapshotSize) {
  let before = new Map(previous.channels.map(channel => [channel.channelId, channel]))
  let upserts = []
  for (let channel of snapshot.channels) {
    let earlier = before.get(channel.channelId)
    if (!earlier || sortedJson(channel) !== sortedJson(earlier)) {
      upserts.push(channel)
    }
    before.delete(channel.channelId)
  }
  let removals = [...before.keys()]
  let changedBytes = Buffer.byteLength(sortedJson({ upserts, removals }))
  if (changedBytes * 2 > snapshotSize) {
    return null
  }
  let from = previous.revision
  let to = snapshot.revision
  let bytes = json({ format: PATCH_FORMAT, from, to, upserts, removals })
  return { bytes, metadata: { from, to, path: patchPath(from, to), sha256: sha256(bytes), size: bytes.length, createdAt } }
}

function contiguousTail(patches, revision) {
  let end = patches.length
  let start = end
  while (start > 0 && patches[start - 1].to === revision) {
    start -= 1
    revision = patches[start].from
  }
  return patches.slice(start, end)
}

function json(value) {
  return Buffer.from(JSON.stringify(value) + '\n')
}
