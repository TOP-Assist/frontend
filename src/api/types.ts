// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/** A kind of language barrier, e.g. passive voice. */
export interface BarrierType {
  /** Stable identifier that barrier occurrences refer to. */
  id: string
  title: string
  category: string
  description: string
  suggestion: string
  /** Sentence-scoped barriers (e.g. long sentences) concern the sentence as a whole. */
  scope: 'tokens' | 'sentence'
}

/**
 * A token of the analysed text. Concatenating `text + whitespace` of all tokens of all
 * sentences reproduces the analysed text exactly.
 */
export interface Token {
  text: string
  whitespace: string
}

/** One occurrence of a barrier within a sentence. */
export interface BarrierOccurrence {
  /** The `id` of the barrier's type. */
  type: string
  /** Sorted indices into the sentence's `tokens`. */
  tokens: number[]
}

/** An operator, i.e. a verb that states what a task asks for. */
export interface OperatorDefinition {
  /** Stable identifier that operator occurrences refer to. */
  id: string
  operator: string
  definition: string
}

/** One occurrence of an operator within a sentence. */
export interface OperatorOccurrence {
  /** The `id` of the operator. */
  operator: string
  /** The lemma by which the occurrence was matched. */
  lemma: string
  /** Sorted indices into the sentence's `tokens`. */
  tokens: number[]
}

export interface Sentence {
  tokens: Token[]
  /** `null` if barrier analysis was not requested. */
  barriers: BarrierOccurrence[] | null
  /** Sorted indices into `tokens`; `null` if parlance analysis was not requested. */
  parlance: number[] | null
  /** `null` if operator analysis was not requested. */
  operators: OperatorOccurrence[] | null
}

export interface AnalysisResult {
  sentences: Sentence[]
  /** All barrier types occurring in `sentences`, by `id`. */
  barrier_types: Record<string, BarrierType>
  /** All operators occurring in `sentences`, by `id`. */
  operator_definitions: Record<string, OperatorDefinition>
}

/** A technical term ("Fachwort") of a domain's vocabulary. */
export interface ParlanceWord {
  word: string
  pos_tag: string
}

/** A barrier occurrence the translation should resolve. */
export interface TranslationBarrier {
  /** The `id` of the barrier's type. */
  type: string
  /** The affected text in reading order; non-adjacent parts are separate fragments. */
  fragments: string[]
}

export interface TranslationRequest {
  text: string
  strategy: string
  barriers: TranslationBarrier[]
  parlance_words: string[]
}

export interface TranslationResult {
  title: string
  optimized: string
  strategy_used: string
}

export interface Feedback {
  ratings: Record<string, number>
  comment: string
  suggestion: string
}

export interface FeedbackRequest {
  text_original: string
  text_translated: string
  strategy: string
  feedback?: Feedback & {
    mode: 'translation' | 'barrier_analysis'
    barriers: string[]
  }
}

/** An annotation in one of the texts of a validation. */
export interface OccurrenceRef {
  /** The list in `Sentence` that the annotation is part of. */
  layer: 'operators'
  sentence: number
  /** The index of the annotation in the sentence's `layer`. */
  index: number
}

/** A statement of a validator about annotations of the input and/or output text. */
export interface Finding {
  /** What the validator found; each validator has its own labels. */
  label: string
  input: OccurrenceRef[]
  output: OccurrenceRef[]
}

export interface Metric {
  metric: string
  /** `null` if the metric does not apply, e.g. without any operators. */
  score: number | null
  parameters: Record<string, unknown>
  findings: Finding[]
  meta: Record<string, unknown>
}

/** The validation of a translation, based on the analyses of both texts. */
export interface ValidationResult {
  /** The analysis of the input text that findings refer to. */
  input: AnalysisResult
  /** The analysis of the output text that findings refer to. */
  output: AnalysisResult
  results: {
    operator_consistency_deterministic_with_order?: Metric
    operator_consistency_deterministic_without_order?: Metric
  }
}
