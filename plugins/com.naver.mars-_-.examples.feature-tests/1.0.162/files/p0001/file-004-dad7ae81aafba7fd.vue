<!-- @pulsia-catalog {"id":"test-pack.patch-tester-view","title":"테스터 - 패치 실행","summary":"기능 테스트 플러그인 자기 패치의 상태와 적용을 공용 Core 서비스에 연결함"} -->
<script setup>
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import UiReferenceIcon from '../ui-reference/ui-reference-icon.vue'
import UiReferenceTreeNode from '../ui-reference/ui-reference-tree-node.vue'
import { resolveTreeKeyAction, visibleTreeEntries } from '../ui-reference/ui-reference-tree-model.js'
import { formatBytes, patchTree } from './patch-tree.js'
import './patch-tester.css'

const props = defineProps({ context: Object, invoke: Function })
const ui = inject('pulsia.pluginUi')
const pluginId = props.context.identity.pluginId
const pluginFrame = ref(null)
const pluginSeparator = ref(null)
const frame = ref(null)
const separator = ref(null)
const catalog = ref(null)
const installed = ref(null)
const job = ref(null)
const notice = ref('')
const error = ref('')
const catalogError = ref('')
const installError = ref('')
const copyResult = ref('')
const loading = ref(false)
const busy = ref(false)
const selection = ref('')
const focused = ref('')
const selectedNode = ref('')
const expanded = ref(new Set())
const selectedPluginId = ref(pluginId)
let pluginResizer
let resizer
let timer
let closed = false
const plugins = computed(() => installed.value ? [installed.value] : [])
const selectedPlugin = computed(() => plugins.value.find(plugin => plugin.id === selectedPluginId.value))
const installPath = computed(() => selectedPlugin.value?.rootPath || '')
const activePatch = computed(() => selectedPlugin.value?.installationSource?.patch?.patchId || '')
const roots = computed(() => patchTree(catalog.value?.patches || [], activePatch.value))
const visible = computed(() => visibleTreeEntries(roots.value, expanded.value))
const selected = computed(() => catalog.value?.patches.find(item => item.patchId === selection.value))
const selectedFile = computed(() => visible.value.find(item => item.node.id === selectedNode.value)?.node.file)
const selectedJob = computed(() => job.value?.patchId === selection.value ? job.value : null)
const running = computed(() => busy.value || ['checking', 'downloading', 'applying', 'committing'].includes(job.value?.state))
const actionLabel = computed(() => {
  if (selectedJob.value?.state === 'activation-failed') return '플러그인 다시 시작'
  if (selectedJob.value?.state === 'paused') return '다운로드 이어서 적용'
  if (selectedJob.value?.state === 'ready') return '준비한 패치 적용'
  return '패치 받고 적용'
})
const progress = computed(() => selectedJob.value?.totalBytes > 0
  ? Math.max(0, Math.min(100, Math.floor(selectedJob.value.receivedBytes * 100 / selectedJob.value.totalBytes))) : null)
const stateLabel = computed(() => ({
  available: '다운로드 대기', checking: '파일 확인 중', downloading: '패치 파일 다운로드 중',
  ready: '다운로드 및 검사 완료', applying: '파일 교체 중', committing: '적용 기록 확인 중',
  applied: '적용 완료', paused: '다운로드 일시정지', canceled: '다운로드 취소',
  'pending-restart': 'Pulsia를 다시 열면 적용', 'activation-failed': '파일 적용 완료 · 플러그인 시작 실패',
  failed: '패치 실패', 'recovery-required': '파일 복구 필요'
})[selectedJob.value?.state] || (running.value ? '선택한 패치 확인 중' : '')
  || (selected.value && activePatch.value === selection.value ? '적용 완료' : ''))

async function updates(action) {
  const response = await ui.useWorkbench('plugins', { action, pluginId })
  return response.value
}

async function patchStatus() {
  const snapshot = await updates('updateStatus')
  return snapshot?.patches?.find(row => row.pluginId === pluginId) || null
}

async function readInstalled() {
  // ID를 지정한 요약 조회는 설치 출처의 패치 정보를 생략함.
  const response = await ui.useWorkbench('plugins', { action: 'status' })
  const current = response.value?.buyerReleases?.find(row => row.id === pluginId && row.active)
  if (!closed) installed.value = current || null
}

