// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Locating the results of a translation validation: the analyses of both texts and
 * what a metric found about their operators.
 */

import type { OccurrenceRef, ValidationResult } from '@/api'
import { layoutAnalysis, type AnalysisLayout } from './layout'

/** How an operator compares to the operators of the other text, as the backend found. */
export type OperatorMatch = 'same' | 'moved' | 'unmatched'

const MATCHES: readonly string[] = ['same', 'moved', 'unmatched'] satisfies OperatorMatch[]

export interface MatchedOperator {
  match: OperatorMatch
  /** The ids of the operators in the other text that this one was paired with. */
  counterparts: string[]
}

export type ValidationSide = 'input' | 'output'

/** One text of a validation. */
export interface ComparedText {
  layout: AnalysisLayout
  /** How the text's operators compare to the other text, by operator id. */
  matches: ReadonlyMap<string, MatchedOperator>
}

export type ValidationLayout = Record<ValidationSide, ComparedText>

/** Lay out both texts of a validation, with the operator matches found by `metric`. */
export function layoutValidation(
  validation: ValidationResult,
  metric: keyof ValidationResult['results'],
): ValidationLayout {
  const matches = {
    input: new Map<string, MatchedOperator>(),
    output: new Map<string, MatchedOperator>(),
  }
  for (const finding of validation.results[metric]?.findings ?? []) {
    if (!MATCHES.includes(finding.label)) continue
    const match = finding.label as OperatorMatch
    const input = finding.input.filter(isOperator).map(operatorId)
    const output = finding.output.filter(isOperator).map(operatorId)
    for (const id of input) matches.input.set(id, { match, counterparts: output })
    for (const id of output) matches.output.set(id, { match, counterparts: input })
  }
  return {
    input: { layout: layoutAnalysis(validation.input), matches: matches.input },
    output: { layout: layoutAnalysis(validation.output), matches: matches.output },
  }
}

function isOperator(ref: OccurrenceRef) {
  return ref.layer === 'operators'
}

/** The id of the operator a reference points to, as in `LocatedOperator.id`. */
function operatorId(ref: OccurrenceRef) {
  return `${ref.sentence}:${ref.index}`
}
