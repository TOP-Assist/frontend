// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest'
import { layoutAnalysis } from '@/analysis/layout'
import { ERLAEUTERN, NENNEN, operator, result, sentence } from '@/analysis/testing'
import type { MatchedOperator } from '@/analysis/validation'
import { operatorMarks } from './translationMarkdown'

const output = layoutAnalysis(
  result(
    sentence('Titel 😀\n\n', [], null, []),
    sentence('Nenne und erläutere es.', [], null, [operator(NENNEN, 0), operator(ERLAEUTERN, 2)]),
  ),
)
const matches = new Map<string, MatchedOperator>([
  ['1:0', { match: 'same', counterparts: ['0:0'] }],
  ['1:1', { match: 'unmatched', counterparts: [] }],
])

describe('operatorMarks', () => {
  it('marks the matched operators of the output text in string units', () => {
    const marks = operatorMarks(output.text, { layout: output, matches })

    expect(marks.map((mark) => [output.text.slice(mark.start, mark.end), mark])).toEqual([
      ['Nenne', { id: '1:0', start: 10, end: 15, match: 'same' }],
      ['erläutere', { id: '1:1', start: 20, end: 29, match: 'unmatched' }],
    ])
  })

  it('skips operators without a match', () => {
    const marks = operatorMarks(output.text, { layout: output, matches: new Map() })

    expect(marks).toEqual([])
  })

  it('marks nothing if the analysis is of another text', () => {
    const marks = operatorMarks('Ein anderer Text.', { layout: output, matches })

    expect(marks).toEqual([])
  })
})