async function copyInstallPath() {
  if (!installPath.value) return
  copyResult.value = ''
  try {
    await navigator.clipboard.writeText(installPath.value)
    if (!closed) copyResult.value = '설치 경로를 복사했습니다.'
  } catch {
    if (!closed) copyResult.value = '설치 경로를 복사하지 못했습니다. 경로를 선택해서 복사하세요.'
  }
}

function chooseDefault(patchId) {
  if (!patchId) return
  selection.value = focused.value = selectedNode.value = patchId
  expanded.value = new Set([patchId])
}

async function refresh() {
  if (loading.value || closed) return
  loading.value = true
  catalogError.value = ''
  try {
    const [result, status, install] = await Promise.allSettled([props.invoke('getPatchTesterCatalog'), patchStatus(), readInstalled()])
    if (closed) return
    installError.value = install.status === 'rejected' ? '플러그인 설치 정보를 확인하지 못했습니다.' : ''
    if (status.status === 'fulfilled' && (status.value || job.value?.state !== 'applied')) job.value = status.value
    if (result.status === 'rejected') throw result.reason
    catalog.value = result.value
    if (!catalog.value.patches.some(item => item.patchId === selection.value)) chooseDefault(catalog.value.latest)
  } catch (cause) {
    if (!closed) catalogError.value = cause?.message || '패치 목록을 읽지 못했습니다.'
  } finally {
    if (!closed) loading.value = false
  }
}

async function readProgress() {
  if (closed) return
  try {
    const status = await patchStatus()
    if (!closed && status) job.value = status
  } catch { /* 진행 조회가 다운로드에 영향을 주지 않음. */ }
  if (!closed && running.value) timer = setTimeout(readProgress, 180)
}

async function runPatch() {
  const target = selected.value
  if (!target || target.patchId !== catalog.value.latest || running.value || loading.value) return
  busy.value = true
  error.value = notice.value = ''
  clearTimeout(timer)
  timer = setTimeout(readProgress, 180)
  try {
    const checked = await updates('checkUpdates')
    if (checked?.updates?.some(row => row.pluginId === pluginId && row.kind !== 'file-patch')) {
      throw new Error('더 새 정식 릴리즈가 있습니다. 스토어에서 정식 버전을 먼저 업데이트하세요.')
    }
    const offered = checked?.patches?.find(row => row.pluginId === pluginId)
    if (offered?.patchId !== target.patchId) {
      await refresh()
      throw new Error(checked?.issues?.find(row => row.pluginId === pluginId)?.message
        || 'Core의 패치 확인 결과가 목록과 다릅니다. 잠시 뒤 다시 확인하세요.')
    }
    const outcome = await updates('prepareUpdate')
    if (closed) return
    if (outcome?.kind !== 'file-patch' || outcome.patchId !== target.patchId) {
      throw new Error('선택한 패치의 적용 결과를 찾지 못했습니다. 현재 상태를 확인하세요.')
    }
    job.value = outcome
    if (job.value.state === 'pending-restart') notice.value = '패치가 준비됐습니다. Pulsia를 종료하고 다시 열면 적용됩니다.'
    else if (job.value.state === 'applied') notice.value = '패치 파일을 적용했습니다.'
    else if (job.value.state === 'activation-failed') error.value = '파일을 적용했지만 플러그인을 시작하지 못했습니다. 다시 시작을 눌러 재시도하세요.'
  } catch (cause) {
    if (!closed) error.value = cause?.message || '패치 상태를 확인하지 못했습니다.'
  } finally {
    if (!closed) {
      busy.value = false
      clearTimeout(timer)
      await refresh()
      if (job.value?.state === 'applied' && activePatch.value === target.patchId) error.value = ''
    }
  }
}

function toggle(id, value) {
  const next = new Set(expanded.value)
  if (value) next.add(id)
  else next.delete(id)
  expanded.value = next
}

function activate(node) {
  selection.value = node.patchId
  selectedNode.value = node.id
}

function toggleFolder(node) {
  toggle(node.id, !expanded.value.has(node.id))
}

