<script setup>
import { computed } from 'vue'
import { icons } from '../icons'

const props = defineProps({
  name: { type: String, default: 'dot' },
  size: { type: [Number, String], default: 18 },
})

const inner = computed(() => icons[props.name] || icons.dot)
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    v-html="inner"
  />
</template>
