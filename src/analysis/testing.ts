// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Builders for analysis results in tests. */

import type { AnalysisResult, BarrierOccurrence, BarrierType, Sentence } from '@/api'

/** Tokenize like spaCy would for simple inputs: words, punctuation and whitespace runs. */
export function sentence(
  text: string,
  barriers: BarrierOccurrence[] | null = [],
  parlance: number[] | null = null,
): Sentence {
  const tokens: Sentence['tokens'] = []
  for (const match of text.matchAll(/(\s+)|([^\s.,!?]+|[.,!?])( ?)/gu)) {
    if (match[1] !== undefined) tokens.push({ text: match[1], whitespace: '' })
    else tokens.push({ text: match[2]!, whitespace: match[3]! })
  }
  return { tokens, barriers, parlance }
}

export function barrierType(title: string, scope: BarrierType['scope'] = 'tokens'): BarrierType {
  return {
    id: title,
    title,
    category: 'Kategorie',
    description: `Beschreibung von ${title}`,
    suggestion: `Empfehlung für ${title}`,
    scope,
  }
}

export const PASSIVE = barrierType('Passivstruktur')
export const NUMERAL = barrierType('Zahlwort')
export const LONG = barrierType('Langer Satz', 'sentence')

export function result(...sentences: Sentence[]): AnalysisResult {
  return {
    sentences,
    barrier_types: Object.fromEntries([PASSIVE, NUMERAL, LONG].map((t) => [t.id, t])),
  }
}
