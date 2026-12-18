<!--
SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
SPDX-FileCopyrightText: 2026 deepsight GmbH

SPDX-License-Identifier: AGPL-3.0-or-later
-->

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch, watchEffect } from 'vue'
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom'
import type { LocatedOperator } from '@/analysis/layout'
import type { MatchedOperator, OperatorMatch, ValidationSide } from '@/analysis/validation'

/** The operators of one text, as marked in it, and how they compare to the other text. */
export interface InspectedOperators {
  operators: readonly LocatedOperator[]
  matches?: ReadonlyMap<string, MatchedOperator>
}

const props = defineProps<{
  input?: InspectedOperators
  output?: InspectedOperators
  translationMode: boolean
}>()

const matchLabels: Record<OperatorMatch, string> = {
  same: 'Grün · Gleiche Stelle in der Operatorenreihenfolge beider Texte.',
  moved: 'Gelb · Andere Stelle in der Operatorenreihenfolge des anderen Textes.',
  unmatched: 'Rot · Keine Entsprechung im anderen Text.',
}

const workspace = ref<HTMLElement>()
const popup = ref<HTMLElement>()
const anchor = shallowRef<HTMLElement>()
const active = computed(() => {
  const data = anchor.value?.dataset
  if (!data) return
  const side: ValidationSide = data.side === 'input' ? 'input' : 'output'
  const inspected = props[side]
  const operator = inspected?.operators.find((o) => o.id === data.operator)
  if (!operator) return
  return { side, operator, matched: inspected!.matches?.get(operator.id) }
})
let closeTimer: ReturnType<typeof setTimeout> | undefined

function cancelClose() {
  clearTimeout(closeTimer)
}
function close() {
  cancelClose()
  anchor.value = undefined
}
function scheduleClose() {
  cancelClose()
  closeTimer = setTimeout(close, 150)
}
function mark(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>('[data-side][data-operator]')
    : null
}
function inspect(event: Event) {
  const element = mark(event.target)
  if (!element) return
  cancelClose()
  anchor.value = element
}
function leave(event: PointerEvent | FocusEvent) {
  if (
    !mark(event.target) ||
    mark(event.relatedTarget) ||
    popup.value?.contains(event.relatedTarget as Node | null)
  )
    return
  if (event.type === 'pointerout' && document.activeElement === anchor.value) return
  scheduleClose()
}
function outside(event: Event) {
  if (!mark(event.target) && !popup.value?.contains(event.target as Node)) close()
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape') close()
}

watch([() => props.input, () => props.output, () => props.translationMode], close)
watchEffect(
  (onCleanup) => {
    const element = anchor.value
    const tooltip = popup.value
    if (!element || !tooltip || !active.value) return
    const other = active.value.side === 'input' ? 'output' : 'input'
    const paired = (active.value.matched?.counterparts ?? []).flatMap((id) =>
      Array.from(
        workspace.value?.querySelectorAll<HTMLElement>(
          `[data-side="${other}"][data-operator="${id}"]`,
        ) ?? [],
      ),
    )
    // Paint the paired occurrence without mutating ProseMirror's document DOM.
    const outlines = paired.map((node) =>
      node.animate([{ outline: '2px solid currentColor' }], { duration: 0, fill: 'forwards' }),
    )
    let mounted = true
    const stop = autoUpdate(element, tooltip, async () => {
      const { x, y } = await computePosition(element, tooltip, {
        placement: 'top',
        strategy: 'fixed',
        middleware: [offset(5), flip(), shift({ padding: 8 })],
      })
      if (mounted) Object.assign(tooltip.style, { left: x + 'px', top: y + 'px' })
    })
    onCleanup(() => {
      mounted = false
      stop()
      outlines.forEach((outline) => outline.cancel())
    })
  },
  { flush: 'post' },
)

onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('focusin', outside)
  document.addEventListener('keydown', escape)
})
onBeforeUnmount(() => {
  cancelClose()
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('focusin', outside)
  document.removeEventListener('keydown', escape)
})
</script>

<template>
  <div
    ref="workspace"
    @pointerover="inspect"
    @pointerout="leave"
    @focusin="inspect"
    @focusout="leave"
    @click="inspect"
  >
    <slot />
    <Teleport to="body">
      <div
        v-if="active"
        :id="anchor?.getAttribute('aria-describedby') ?? undefined"
        ref="popup"
        role="tooltip"
        class="operator-detail"
        @pointerenter="cancelClose"
        @pointerleave="scheduleClose"
      >
        <strong>{{ active.operator.definition.operator }}</strong> („{{ active.operator.text }}“)
        <p>{{ active.operator.definition.definition }}</p>
        <span class="operator-highlight" :data-match="active.matched?.match">{{
          active.matched
            ? matchLabels[active.matched.match]
            : 'Blau · Erkannter Operator im Ausgangstext.'
        }}</span>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.operator-detail {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 1000;
  box-sizing: border-box;
  width: max-content;
  max-width: min(23rem, calc(100vw - 1rem));
  padding: 0.75rem;
  background: white;
  border: 1px solid #aaa;
  border-radius: 0.5rem;
  box-shadow: 0 2px 8px #0002;
}
.operator-detail p {
  margin: 0.4rem 0;
}
</style>
