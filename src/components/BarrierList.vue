<!--
SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
SPDX-FileCopyrightText: 2026 deepsight GmbH

SPDX-License-Identifier: AGPL-3.0-or-later
-->

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import {
  groupByType,
  occurrenceSnippet,
  type BarrierFocus,
  type BarrierGroup,
} from '@/analysis/exploration'
import type { AnalysisLayout, Occurrence } from '@/analysis/layout'

const props = defineProps<{
  analysis: AnalysisLayout | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** Sentences of the analysis that still match the text. */
  analysedSentences: ReadonlySet<number>
  activeOccurrences: ReadonlySet<string>
  pinned: BarrierFocus | null
}>()

const emit = defineEmits<{
  hover: [focus: BarrierFocus | null]
  pin: [focus: BarrierFocus | null]
  reanalyze: []
}>()

const groups = computed(() =>
  groupByType(
    props.analysis?.occurrences.filter((o) => props.analysedSentences.has(o.sentence)) ?? [],
  ),
)
const changedSentences = computed(
  () =>
    props.analysis?.sentences.filter(
      (sentence, index) => sentence.content && !props.analysedSentences.has(index),
    ).length ?? 0,
)

const expanded = ref(new Set<string>())
function toggle(group: BarrierGroup) {
  const next = new Set(expanded.value)
  if (!next.delete(group.type.id)) next.add(group.type.id)
  expanded.value = next
}

const isActive = (occurrence: Occurrence) => props.activeOccurrences.has(occurrence.id)
const isPinned = (occurrence: Occurrence) =>
  props.pinned?.kind === 'occurrences' && props.pinned.ids.includes(occurrence.id)
const hasActive = (group: BarrierGroup) => group.occurrences.some(isActive)

function pin(occurrence: Occurrence) {
  emit('pin', isPinned(occurrence) ? null : { kind: 'occurrences', ids: [occurrence.id] })
}

