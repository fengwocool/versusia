<script setup>
import { nextTick, onBeforeUnmount, ref } from 'vue'

const props = defineProps({
  content: { type: String, default: '' },
  title: { type: String, default: '' },
  block: { type: Boolean, default: false },
})

const visible = ref(false)
const triggerRef = ref(null)
const tipRef = ref(null)
const popupStyle = ref({})
let showTimer = null
let hideTimer = null

function updatePosition() {
  const el = triggerRef.value
  if (!el)
    return
  const rect = el.getBoundingClientRect()
  const margin = 8
  const width = Math.min(380, Math.max(220, window.innerWidth - margin * 2))
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))
  const spaceBelow = window.innerHeight - rect.bottom
  const spaceAbove = rect.top
  const tip = tipRef.value
  const estimatedHeight = Math.min((tip?.scrollHeight || 120) + 20, 360)
  const placement = spaceBelow >= estimatedHeight || spaceBelow >= spaceAbove ? 'bottom' : 'top'
  const available = placement === 'bottom' ? spaceBelow - margin * 2 : spaceAbove - margin * 2
  const maxHeight = Math.max(120, Math.min(360, available))
  if (placement === 'bottom') {
    popupStyle.value = {
      left: `${left}px`,
      top: `${rect.bottom + 6}px`,
      width: `${width}px`,
      maxHeight: `${maxHeight}px`,
    }
  }
  else {
    popupStyle.value = {
      left: `${left}px`,
      bottom: `${window.innerHeight - rect.top + 6}px`,
      width: `${width}px`,
      maxHeight: `${maxHeight}px`,
    }
  }
}

function show() {
  if (!props.content)
    return
  clearTimeout(hideTimer)
  clearTimeout(showTimer)
  showTimer = setTimeout(async () => {
    visible.value = true
    await nextTick()
    updatePosition()
  }, 110)
}

function hide() {
  clearTimeout(showTimer)
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    visible.value = false
  }, 140)
}

function keepOpen() {
  clearTimeout(hideTimer)
}

function closeTip() {
  clearTimeout(showTimer)
  clearTimeout(hideTimer)
  visible.value = false
}

function onResize() {
  if (visible.value)
    updatePosition()
}

window.addEventListener('resize', onResize)
window.addEventListener('scroll', onResize, true)

onBeforeUnmount(() => {
  clearTimeout(showTimer)
  clearTimeout(hideTimer)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('scroll', onResize, true)
})
</script>

<template>
  <span
    ref="triggerRef"
    class="hover-tip-root"
    :class="{ block, 'has-content': Boolean(content) }"
    :tabindex="content ? 0 : undefined"
    @mouseenter="show"
    @mouseleave="hide"
    @focusin="show"
    @focusout="hide"
    @mousedown="closeTip"
  >
    <slot />
    <Teleport to="body">
      <div
        v-if="visible && content"
        ref="tipRef"
        class="hover-tip-popup"
        :style="popupStyle"
        @mouseenter="keepOpen"
        @mouseleave="hide"
      >
        <strong v-if="title" class="hover-tip-title">{{ title }}</strong>
        <div class="hover-tip-content">{{ content }}</div>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.hover-tip-root {
  display: inline-flex;
  min-width: 0;
}
.hover-tip-root.block {
  display: block;
  width: 100%;
}
.hover-tip-root.has-content {
  cursor: help;
}
.hover-tip-root:focus {
  outline: none;
}
.hover-tip-root.has-content:focus-visible {
  outline: 1px solid rgba(90, 162, 255, 0.55);
  outline-offset: 2px;
  border-radius: 6px;
}
.hover-tip-popup {
  position: fixed;
  z-index: 100000;
  padding: 9px 11px;
  border-radius: 9px;
  background: rgba(10, 15, 23, 0.97);
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.48);
  color: #dbe5f2;
  font-size: calc(11px * var(--ui-font-scale));
  line-height: 1.6;
  overflow-y: auto;
  pointer-events: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
.hover-tip-title {
  display: block;
  margin-bottom: 4px;
  font-size: calc(11.5px * var(--ui-font-scale));
  font-weight: 650;
  color: #f2f6fb;
}
.hover-tip-content {
  color: #c8d3e2;
}
:global(:root[data-theme="light"]) .hover-tip-popup {
  background: rgba(255, 255, 255, 0.99);
  border-color: rgba(20, 32, 51, 0.16);
  box-shadow: 0 12px 34px rgba(20, 32, 51, 0.2);
  color: #2a3a52;
}
:global(:root[data-theme="light"]) .hover-tip-title {
  color: #142033;
}
:global(:root[data-theme="light"]) .hover-tip-content {
  color: #3a4b62;
}
</style>
