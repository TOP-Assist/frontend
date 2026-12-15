<!--
SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
SPDX-FileCopyrightText: 2026 deepsight GmbH

SPDX-License-Identifier: AGPL-3.0-or-later
-->

<script setup lang="ts">
import type { LocatedOperator } from '@/analysis/layout'

const tabs = ['Barrieren', 'Operatoren'] as const
type Tab = (typeof tabs)[number]
const tab = defineModel<Tab>('tab', { required: true })
defineProps<{
  /** The operators of the sentences that are still analysed; none without an analysis. */
  operators?: readonly LocatedOperator[]
  status: 'idle' | 'loading' | 'ready' | 'error'
}>()

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function navigate(event: KeyboardEvent) {
  let next: Tab
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowRight':
      next = tab.value === 'Barrieren' ? 'Operatoren' : 'Barrieren'
      break
    case 'Home':
      next = 'Barrieren'
      break
    case 'End':
      next = 'Operatoren'
      break
    default:
      return
  }
  event.preventDefault()
  tab.value = next
  document.getElementById('tab-' + next)?.focus()
}
</script>

<template>
  <section class="analysis-results">
    <div role="tablist" aria-label="Analyseergebnisse" @keydown="navigate">
      <button
        v-for="name in tabs"
        :id="'tab-' + name"
        :key="name"
        role="tab"
        :aria-selected="tab === name"
        :aria-controls="'panel-' + name"
        :tabindex="tab === name ? 0 : -1"
        @click="tab = name"
      >
        {{ name }}
      </button>
    </div>
    <div
      v-show="tab === 'Barrieren'"
      id="panel-Barrieren"
      role="tabpanel"
      aria-labelledby="tab-Barrieren"
      tabindex="0"
    >
      <slot name="barriers" />
    </div>
    <div
      v-show="tab === 'Operatoren'"
      id="panel-Operatoren"
      role="tabpanel"
      aria-labelledby="tab-Operatoren"
      tabindex="0"
    >
      <div role="status">
        <p v-if="status === 'loading'">Operatoren werden ermittelt …</p>
        <p v-else-if="status === 'error'">Operatorenanalyse nicht verfügbar.</p>
        <p v-else-if="operators && !operators.length">Keine Operatoren gefunden.</p>
      </div>
      <dl v-if="status !== 'loading' && operators?.length">
        <template v-for="operator in operators" :key="operator.id">
          <dt>
            <strong>{{ capitalize(operator.definition.operator) }}</strong>
            <span class="text-form"
              >(<em>„{{ operator.text }}“</em>)</span
            >
          </dt>
          <dd>{{ operator.definition.definition }}</dd>
        </template>
      </dl>
    </div>
    <slot />
  </section>
</template>

<style scoped>
.analysis-results {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  background: rgb(231, 228, 228);
  padding: 1rem 1rem calc(3.5vh + 24px);
}
[role='tablist'] {
  display: flex;
  gap: 0.5rem;
  border-bottom: 1px solid #aaa;
}
[role='tab'] {
  padding: 0.5rem;
  color: inherit;
  font: inherit;
  background: transparent;
  border: 0;
  border-bottom: 3px solid transparent;
  cursor: pointer;
}
[aria-selected='true'] {
  border-bottom-color: #467a60;
  font-weight: bold;
}
[role='tabpanel'] {
  min-height: 0;
  overflow: auto;
}
dl,
p {
  margin: 0 0 0.75rem;
}
.text-form {
  color: #505050;
}
dd {
  margin: 0.25rem 0 0.75rem;
}
</style>
