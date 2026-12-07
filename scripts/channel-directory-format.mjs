import { createHash } from 'node:crypto'

export const DIRECTORY_FORMAT = 'pulsia-channel-directory-v1'
export const INDEX_FORMAT = 'pulsia-channel-patches-v1'
export const PATCH_FORMAT = 'pulsia-channel-patch-v1'

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function snapshotSha256(snapshot) {
  let { generatedAt, ...value } = snapshot
  let channels = [...value.channels].sort(function byId(left, right) {
    if (left.channelId === right.channelId) {
      return 0
    }
    return left.channelId < right.channelId ? -1 : 1
  })
  return sha256(sortedJson({ ...value, channels }))
}

export function sortedJson(value) {
  if (Array.isArray(value)) {
    return '[' + value.map(sortedJson).join(',') + ']'
  }
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(function field(key) {
      return JSON.stringify(key) + ':' + sortedJson(value[key])
    }).join(',') + '}'
  }
  return JSON.stringify(value)
}

export function validRevision(value) {
  return Number.isSafeInteger(value) && value >= 0
}

export function validSnapshot(snapshot) {
  if (snapshot?.format !== DIRECTORY_FORMAT || !validRevision(snapshot.revision) || !Array.isArray(snapshot.channels)) {
    return false
  }
  let ids = new Set()
  for (let channel of snapshot.channels) {
    if (typeof channel?.channelId !== 'string' || !channel.channelId || ids.has(channel.channelId)) {
      return false
    }
    ids.add(channel.channelId)
  }
  return true
}

export function patchPath(from, to) {
  return 'channels/patches/' + from + '-' + to + '.json'
}
