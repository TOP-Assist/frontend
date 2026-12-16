// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Locating the results of an analysis in its text.
 *
 * The backend describes the text as sentences of tokens. Offsets are derived here by
 * adding up token lengths, so they are always counted in JavaScript string units.
 */

import type { AnalysisResult, BarrierType } from '@/api'

/** A half-open range [start, end) of text offsets. */
export interface TextRange {
  start: number
  end: number
}

/** Identifies a token as "<sentence>:<token>". */
export type TokenRef = string

export interface TokenLayout extends TextRange {
  text: string
  /** Whether the token contains letters and should therefore be highlighted. */
  isWord: boolean
}

export interface SentenceLayout extends TextRange {
  tokens: TokenLayout[]
  /** The sentence without surrounding whitespace; `null` for whitespace-only sentences. */
  content: TextRange | null
}

export interface Occurrence {
  /** Identifies the occurrence as "<sentence>:<index in the sentence's barriers>". */
  id: string
  sentence: number
  type: BarrierType
  tokens: number[]
  /** The affected text; non-adjacent parts of the barrier are separate fragments. */
  fragments: string[]
}

/** A stretch of underlined text and all token-scoped occurrences it belongs to. */
export interface Segment extends TextRange {
  sentence: number
  occurrences: string[]
}

export interface AnalysisLayout {
  text: string
  sentences: SentenceLayout[]
  /** All occurrences, in text order. */
  occurrences: Occurrence[]
  /** Disjoint, sorted segments to underline. */
  segments: Segment[]
  parlance: TokenRef[]
  /** The word token covering a text offset, if any. */
  tokenAt(offset: number): { ref: TokenRef; text: string } | null
}

const LETTER = /\p{L}/u

export function layoutAnalysis(result: AnalysisResult): AnalysisLayout {
  let offset = 0
  const sentences: SentenceLayout[] = result.sentences.map((sentence) => {
    const start = offset
    const tokens = sentence.tokens.map((token) => {
      const layout = {
        text: token.text,
        start: offset,
        end: offset + token.text.length,
        isWord: LETTER.test(token.text),
      }
      offset += token.text.length + token.whitespace.length
      return layout
    })
    const visible = tokens.filter((token) => token.text.trim())
    const content = visible.length
      ? { start: visible[0]!.start, end: visible[visible.length - 1]!.end }
      : null
    return { start, end: offset, tokens, content }
  })

  const occurrences: Occurrence[] = []
  const segments: Segment[] = []
  result.sentences.forEach((sentence, sentenceIndex) => {
    const tokens = sentences[sentenceIndex]!.tokens
    const inSentence = (sentence.barriers ?? []).flatMap((barrier, index) => {
      const type = result.barrier_types[barrier.type]
      if (!type || !barrier.tokens.length) return []
      return [
        {
          id: `${sentenceIndex}:${index}`,
          sentence: sentenceIndex,
          type,
          tokens: barrier.tokens,
          fragments: runs(barrier.tokens).map(([first, last]) =>
            joinTokens(sentence.tokens.slice(first, last + 1)),
          ),
        },
      ]
    })
    inSentence.sort((a, b) => a.tokens[0]! - b.tokens[0]!)
    occurrences.push(...inSentence)

    const underlined = inSentence
      .filter((occurrence) => occurrence.type.scope === 'tokens')
      .map((occurrence) => ({
        id: occurrence.id,
        ranges: runs(occurrence.tokens.filter((index) => tokens[index]?.isWord)).map(
          ([first, last]) => ({ start: tokens[first]!.start, end: tokens[last]!.end }),
        ),
      }))
    segments.push(
      ...segmentRanges(underlined).map((segment) => ({ ...segment, sentence: sentenceIndex })),
    )
  })

  const parlance = result.sentences.flatMap((sentence, sentenceIndex) =>
    (sentence.parlance ?? []).map((token) => `${sentenceIndex}:${token}`),
  )

  return {
    text: result.sentences
      .flatMap((sentence) => sentence.tokens.map((token) => token.text + token.whitespace))
      .join(''),
    sentences,
    occurrences,
    segments,
    parlance,
    tokenAt(position) {
      for (const [sentenceIndex, sentence] of sentences.entries()) {
        if (position < sentence.start || position >= sentence.end) continue
        const index = sentence.tokens.findIndex(
          (token) => token.isWord && token.start <= position && position < token.end,
        )
        if (index < 0) return null
        return { ref: `${sentenceIndex}:${index}`, text: sentence.tokens[index]!.text }
      }
      return null
    },
  }
}

/** Group sorted indices into runs of consecutive indices, as [first, last] pairs. */
function runs(indices: readonly number[]): [number, number][] {
  const result: [number, number][] = []
  for (const index of indices) {
    const last = result[result.length - 1]
    if (last && index === last[1] + 1) last[1] = index
    else result.push([index, index])
  }
  return result
}

function joinTokens(tokens: readonly { text: string; whitespace: string }[]): string {
  return tokens
    .map((token, index) => token.text + (index < tokens.length - 1 ? token.whitespace : ''))
    .join('')
}

/** Split possibly overlapping ranges into disjoint segments listing the ids covering them. */
function segmentRanges(
  items: readonly { id: string; ranges: readonly TextRange[] }[],
): (TextRange & { occurrences: string[] })[] {
  const boundaries = [
    ...new Set(items.flatMap((item) => item.ranges.flatMap((r) => [r.start, r.end]))),
  ].sort((a, b) => a - b)

  const segments: (TextRange & { occurrences: string[] })[] = []
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i]!
    const end = boundaries[i + 1]!
    const ids = items
      .filter((item) => item.ranges.some((r) => r.start <= start && end <= r.end))
      .map((item) => item.id)
    if (!ids.length) continue

    const previous = segments[segments.length - 1]
    if (previous?.end === start && previous.occurrences.join() === ids.join()) {
      previous.end = end
    } else {
      segments.push({ start, end, occurrences: ids })
    }
  }
  return segments
}
