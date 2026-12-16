// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { computed, shallowRef, watch, type Ref } from 'vue'
import { resolveFocus, type BarrierFocus } from './exploration'
import type { AnalysisLayout } from './layout'

/**
 * Which barriers the user is exploring. Hovering previews barriers; pinning (via the
 * caret in the text or a click in the barrier list) keeps them emphasized.
 */
export function useBarrierExploration(analysis: Ref<AnalysisLayout | null>) {
  const hovered = shallowRef<BarrierFocus | null>(null)
  const pinned = shallowRef<BarrierFocus | null>(null)

  const activeOccurrences = computed(() =>
    resolveFocus(hovered.value ?? pinned.value, analysis.value?.occurrences ?? []),
  )

  function hoverOccurrences(ids: string[]) {
    hovered.value = ids.length ? { kind: 'occurrences', ids } : null
  }

  function pinOccurrences(ids: string[]) {
    const current = pinned.value
    if (current?.kind === 'occurrences' && current.ids.join() === ids.join()) return
    if (!current && !ids.length) return
    pinned.value = ids.length ? { kind: 'occurrences', ids } : null
  }

  watch(analysis, () => {
    hovered.value = null
    pinned.value = null
  })

  return { hovered, pinned, activeOccurrences, hoverOccurrences, pinOccurrences }
}
