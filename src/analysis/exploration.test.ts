// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest'
import {
  groupByType,
  occurrenceSnippet,
  resolveFocus,
  translationBarriers,
  translationParlance,
} from './exploration'
import { layoutAnalysis } from './layout'
import { LONG, NUMERAL, PASSIVE, result, sentence } from './testing'

const layout = layoutAnalysis(
  result(
    sentence('Ich werde zum Essen nach unten gerufen. ', [{ type: PASSIVE.id, tokens: [1, 6] }]),
    sentence('Drei Kinder wurden gesehen. ', [
      { type: NUMERAL.id, tokens: [0] },
      { type: PASSIVE.id, tokens: [2, 3] },
    ]),
    sentence('Dies ist ein sehr langer Satz mit vielen Wörtern darin.', [
      { type: LONG.id, tokens: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
    ]),
  ),
)
const all = new Set([0, 1, 2])

describe('resolveFocus', () => {
  it('resolves nothing without focus', () => {
    expect(resolveFocus(null, layout.occurrences)).toEqual(new Set())
  })

  it('resolves focused occurrences', () => {
    const focus = { kind: 'occurrences', ids: ['1:0'] } as const
    expect(resolveFocus(focus, layout.occurrences)).toEqual(new Set(['1:0']))
  })

  it('resolves all occurrences of a focused type', () => {
    const focus = { kind: 'type', type: PASSIVE.id } as const
    expect(resolveFocus(focus, layout.occurrences)).toEqual(new Set(['0:0', '1:1']))
  })
})

describe('groupByType', () => {
  it('groups occurrences by type in order of first appearance', () => {
    const groups = groupByType(layout.occurrences)

    expect(groups.map((g) => [g.type.id, g.occurrences.map((o) => o.id)])).toEqual([
      [PASSIVE.id, ['0:0', '1:1']],
      [NUMERAL.id, ['1:0']],
      [LONG.id, ['2:0']],
    ])
  })
})

describe('occurrenceSnippet', () => {
  it('marks gaps between the parts of a barrier', () => {
    expect(occurrenceSnippet(layout.occurrences[0]!, layout)).toBe('werde … gerufen')
  })

  it('abbreviates sentence-scoped barriers to the beginning of the sentence', () => {
    const long = layout.occurrences.find((o) => o.type.id === LONG.id)!

    expect(occurrenceSnippet(long, layout)).toBe('Dies ist ein sehr langer Satz …')
  })
})

describe('translation payload', () => {
  it('sends the barriers of analysed sentences only', () => {
    expect(translationBarriers(layout, new Set([1]))).toEqual([
      { type: NUMERAL.id, fragments: ['Drei'] },
      { type: PASSIVE.id, fragments: ['wurden gesehen'] },
    ])
    expect(translationBarriers(layout, all)).toHaveLength(4)
  })

  it('sends each parlance word of analysed sentences once', () => {
    const tokens = new Set(['0:3', '1:1', '2:5', '0:3'])

    expect(translationParlance(layout, new Set([0, 1]), tokens)).toEqual(['Essen', 'Kinder'])
  })
})
