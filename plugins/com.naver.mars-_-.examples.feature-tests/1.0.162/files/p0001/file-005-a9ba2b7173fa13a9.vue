<script setup>
import { computed } from 'vue'
import UiReferenceIcon from './ui-reference-icon.vue'

defineOptions({ name: 'UiReferenceTreeNode' })

let props = defineProps({
  node: { type: Object, required: true },
  depth: { type: Number, required: true },
  expandedIds: { type: Object, required: true },
  focusedId: { type: String, required: true },
  selectedId: { type: String, required: true },
  separateToggle: Boolean
})
let emit = defineEmits(['activate', 'toggle', 'focus-node', 'keydown-node'])

let isFolder = computed(function folderState() { return props.node.kind === 'folder' })
let isExpanded = computed(function expandedState() { return isFolder.value && props.expandedIds.has(props.node.id) })
let indentation = computed(function indentationLevel() { return Math.max(0, props.depth - 1) })

function activate(event) {
  event.currentTarget.parentElement?.focus({ preventScroll: true })
  emit('activate', props.node)
}

function toggleChevron(event) {
  if (!props.separateToggle || !isFolder.value) return
  event.stopPropagation()
  if (event.detail > 1) return
  event.currentTarget.closest('[role="treeitem"]')?.focus({ preventScroll: true })
  emit('toggle', props.node)
}

function focusNode() {
  emit('focus-node', props.node)
}

function handleKeydown(event) {
  emit('keydown-node', props.node, event)
}

function forwardActivate(node) {
  emit('activate', node)
}

function forwardFocus(node) {
  emit('focus-node', node)
}

function forwardKeydown(node, event) {
  emit('keydown-node', node, event)
}
</script>

<template>
  <div
    class="ui-reference-tree-node"
    role="treeitem"
    :aria-disabled="node.disabled ? 'true' : undefined"
    :aria-expanded="isFolder ? String(isExpanded) : undefined"
    :aria-level="depth"
    :aria-selected="String(selectedId === node.id)"
    :data-tree-node="node.id"
    :tabindex="focusedId === node.id ? 0 : -1"
    @focus="focusNode"
    @keydown.stop="handleKeydown"
  >
    <div class="ui-reference-tree-row" :style="{ '--ui-tree-level': indentation }" @click.stop="activate">
      <span class="ui-reference-tree-chevron" :class="{ 'is-toggle': separateToggle && isFolder }" aria-hidden="true" @click="toggleChevron">
        <UiReferenceIcon v-if="isFolder" name="chevron-right" :class="{ 'is-expanded': isExpanded }" />
      </span>
      <span class="ui-reference-tree-icon" aria-hidden="true"><UiReferenceIcon :name="isFolder ? 'folder' : 'file'" /></span>
      <span class="ui-reference-tree-name" :title="node.name">{{ node.name }}</span>
      <span class="ui-reference-tree-metadata">{{ node.metadata }}</span>
    </div>

    <div v-if="isFolder && isExpanded" role="group">
      <UiReferenceTreeNode
        v-for="child in node.children"
        :key="child.id"
        :node="child"
        :depth="depth + 1"
        :expanded-ids="expandedIds"
        :focused-id="focusedId"
        :selected-id="selectedId"
        :separate-toggle="separateToggle"
        @activate="forwardActivate"
        @toggle="emit('toggle', $event)"
        @focus-node="forwardFocus"
        @keydown-node="forwardKeydown"
      />
      <div v-if="!node.children.length" class="ui-reference-tree-empty" role="none" :style="{ '--ui-tree-level': depth }" @click.stop>
        <span aria-hidden="true"></span><span aria-hidden="true"></span><span>하위 항목 없음</span><span>0</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ui-reference-tree-node { min-width: 0; outline: 0; }
.ui-reference-tree-row,
.ui-reference-tree-empty {
  min-width: 0;
  min-height: var(--control-height);
  display: grid;
  grid-template-columns: 14px 14px minmax(0, 1fr) auto;
  align-items: center;
  gap: 5px;
  padding: 0 7px 0 calc(7px + var(--ui-tree-level) * 16px);
  color: var(--text-muted);
  border-radius: var(--workbench-page-radius);
}
.ui-reference-tree-node:not([aria-disabled="true"]) > .ui-reference-tree-row { cursor: default; }
.ui-reference-tree-node:not([aria-disabled="true"]) > .ui-reference-tree-row:hover { color: var(--text); background: var(--hover); }
.ui-reference-tree-node[aria-selected="true"] > .ui-reference-tree-row { color: var(--text); background: var(--active); font-weight: 650; }
.ui-reference-tree-node[aria-selected="true"] > .ui-reference-tree-row:hover { background: var(--active); }
.ui-reference-tree-node:focus-visible > .ui-reference-tree-row { box-shadow: inset 0 0 0 1px var(--ui-focus-ring); }
.ui-reference-tree-node[aria-disabled="true"] > .ui-reference-tree-row { color: var(--text-muted); cursor: not-allowed; opacity: .55; }
.ui-reference-tree-chevron,
.ui-reference-tree-icon { width: 14px; height: 14px; display: grid; place-items: center; }
.ui-reference-tree-chevron svg,
.ui-reference-tree-icon svg { width: 14px; height: 14px; }
.ui-reference-tree-chevron svg { transition: transform 100ms linear; }
.ui-reference-tree-chevron svg.is-expanded { transform: rotate(90deg); }
.ui-reference-tree-chevron.is-toggle { cursor: pointer; height: 100%; }
.ui-reference-tree-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-reference-tree-metadata { min-width: 36px; color: var(--text-muted); font-size: var(--workbench-page-meta-font-size); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.ui-reference-tree-empty { color: var(--text-muted); font-size: var(--workbench-page-support-font-size); font-style: italic; }
.ui-reference-tree-empty > span:nth-child(3) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-reference-tree-empty > span:last-child { font-size: var(--workbench-page-meta-font-size); font-style: normal; text-align: right; }

@media (prefers-reduced-motion: reduce) {
  .ui-reference-tree-chevron svg { transition: none; }
}
</style>
