// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest'
import { Mapping, StepMap } from '@tiptap/pm/transform'
import { mapTrackedRanges, type TrackedRange } from './tracking'

// Two sentences at doc positions [1, 6) and [7, 12), e.g. "Eins. Zwei."
const ranges: TrackedRange[] = [
  { sentence: 0, from: 1, to: 6 },
  { sentence: 1, from: 7, to: 12 },
]

const insert = (pos: number, size: number) => new Mapping([new StepMap([pos, 0, size])])
const remove = (from: number, to: number) => new Mapping([new StepMap([from, to - from, 0])])

describe('mapTrackedRanges', () => {
  it('drops a sentence that was edited inside', () => {
    expect(mapTrackedRanges(ranges, insert(3, 2))).toEqual([{ sentence: 1, from: 9, to: 14 }])
  })

  it('drops a sentence when typing directly at its end', () => {
    expect(mapTrackedRanges(ranges, insert(6, 1)).map((r) => r.sentence)).toEqual([1])
  })

  it('drops a sentence when typing directly at its start', () => {
    expect(mapTrackedRanges(ranges, insert(7, 1)).map((r) => r.sentence)).toEqual([0])
  })

  it('drops both sentences when the boundary between them is deleted', () => {
    expect(mapTrackedRanges(ranges, remove(5, 8))).toEqual([])
  })

  it('shifts untouched sentences', () => {
    const text = [{ sentence: 0, from: 5, to: 9 }]
    expect(mapTrackedRanges(text, insert(1, 3))).toEqual([{ sentence: 0, from: 8, to: 12 }])
  })

  it('applies each step of a transaction in turn', () => {
    // Inserting before the first sentence shifts both; the second step's positions
    // refer to the document after the first step, where the second sentence ends at 13.
    const mapping = new Mapping([new StepMap([0, 0, 1]), new StepMap([13, 0, 1])])

    expect(mapTrackedRanges(ranges, mapping)).toEqual([{ sentence: 0, from: 2, to: 7 }])
  })

  it('keeps the same array when nothing changed', () => {
    expect(mapTrackedRanges(ranges, new Mapping())).toBe(ranges)
  })
})
