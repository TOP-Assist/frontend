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

export interface Sentence {
  tokens: Token[]
  /** `null` if barrier analysis was not requested. */
  barriers: BarrierOccurrence[] | null
  /** Sorted indices into `tokens`; `null` if parlance analysis was not requested. */
  parlance: number[] | null
}

export interface AnalysisResult {
  sentences: Sentence[]
  /** All barrier types occurring in `sentences`, by `id`. */
  barrier_types: Record<string, BarrierType>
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

/** Surface token with Unicode code-point offsets [start, end) in the submitted text. */
export interface OperatorOccurrence {
  token: string
  start: number
  end: number
}

export interface OperatorDefinition {
  operator: string
  definition: string
}

export interface OperatorAnalysis {
  operators: string[]
  operators_lemmatized?: string[]
  occurrences?: OperatorOccurrence[]
}

interface OperatorMetric {
  score: number
  meta: {
    input_operators: string[]
    output_operators: string[]
    input_operators_lemmatized: string[]
    output_operators_lemmatized: string[]
    input_occurrences?: OperatorOccurrence[]
    output_occurrences?: OperatorOccurrence[]
  }
}

export interface ValidationResult {
  results: {
    operator_consistency_deterministic_with_order?: OperatorMetric
    operator_consistency_deterministic_without_order?: OperatorMetric
  }
}
