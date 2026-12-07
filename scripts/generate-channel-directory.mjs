import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildChannelPublication } from './channel-patches.mjs'
import { patchPath, validRevision, validSnapshot } from './channel-directory-format.mjs'

const snapshotPath = 'pulsia-channels.json'
const indexPath = 'channels/patches/index.json'
const snapshotFields = new Set(['format', 'revision', 'generatedAt', 'channels'])
const channelFields = new Set(['channelId', 'state', 'title', 'summary', 'icon', 'publisher', 'ownerPublisherId',
  'operatorCount', 'repositories', 'pluginIds', 'revision', 'notices'])
const publisherFields = new Set(['publisherId', 'kind', 'domain'])
const noticeFields = new Set(['title', 'body', 'publishedAt'])
const repositoryPattern = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9._-]{1,100}$/iu

export async function generateChannelDirectory({ root, exported, now }) {
  if (!publicExport(exported)) {
    throw new Error('Channel export contains invalid fields or fields outside the public format')
  }
  let previous = await readJson(resolve(root, snapshotPath))
  if (previous !== null && !validSnapshot(previous)) {
    throw new Error('The current channel snapshot is invalid')
  }
  let index = await readJson(resolve(root, indexPath))
  // Publish the default channel artwork until the directory publishes icon files with the snapshot.
  let snapshot = { ...exported, channels: exported.channels.map(channel => ({ ...channel, icon: null })) }
  let publication = buildChannelPublication(previous, index, snapshot, now)
  if (!publication) {
    return false
  }
  await mkdir(dirname(resolve(root, indexPath)), { recursive: true })
  if (publication.patch) {
    await writeFile(resolve(root, publication.patch.metadata.path), publication.patch.bytes)
  }
  await writeFile(resolve(root, snapshotPath), publication.snapshotBytes)
  await writeFile(resolve(root, indexPath), JSON.stringify(publication.index) + '\n')
  for (let item of index?.patches || []) {
    if (validRevision(item.from) && validRevision(item.to) && item.path === patchPath(item.from, item.to)
      && publication.removedPaths.includes(item.path)) {
      await rm(resolve(root, item.path), { force: true })
    }
  }
  return true
}

function publicExport(exported) {
  return validSnapshot(exported) && allowedFields(exported, snapshotFields) && optionalText(exported.generatedAt)
    && exported.channels.every(function publicChannel(channel) {
    return allowedFields(channel, channelFields) && publicPublisher(channel.publisher)
      && validRevision(channel.revision) && channel.revision > 0 && channel.revision <= exported.revision
      && ['active', 'archived'].includes(channel.state) && typeof channel.ownerPublisherId === 'string'
      && typeof channel.title === 'string' && optionalText(channel.summary) && (channel.icon === null || optionalText(channel.icon))
      && (channel.operatorCount === undefined || validRevision(channel.operatorCount))
      && Array.isArray(channel.pluginIds)
      && channel.pluginIds.every(id => typeof id === 'string')
      && Array.isArray(channel.repositories) && channel.repositories.every(repository =>
        typeof repository === 'string' && repositoryPattern.test(repository) && !/\/\.{1,2}$/u.test(repository))
      && (channel.notices === undefined || (Array.isArray(channel.notices)
        && channel.notices.every(publicNotice)))
  })
}

function publicPublisher(publisher) {
  return allowedFields(publisher, publisherFields) && typeof publisher.publisherId === 'string'
    && ['personal', 'domain'].includes(publisher.kind)
    && (publisher.domain === undefined || (publisher.kind === 'domain' && typeof publisher.domain === 'string'))
}

function publicNotice(notice) {
  return allowedFields(notice, noticeFields) && typeof notice.title === 'string' && optionalText(notice.body)
    && typeof notice.publishedAt === 'string' && Number.isFinite(Date.parse(notice.publishedAt))
}

function optionalText(value) {
  return value === undefined || typeof value === 'string'
}

function allowedFields(value, fields) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => fields.has(key))
}

async function readJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null
    }
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let [exportPath] = process.argv.slice(2)
  if (!exportPath) {
    throw new Error('Usage: node scripts/generate-channel-directory.mjs /path/to/channel-export.json')
  }
  let changed = await generateChannelDirectory({ root: process.cwd(), exported: await readJson(exportPath) })
  console.log(changed ? 'Updated the channel directory' : 'The channel directory is unchanged')
}