// When barriers are pinned from the text, open their groups and show them in the list.
const list = useTemplateRef<HTMLElement>('list')
watch(
  () => props.pinned,
  async (pinned) => {
    if (pinned?.kind !== 'occurrences' || !pinned.ids.length) return
    const types = groups.value
      .filter((group) => group.occurrences.some((o) => pinned.ids.includes(o.id)))
      .map((group) => group.type.id)
    expanded.value = new Set([...expanded.value, ...types])
    await nextTick()
    list.value
      ?.querySelector(`[data-occurrence="${pinned.ids[0]}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  },
)

// A fresh analysis starts with all groups collapsed.
watch(
  () => props.analysis,
  () => (expanded.value = new Set()),
)
</script>

<template>
  <div ref="list" class="barrier-list">
    <p v-if="status === 'loading'" role="status">Text wird analysiert …</p>
    <p v-else-if="status === 'error'" role="status">Die Analyse ist fehlgeschlagen.</p>
    <p v-else-if="!analysis" class="hint">
      Klicken Sie auf „Analysieren“, um den Text auf Sprachbarrieren zu prüfen.
    </p>

    <template v-else>
      <div v-if="changedSentences" class="changed-notice" role="status">
        <span class="changed-swatch" aria-hidden="true"></span>
        <p>
          <template v-if="changedSentences === 1">
            Ein Satz wurde seit der Analyse geändert und ist noch nicht analysiert.
          </template>
          <template v-else>
            {{ changedSentences }} Sätze wurden seit der Analyse geändert und sind noch nicht
            analysiert.
          </template>
        </p>
        <button type="button" @click="emit('reanalyze')">Erneut analysieren</button>
      </div>

      <div v-if="!groups.length" class="empty-state">
        <p>Keine Sprachbarrieren gefunden.</p>
        <p>
          Wichtig: Die Sprachbarrieren „Wortkomposita“ und „Wortklassenwechsel“ werden von der
          Analyse nicht erkannt.
        </p>
      </div>

      <ul class="groups">
        <li
          v-for="(group, index) in groups"
          :key="group.type.id"
          class="group"
          :class="{ 'has-active': hasActive(group) }"
        >
          <button
            type="button"
            class="group-header"
            :aria-expanded="expanded.has(group.type.id)"
            :aria-controls="`barrier-group-${index}`"
            @click="toggle(group)"
            @mouseenter="emit('hover', { kind: 'type', type: group.type.id })"
            @mouseleave="emit('hover', null)"
            @focus="emit('hover', { kind: 'type', type: group.type.id })"
            @blur="emit('hover', null)"
          >
            <span class="chevron" aria-hidden="true">▸</span>
            <span class="title">{{ group.type.title }}</span>
            <span class="count" :aria-label="`${group.occurrences.length} Vorkommen`">
              {{ group.occurrences.length }}
            </span>
          </button>

          <div v-if="expanded.has(group.type.id)" :id="`barrier-group-${index}`" class="group-body">
            <ul class="occurrences">
              <li v-for="occurrence in group.occurrences" :key="occurrence.id">
                <button
                  type="button"
                  class="occurrence"
                  :class="{ 'is-active': isActive(occurrence) }"
                  :data-occurrence="occurrence.id"
                  :aria-pressed="isPinned(occurrence)"
                  @click="pin(occurrence)"
                  @mouseenter="emit('hover', { kind: 'occurrences', ids: [occurrence.id] })"
                  @mouseleave="emit('hover', null)"
                  @focus="emit('hover', { kind: 'occurrences', ids: [occurrence.id] })"
                  @blur="emit('hover', null)"
                >
                  „{{ occurrenceSnippet(occurrence, analysis) }}“
                </button>
              </li>
            </ul>
            <p class="description">{{ group.type.description }}</p>
            <p class="suggestion"><strong>Empfehlung:</strong> {{ group.type.suggestion }}</p>
          </div>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.barrier-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  height: 100%;
  overflow-y: auto;
  padding-right: 5px;
}

p {
  margin: 0;
}

.hint,
.empty-state {
  color: #505050;
}

.empty-state {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.changed-notice {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.6rem 0.75rem;
  background: #fff;
  border-left: 3px solid #8a8a8a;
  border-radius: 4px;
}

.changed-notice p {
  flex: 1;
}

.changed-swatch {
  flex: none;
  width: 1.5rem;
  height: 1rem;
  border-radius: 2px;
  background-image: repeating-linear-gradient(
    135deg,
    transparent 0 3px,
    rgba(0, 0, 0, 0.18) 3px 6px
  );
}

.changed-notice button {
  flex: none;
  padding: 0.35rem 0.75rem;
  color: #fff;
  font: inherit;
  background: #467a60;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}

.groups,
.occurrences {
  margin: 0;
  padding: 0;
  list-style: none;
}

.groups {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.group {
  background: #fff;
  border-radius: 6px;
  border-left: 3px solid transparent;
  transition: border-color 0.15s ease;
}

.group.has-active {
  border-left-color: #2f6b4d;
}

.group-header {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  width: 100%;
  padding: 0.6rem 0.75rem;
  color: #2f6b4d;
  font: inherit;
  text-align: left;
  background: none;
  border: 0;
  cursor: pointer;
}

.chevron {
  transition: transform 0.15s ease;
}

.group-header[aria-expanded='true'] .chevron {
  transform: rotate(90deg);
}

.title {
  flex: 1;
  font-weight: bold;
}

.count {
  min-width: 1.6rem;
  padding: 0.1rem 0.45rem;
  color: #fff;
  font-size: 0.85rem;
  text-align: center;
  background: #589b7a;
  border-radius: 999px;
}

.group-body {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0 0.75rem 0.75rem 2.1rem;
  color: #404040;
  line-height: 1.45;
}

.occurrences {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.occurrence {
  width: 100%;
  padding: 0.35rem 0.5rem;
  color: inherit;
  font: inherit;
  font-style: italic;
  text-align: left;
  background: #f3f3f3;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
}

.occurrence.is-active {
  background: #589b7a33;
  border-color: #589b7a;
}

.occurrence[aria-pressed='true'] {
  border-color: #2f6b4d;
}
</style>