async function openFile(node) {
  if (!node?.file) return
  try {
    await ui.useWorkbench('plugins', {
      action: 'openView', pluginId, viewId: 'pulsia.test-pack.patch-file-view', reveal: true,
      title: node.name, workId: node.id,
      resource: { patchId: node.patchId, path: node.file.path }
    })
  } catch (cause) {
    if (!closed) error.value = cause?.message || '파일 탭을 열지 못했습니다.'
  }
}

function openFromTree(event) {
  if (event.target.closest('.ui-reference-tree-chevron')) return
  const id = event.target.closest('[data-tree-node]')?.dataset.treeNode
  const node = visible.value.find(item => item.node.id === id)?.node
  if (!node) return
  if (node.kind === 'folder') toggleFolder(node)
  else void openFile(node)
}

async function keydown(node, event) {
  const action = resolveTreeKeyAction({ entries: visible.value, node, key: event.key, expandedIds: expanded.value })
  if (!action.handled) return
  event.preventDefault()
  if (action.activate) {
    activate(node)
    if (event.key === 'Enter') {
      if (node.kind === 'folder') toggleFolder(node)
      else void openFile(node)
    }
  }
  if (action.expanded) toggle(action.expanded.id, action.expanded.value)
  if (action.focusId) {
    focused.value = action.focusId
    await nextTick()
    frame.value?.querySelector('[data-tree-node="' + CSS.escape(action.focusId) + '"]')?.focus()
  }
}

onMounted(() => {
  pluginResizer = ui.createSplitResizer({ id: 'patch-plugins-width', handle: pluginSeparator.value, target: pluginFrame.value,
    axis: 'x', variable: '--patch-plugins-width', unit: '%', initialValue: 20, min: 14, max: 34 })
  resizer = ui.createSplitResizer({ id: 'patch-tree-width', handle: separator.value, target: frame.value,
    axis: 'x', variable: '--patch-tree-width', unit: '%', initialValue: 33, min: 22, max: 58 })
  void refresh()
})
onBeforeUnmount(() => {
  closed = true
  clearTimeout(timer)
  pluginResizer?.dispose()
  resizer?.dispose()
})
</script>

