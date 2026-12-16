// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Tracking which sentences of an analysis still match the edited text.
 *
 * Barriers are detected per sentence, so editing one sentence cannot invalidate the
 * results of another. A sentence stays analysed as long as no edit touches it; editing
 * directly at its start or end counts as touching it.
 */

import type { StepMap } from '@tiptap/pm/transform'

/** The document range of an analysed sentence that still matches the editor content. */
export interface TrackedRange {
  sentence: number
  from: number
  to: number
}

/** Map tracked ranges through an edit, dropping every range the edit touched. */
export function mapTrackedRanges(
  ranges: readonly TrackedRange[],
  mapping: { readonly maps: readonly StepMap[] },
): readonly TrackedRange[] {
  if (!mapping.maps.length) return ranges

  let current = ranges
  for (const map of mapping.maps) {
    const next: TrackedRange[] = []
    for (const range of current) {
      let touched = false
      map.forEach((oldStart, oldEnd) => {
        if (oldStart <= range.to && oldEnd >= range.from) touched = true
      })
      if (!touched) {
        next.push({ sentence: range.sentence, from: map.map(range.from), to: map.map(range.to) })
      }
    }
    current = next
  }
  return current
}
