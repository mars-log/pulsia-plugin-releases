import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildChannelPublication } from '../scripts/channel-patches.mjs'
import { DIRECTORY_FORMAT, sha256, snapshotSha256 } from '../scripts/channel-directory-format.mjs'
import { generateChannelDirectory } from '../scripts/generate-channel-directory.mjs'

const now = new Date('2026-12-07T06:45:00Z')

function snapshot(revision = 1) {
  let channels = ['alpha', 'beta', 'gamma', 'delta'].map(name => ({
    channelId: 'com.example.' + name, title: name, state: 'active', revision: 1,
    publisher: { publisherId: 'com.example', kind: 'personal' }, ownerPublisherId: 'com.example',
    pluginIds: [], repositories: [], summary: name.repeat(40), icon: null
  }))
  return { format: DIRECTORY_FORMAT, revision, channels }
}

function changed(before, revision) {
  let after = structuredClone(before)
  after.revision = revision
  after.channels[0].title = 'alpha ' + revision
  after.channels[0].revision = revision
  return after
}

test('publisher calculates the digest from the Core fixture', async () => {
  let fixturePath = new URL('./fixtures/channel-directory-digest.json', import.meta.url)
  let { input, sha256: expected } = JSON.parse(await readFile(fixturePath, 'utf8'))
  assert.equal(snapshotSha256(input), expected)
  assert.equal(snapshotSha256({ ...input, generatedAt: 'new time', channels: [...input.channels].reverse() }), expected)
})

test('publishes complete initial files, then one changed channel and stable bytes when only generatedAt changes', async (t) => {
  let root = await mkdtemp(join(tmpdir(), 'pulsia-channel-publication-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  let first = snapshot()
  first.channels[0].icon = 'channels/com.example.alpha/icon.png'
  assert.equal(await generateChannelDirectory({ root, exported: first, now }), true)
  assert.equal(JSON.parse(await readFile(join(root, 'pulsia-channels.json'), 'utf8')).channels[0].icon, null)
  first.channels[0].icon = null
  let indexPath = join(root, 'channels/patches/index.json')
  let firstIndex = JSON.parse(await readFile(indexPath, 'utf8'))
  assert.deepEqual(firstIndex.patches, [])
  assert.equal(firstIndex.oldestRevision, 1)
  let next = changed(first, 4)
  assert.equal(await generateChannelDirectory({ root, exported: next, now }), true)
  let indexBytes = await readFile(indexPath)
  let index = JSON.parse(indexBytes)
  let metadata = index.patches[0]
  let patchBytes = await readFile(join(root, metadata.path))
  assert.equal(sha256(patchBytes), metadata.sha256)
  assert.equal(patchBytes.length, metadata.size)
  assert.deepEqual(JSON.parse(patchBytes).upserts, [next.channels[0]])
  assert.equal(await generateChannelDirectory({ root, exported: { ...next, generatedAt: 'new time' }, now }), false)
  assert.deepEqual(await readFile(indexPath), indexBytes)
  next.channels[0].publisher.accountId = 'internal-account'
  await assert.rejects(generateChannelDirectory({ root, exported: next, now }), /outside the public format/u)
  assert.deepEqual(await readFile(indexPath), indexBytes)
})

test('a larger change drops the previous chain and rejects rollback and same-revision changes', () => {
  let first = snapshot()
  let previous = changed(first, 4)
  let index = buildChannelPublication(first, null, previous, now).index
  let after = { ...previous, revision: 5, channels: previous.channels.map(channel => ({ ...channel, title: channel.title + ' new', revision: 5 })) }
  let publication = buildChannelPublication(previous, index, after, now)
  assert.equal(publication.patch, null)
  assert.deepEqual(publication.index.patches, [])
  assert.equal(publication.index.oldestRevision, 5)
  assert.deepEqual(publication.removedPaths, [index.patches[0].path])
  assert.throws(() => buildChannelPublication(previous, index, { ...after, revision: 4 }, now), /without increasing/u)
  assert.throws(() => buildChannelPublication(previous, index, first, now), /without increasing/u)
})

test('patch retention applies both the 200 item limit and 30 day limit', () => {
  let prior = snapshot()
  let index = null
  for (let revision = 2; revision <= 203; revision += 1) {
    let next = changed(prior, revision)
    index = buildChannelPublication(prior, index, next, now).index
    prior = next
  }
  assert.equal(index.patches.length, 200)
  assert.equal(index.oldestRevision, 3)
  let later = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000)
  let publication = buildChannelPublication(prior, index, changed(prior, 204), later)
  assert.equal(publication.index.patches.length, 1)
  assert.equal(publication.index.oldestRevision, 203)
  assert.equal(publication.removedPaths.length, 200)
})
