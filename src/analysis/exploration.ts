// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Deriving what to show from an analysis: focus, grouping, snippets, translation input. */

import type { BarrierType, TranslationBarrier } from '@/api'
import type { AnalysisLayout, Occurrence, TokenRef } from './layout'

/** What the user is currently exploring: specific occurrences or all of one type. */
export type BarrierFocus =
  { kind: 'occurrences'; ids: readonly string[] } | { kind: 'type'; type: string }

/** The ids of all occurrences a focus refers to. */
export function resolveFocus(
  focus: BarrierFocus | null,
  occurrences: readonly Occurrence[],
): Set<string> {
  if (!focus) return new Set()
  if (focus.kind === 'occurrences') return new Set(focus.ids)
  return new Set(occurrences.filter((o) => o.type.id === focus.type).map((o) => o.id))
}

export interface BarrierGroup {
  type: BarrierType
  occurrences: Occurrence[]
}

/** Group occurrences by type, ordered by each type's first appearance in the text. */
export function groupByType(occurrences: readonly Occurrence[]): BarrierGroup[] {
  const groups = new Map<string, BarrierGroup>()
  for (const occurrence of occurrences) {
    const group = groups.get(occurrence.type.id)
    if (group) group.occurrences.push(occurrence)
    else groups.set(occurrence.type.id, { type: occurrence.type, occurrences: [occurrence] })
  }
  return [...groups.values()]
}

const SENTENCE_SNIPPET_WORDS = 6

/** A short quote identifying an occurrence in the barrier list. */
export function occurrenceSnippet(occurrence: Occurrence, layout: AnalysisLayout): string {
  if (occurrence.type.scope === 'tokens') return occurrence.fragments.join(' … ')

  const words = layout.sentences[occurrence.sentence]!.tokens.filter((token) => token.isWord)
  const shown = words.slice(0, SENTENCE_SNIPPET_WORDS).map((token) => token.text)
  return words.length > SENTENCE_SNIPPET_WORDS ? `${shown.join(' ')} …` : shown.join(' ')
}

/** The barriers of all still-analysed sentences, as sent to the translation. */
export function translationBarriers(
  layout: AnalysisLayout,
  analysedSentences: ReadonlySet<number>,
): TranslationBarrier[] {
  return layout.occurrences
    .filter((occurrence) => analysedSentences.has(occurrence.sentence))
    .map((occurrence) => ({ type: occurrence.type.id, fragments: occurrence.fragments }))
}

/** The distinct parlance words of all still-analysed sentences. */
export function translationParlance(
  layout: AnalysisLayout,
  analysedSentences: ReadonlySet<number>,
  parlanceTokens: ReadonlySet<TokenRef>,
): string[] {
  const words = new Set<string>()
  for (const ref of parlanceTokens) {
    const [sentence, token] = ref.split(':').map(Number) as [number, number]
    if (!analysedSentences.has(sentence)) continue
    const text = layout.sentences[sentence]?.tokens[token]?.text
    if (text) words.add(text)
  }
  return [...words]
}
