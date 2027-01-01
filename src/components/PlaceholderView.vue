<script setup>
import AppIcon from './AppIcon.vue'

defineProps({
  title: { type: String, required: true },
  eyebrow: { type: String, default: 'ROADMAP' },
  description: { type: String, default: '' },
  icon: { type: String, default: 'layers' },
  planned: { type: Array, default: () => [] },
  hint: { type: String, default: '' },
})
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">{{ eyebrow }}</div>
        <h1>{{ title }}</h1>
        <p>{{ description }}</p>
      </div>
    </header>
    <div class="card placeholder-card">
      <div class="placeholder-icon"><AppIcon :name="icon" :size="28" /></div>
      <h2>功能框架已预留</h2>
      <p class="placeholder-desc">{{ hint || '该模块的界面入口已经接好，后续把对应的业务解析和页面组件接入即可。' }}</p>
      <div v-if="planned.length" class="planned-list">
        <div v-for="(item, index) in planned" :key="index" class="planned-item">
          <span class="planned-index">{{ String(index + 1).padStart(2, '0') }}</span>
          <span>{{ item }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.placeholder-card { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 44px 30px; }
.placeholder-icon { width: 62px; height: 62px; border-radius: 18px; display: grid; place-items: center; color: #9db8de; background: rgba(120, 160, 220, 0.09); border: 1px solid rgba(120, 160, 220, 0.14); margin-bottom: 16px; }
.placeholder-card h2 { margin: 0 0 8px; font-size: calc(17px * var(--ui-font-scale)); font-weight: 650; }
.placeholder-desc { margin: 0; max-width: 460px; font-size: calc(12.5px * var(--ui-font-scale)); line-height: 1.75; color: var(--muted); }
.planned-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 20px; text-align: left; width: min(100%, 560px); }
.planned-item { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 9px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.05); font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text-2); }
.planned-index { font-family: var(--mono); font-size: calc(10px * var(--ui-font-scale)); color: var(--gold); }
</style>
