// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Builders for analysis results and editor documents in tests. */

import type { JSONContent } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type {
  AnalysisResult,
  BarrierOccurrence,
  BarrierType,
  OperatorDefinition,
  OperatorOccurrence,
  Sentence,
} from '@/api'

/** Tokenize like spaCy would for simple inputs: words, punctuation and whitespace runs. */
export function sentence(
  text: string,
  barriers: BarrierOccurrence[] | null = [],
  parlance: number[] | null = null,
  operators: OperatorOccurrence[] | null = null,
): Sentence {
  const tokens: Sentence['tokens'] = []
  for (const match of text.matchAll(/(\s+)|([^\s.,!?]+|[.,!?])( ?)/gu)) {
    if (match[1] !== undefined) tokens.push({ text: match[1], whitespace: '' })
    else tokens.push({ text: match[2]!, whitespace: match[3]! })
  }
  return { tokens, barriers, parlance, operators }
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

export function operatorDefinition(operator: string): OperatorDefinition {
  return { id: operator, operator, definition: `Definition von ${operator}` }
}

export const NENNEN = operatorDefinition('nennen')
export const ERLAEUTERN = operatorDefinition('erläutern')

/** An occurrence of an operator, matched by the lemma of its single token. */
export function operator(definition: OperatorDefinition, token: number): OperatorOccurrence {
  return { operator: definition.id, lemma: definition.operator, tokens: [token] }
}

export function result(...sentences: Sentence[]): AnalysisResult {
  return {
    sentences,
    barrier_types: Object.fromEntries([PASSIVE, NUMERAL, LONG].map((t) => [t.id, t])),
    operator_definitions: Object.fromEntries([NENNEN, ERLAEUTERN].map((d) => [d.id, d])),
  }
}

/** Editor content of plain paragraphs, whose analysis text is exactly `text`. */
export function textToDoc(text: string): JSONContent {
  return {
    type: 'doc',
    content: text.split('\n\n').map((paragraph) => {
      const content: JSONContent[] = []
      paragraph.split('\n').forEach((line, index) => {
        if (index > 0) content.push({ type: 'hardBreak' })
        if (line) content.push({ type: 'text', text: line })
      })
      return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
    }),
  }
}

/** The document position of a text offset in a document made by `textToDoc`. */
export function offsetToPos(offset: number): number {
  return offset + 1
}

/** The text between two document positions, with the newlines of the analysis text. */
export function docTextBetween(doc: ProseMirrorNode, from: number, to: number): string {
  return doc.textBetween(from, to, '\n\n', '\n')
}
