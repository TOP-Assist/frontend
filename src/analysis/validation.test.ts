// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest'
import type { Finding, Metric, OccurrenceRef, ValidationResult } from '@/api'
import { layoutValidation } from './validation'
import { ERLAEUTERN, NENNEN, operator, result, sentence } from './testing'

const ref = (sentence: number, index: number): OccurrenceRef => ({
  layer: 'operators',
  sentence,
  index,
})

function metric(...findings: Finding[]): Metric {
  return { metric: 'OperatorConsistency', score: 0.5, parameters: {}, findings, meta: {} }
}

const validation = (findings: Finding[]): ValidationResult => ({
  input: result(
    sentence('Nennen Sie Beispiele. ', [], null, [operator(NENNEN, 0)]),
    sentence('Erläutern Sie das.', [], null, [operator(ERLAEUTERN, 0)]),
  ),
  output: result(sentence('Erläutere und nenne.', [], null, [operator(ERLAEUTERN, 0)])),
  results: {
    operator_consistency_deterministic_with_order: metric(),
    operator_consistency_deterministic_without_order: metric(...findings),
  },
})

describe('layoutValidation', () => {
  const layout = layoutValidation(
    validation([
      { label: 'unmatched', input: [ref(0, 0)], output: [] },
      { label: 'moved', input: [ref(1, 0)], output: [ref(0, 0)] },
    ]),
    'operator_consistency_deterministic_without_order',
  )

  it('lays out both texts', () => {
    expect(layout.input.layout.text).toBe('Nennen Sie Beispiele. Erläutern Sie das.')
    expect(layout.output.layout.operators.map((o) => o.text)).toEqual(['Erläutere'])
  })

  it('gives each operator of both texts its match and counterparts', () => {
    expect(Object.fromEntries(layout.input.matches)).toEqual({
      '0:0': { match: 'unmatched', counterparts: [] },
      '1:0': { match: 'moved', counterparts: ['0:0'] },
    })
    expect(Object.fromEntries(layout.output.matches)).toEqual({
      '0:0': { match: 'moved', counterparts: ['1:0'] },
    })
  })

  it('uses the findings of the given metric only', () => {
    const other = layoutValidation(
      validation([{ label: 'same', input: [ref(0, 0)], output: [ref(0, 0)] }]),
      'operator_consistency_deterministic_with_order',
    )

    expect(other.input.matches.size).toBe(0)
    expect(other.output.matches.size).toBe(0)
  })

  it('ignores findings with unknown labels', () => {
    const other = layoutValidation(
      validation([{ label: 'irgendwas', input: [ref(0, 0)], output: [] }]),
      'operator_consistency_deterministic_without_order',
    )

    expect(other.input.matches.size).toBe(0)
  })
})