<template>
  <section ref="pluginFrame" class="patch-tester">
    <aside class="patch-tester-plugins" aria-label="플러그인 목록">
      <h2>플러그인</h2>
      <button v-for="plugin in plugins" :key="plugin.id" type="button" class="patch-plugin-row"
        :aria-pressed="plugin.id === selectedPluginId" @click="selectedPluginId = plugin.id">
        <span class="patch-plugin-name" :title="plugin.manifest?.displayName || plugin.id">
          {{ plugin.manifest?.displayName || plugin.id }}
        </span>
        <small>{{ plugin.version }}</small>
      </button>
      <p v-if="!plugins.length" class="patch-muted">{{ installError || (loading ? '설치 정보 확인 중' : '설치 정보를 찾을 수 없습니다.') }}</p>
    </aside>
    <div ref="pluginSeparator" class="patch-tester-plugin-separator" role="separator" tabindex="0"
      aria-orientation="vertical" aria-label="플러그인 목록 너비 조절" />
    <div class="patch-tester-browser">
      <header class="patch-tester-summary">
        <dl><div><dt>설치 릴리즈</dt><dd>{{ selectedPlugin?.version || catalog?.baseVersion || '확인 중' }}</dd></div>
          <div><dt>적용된 패치</dt><dd>{{ activePatch || '정식 릴리즈 원본' }}</dd></div>
          <div><dt>최신 공개 패치</dt><dd>{{ catalog?.latest || '—' }}</dd></div></dl>
        <button class="btn compact" type="button" :disabled="loading || running" @click="refresh">
          <UiReferenceIcon name="rotate-ccw" /> 패치 확인
        </button>
      </header>
      <div v-if="catalogError" class="patch-message" role="alert">{{ catalogError }}</div>
      <div ref="frame" class="patch-tester-split">
        <aside class="patch-tester-tree-pane" aria-label="패치 목록">
          <h2>패치 목록</h2>
          <div v-if="roots.length" role="tree" aria-label="패치 버전 및 파일" @dblclick="openFromTree">
            <UiReferenceTreeNode v-for="node in roots" :key="node.id" :node="node" :depth="1"
              :expanded-ids="expanded" :focused-id="focused" :selected-id="selectedNode"
              separate-toggle @activate="activate" @toggle="toggleFolder" @focus-node="focused = $event.id" @keydown-node="keydown" />
          </div>
          <p v-else class="patch-muted">{{ loading ? '공개 패치 목록 확인 중' : '이 릴리즈의 공개 패치가 없습니다.' }}</p>
        </aside>
        <div ref="separator" class="patch-tester-separator" role="separator" tabindex="0"
          aria-orientation="vertical" aria-label="패치 목록 너비 조절" />
        <article class="patch-tester-detail">
          <div class="patch-detail-heading">
            <div><h2>{{ selected?.patchId || '패치 정보' }}</h2>
              <p v-if="selected" class="patch-muted">릴리즈 {{ catalog.baseVersion }} · 파일 {{ selected.files.length }}개</p></div>
            <button v-if="selected && selected.patchId === catalog.latest && (activePatch !== selected.patchId || selectedJob?.state === 'activation-failed')"
              class="btn primary compact" type="button" :disabled="loading || running || selectedJob?.state === 'pending-restart'" @click="runPatch">
              {{ actionLabel }}
            </button>
          </div>
          <p v-if="selected && selected.patchId !== catalog.latest" class="patch-message">
            현재 Pulsia는 최신 공개 패치를 적용합니다. 이 버전의 목록과 파일을 열어 비교할 수 있습니다.
          </p>
          <div v-if="stateLabel || error || notice" class="patch-tester-progress" aria-live="polite">
            <div v-if="stateLabel" class="patch-progress-line">
              <span v-if="running" class="theme-spinner" aria-hidden="true"></span>
              <span>{{ stateLabel }}</span>
              <template v-if="selectedJob?.state === 'downloading' && progress !== null">
                <progress :value="progress" max="100" aria-label="패치 다운로드 진행률" /><span>{{ progress }}%</span>
              </template>
            </div>
            <p v-if="selectedJob?.state === 'downloading'" class="patch-muted">
              {{ formatBytes(selectedJob.receivedBytes) }} / {{ formatBytes(selectedJob.totalBytes) }}
              · {{ selectedJob.completedFiles }} / {{ selectedJob.totalFiles }}개
            </p>
            <p v-if="error || selectedJob?.error?.message" role="alert">{{ error || selectedJob.error.message }}</p>
            <p v-else-if="notice">{{ notice }}</p>
          </div>
          <section v-if="catalog?.sample" class="patch-tester-section">
            <h3>설치 파일 확인</h3>
            <p>{{ catalog.sample.message }}</p>
            <p class="patch-muted">{{ catalog.sample.added || '패치로 추가된 파일 없음' }}</p>
          </section>
          <section class="patch-tester-section">
            <h3>로컬 설치 경로</h3>
            <div v-if="installPath" class="patch-install-path">
              <code>{{ installPath }}</code>
              <button type="button" class="btn compact" title="설치 경로 복사" aria-label="설치 경로 복사" @click="copyInstallPath">
                <UiReferenceIcon name="copy" />
              </button>
            </div>
            <p v-else class="patch-muted">{{ installError || (loading ? '설치 경로 확인 중' : '설치 경로를 찾을 수 없습니다.') }}</p>
            <p v-if="copyResult" class="patch-muted" role="status">{{ copyResult }}</p>
          </section>
          <section v-if="selectedFile" class="patch-tester-section">
            <h3>{{ selectedFile.path }}</h3>
            <p class="patch-muted">{{ formatBytes(selectedFile.size) }} · {{ selectedFile.sha256 }}</p>
            <button class="btn compact" type="button" @click="openFile({ patchId: selection, file: selectedFile, name: selectedFile.path.split('/').at(-1) })">파일 열기</button>
          </section>
          <section v-if="catalog" class="patch-tester-section">
            <h3>배포 원본</h3>
            <code>{{ catalog.source }}</code>
            <p class="patch-muted">공개 목록의 파일 경로·크기·SHA-256을 확인합니다. Core가 바뀐 파일만 내려받아 검사하고 같은 릴리즈에 적용합니다.</p>
          </section>
        </article>
      </div>
    </div>
  </section>
</template>
