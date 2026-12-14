<!--
SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
SPDX-FileCopyrightText: 2026 deepsight GmbH

SPDX-License-Identifier: AGPL-3.0-or-later
-->

<script setup lang="ts">
import { computed, ref, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import {
  analyzeText,
  analyzeOperators,
  validateTranslation,
  type OperatorAnalysis,
  type ValidationResult,
  fetchBarrierDefinitions,
  fetchParlanceWords,
  submitFeedback,
  translateText,
  type BarrierType,
  type Feedback,
  type FeedbackRequest,
  type ParlanceWord,
} from '@/api'
import { compareOperatorPositions } from '@/operatorHighlights'
import { translationBarriers, translationParlance, type BarrierFocus } from '@/analysis/exploration'
import { layoutAnalysis, type AnalysisLayout, type TokenRef } from '@/analysis/layout'
import { useBarrierExploration } from '@/analysis/useBarrierExploration'
import BarrierList from '@/components/BarrierList.vue'
import FeedbackModal from '@/components/FeedbackModal.vue'
import OperatorInspector from '@/components/OperatorInspector.vue'
import OperatorComparison from '@/components/OperatorComparison.vue'
import RichTextarea from '@/components/RichTextarea.vue'
import AnalysisResults from '@/components/AnalysisResults.vue'
import TranslationResult from '@/components/TranslationResult.vue'
import { translationDocument } from '@/components/translationMarkdown'
import DomainSelector from '@/components/DomainSelector.vue'
import QueueOverlay from '@/components/QueueOverlay.vue'

const src_text = ref<string>('')
const src_analysis_text = ref('')
const src_text_cached = ref<string>('')
const target_text = ref('')
const translation_mode = ref(true)
const selectedDomain = ref<string | null>(localStorage.getItem('selectedDomain') || '')
localStorage.setItem('selectedDomain', selectedDomain.value || '')

watch(selectedDomain, (val) => {
  localStorage.setItem('selectedDomain', val || '')
})

const wait_res = ref(false)
const operatorAnalysis = ref<OperatorAnalysis>()
const analysisTab = ref<'Barrieren' | 'Operatoren'>('Barrieren')
const operatorStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const comparison = ref<ValidationResult['results']>()
const comparisonStatus = ref<'loading' | 'ready' | 'error'>()
let analysisRequest = 0
let translationRequest = 0

const comparisonMeta = computed(
  () => comparison.value?.operator_consistency_deterministic_with_order?.meta,
)
const comparedOperators = computed(() => {
  const meta = comparisonMeta.value
  if (!meta) return
  return {
    input: compareOperatorPositions(
      meta.input_occurrences,
      meta.input_operators_lemmatized,
      meta.output_operators_lemmatized,
    ),
    output: compareOperatorPositions(
      meta.output_occurrences,
      meta.output_operators_lemmatized,
      meta.input_operators_lemmatized,
    ),
  }
})
const renderedTranslation = computed(() =>
  translationDocument(target_text.value, comparedOperators.value?.output),
)
const sourceOperators = computed(() =>
  translation_mode.value && comparisonMeta.value
    ? comparedOperators.value?.input
    : operatorAnalysis.value?.occurrences?.map((occurrence, i) => ({
        ...occurrence,
        lemma:
          operatorAnalysis.value?.operators_lemmatized?.[i] ?? operatorAnalysis.value?.operators[i],
      })),
)

watch(
  src_text,
  () => {
    analysisRequest++
    translationRequest++
    operatorAnalysis.value = undefined
    operatorStatus.value = 'idle'
    comparison.value = undefined
    comparisonStatus.value = undefined
    src_text_cached.value = ''
    wait_res.value = false
    // An analysis still in flight is discarded, as it no longer matches the text.
    if (analysisStatus.value === 'loading') analysisStatus.value = analysis.value ? 'ready' : 'idle'
  },
  { flush: 'sync' },
)
const show_feedback_modal = ref(false)
const show_barrier_lexikon_modal = ref(false)
const strategy = ref('default')
const all_barriers = ref<BarrierType[]>([])
const all_parlance_words = ref<ParlanceWord[]>([])

const sourceEditor = useTemplateRef<InstanceType<typeof RichTextarea>>('sourceEditor')
const analysis = shallowRef<AnalysisLayout | null>(null)
const analysisStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
/** Sentences of the analysis that the user has not changed since. */
const analysedSentences = shallowRef<ReadonlySet<number>>(new Set())
const parlanceTokens = shallowRef<ReadonlySet<TokenRef>>(new Set())
const {
  hovered: hoveredBarriers,
  pinned: pinnedBarriers,
  activeOccurrences,
  hoverOccurrences,
  pinOccurrences,
} = useBarrierExploration(analysis)

function pinFromList(focus: BarrierFocus | null) {
  pinnedBarriers.value = focus
  if (focus?.kind === 'occurrences') sourceEditor.value?.revealOccurrence(focus.ids[0]!)
}

function toggleParlance(token: TokenRef) {
  const next = new Set(parlanceTokens.value)
  if (!next.delete(token)) next.add(token)
  parlanceTokens.value = next
}
const parlance_treshold = ref(parseInt(localStorage.getItem('parlance_treshold') ?? '') || 270)
localStorage.setItem('parlance_treshold', String(parlance_treshold.value))
watch(parlance_treshold, (val) => {
  localStorage.setItem('parlance_treshold', String(val))
})

const tooltip_disabled = ref(false)

watch(
  selectedDomain,
  () => {
    get_parlance_words()
  },
  { immediate: true },
)

onMounted(() => {
  get_all_barriers()
})

function store_feedback(feedbackData: Feedback) {
  store_translation({
    feedback: {
      ...feedbackData,
      mode: translation_mode.value ? 'translation' : 'barrier_analysis',
      // TODO: Feedback is deprecated and will be removed with the next release, so it
      // keeps identifying barriers by title instead of adopting the barrier types.
      barriers: translation_mode.value
        ? []
        : (analysis.value?.occurrences ?? [])
            .filter((occurrence) => analysedSentences.value.has(occurrence.sentence))
            .map((occurrence) => occurrence.type.title),
    },
  })
}

function reset_values() {
  src_text.value = ''
  src_analysis_text.value = ''
  src_text_cached.value = ''
  target_text.value = ''
  analysis.value = null
  analysisStatus.value = 'idle'
  parlanceTokens.value = new Set()
}

async function translate() {
  const input = src_text.value
  if (!input.trim() || input === src_text_cached.value) {
    return
  }
  const request = ++translationRequest
  target_text.value = ''
  wait_res.value = true
  try {
    const result = await translateText({
      text: input,
      strategy: strategy.value,
      barriers: analysis.value ? translationBarriers(analysis.value, analysedSentences.value) : [],
      parlance_words: analysis.value
        ? translationParlance(analysis.value, analysedSentences.value, parlanceTokens.value)
        : [],
    })
    if (request !== translationRequest) return
    target_text.value = `${result.title}\n\n${result.optimized}`
    strategy.value = result.strategy_used

    src_text_cached.value = input
    void compareOperators(src_analysis_text.value, renderedTranslation.value.text, request)
  } catch {
    if (request !== translationRequest) return
    target_text.value = 'Ups! Etwas ist schiefgelaufen. Bitte versuchen Sie es später erneut.'
  } finally {
    if (request === translationRequest) wait_res.value = false
  }
}

async function compareOperators(input: string, output: string, request: number) {
  comparisonStatus.value = 'loading'
  try {
    const { results } = await validateTranslation(input, output)
    if (request !== translationRequest) return
    if (
      !results.operator_consistency_deterministic_with_order ||
      !results.operator_consistency_deterministic_without_order
    ) {
      comparisonStatus.value = 'error'
      return
    }
    comparison.value = results
    comparisonStatus.value = 'ready'
  } catch {
    if (request === translationRequest) comparisonStatus.value = 'error'
  }
}

async function analyzeSourceOperators(input: string, request: number) {
  try {
    const result = await analyzeOperators(input)
    if (request !== analysisRequest) return
    operatorAnalysis.value = result
    operatorStatus.value = 'ready'
  } catch {
    if (request === analysisRequest) operatorStatus.value = 'error'
  }
}

async function analyzeSource() {
  const input = src_analysis_text.value
  if (!input.trim()) return
  const request = ++analysisRequest
  operatorAnalysis.value = undefined
  operatorStatus.value = 'loading'
  void analyzeSourceOperators(input, request)
  analysisStatus.value = 'loading'
  try {
    const answer = await analyzeText(input, all_parlance_words.value)
    if (request !== analysisRequest) return
    const layout = layoutAnalysis(answer)
    analysis.value = layout
    parlanceTokens.value = new Set(layout.parlance)
    analysisStatus.value = 'ready'
  } catch (error) {
    console.error('API Fehler:', error)
    if (request === analysisRequest) analysisStatus.value = 'error'
  }
}

async function get_parlance_words() {
  if (!selectedDomain.value) {
    all_parlance_words.value = []
    return
  }
  try {
    all_parlance_words.value = await fetchParlanceWords(
      selectedDomain.value,
      parlance_treshold.value,
    )
  } catch {
    all_parlance_words.value = []
  }
}

async function get_all_barriers() {
  try {
    all_barriers.value = await fetchBarrierDefinitions()
  } catch {
    all_barriers.value = []
  }
}

async function store_translation(infos: Pick<FeedbackRequest, 'feedback'> = {}) {
  const body: FeedbackRequest = {
    text_original: src_text.value,
    text_translated: target_text.value,
    strategy: strategy.value,
    ...infos,
  }
  try {
    await submitFeedback(body)
  } catch (error) {
    console.log(error)
  }
}

const copy_success_message = ref(false)
function copy_to_clipboard() {
  navigator.clipboard.writeText(target_text.value)
  copy_success_message.value = true
  // make the popover invisible again after 1.5 seconds
  setTimeout(() => {
    copy_success_message.value = false
  }, 1500)
}

// Click handlers: each action also hides the button's tooltip.
function on_reset() {
  reset_values()
  tooltip_disabled.value = true
}

function on_translate() {
  translate()
  translation_mode.value = true
}

function on_analyze() {
  analysisTab.value = 'Barrieren'
  analyzeSource()
  translation_mode.value = false
  tooltip_disabled.value = true
}

function open_feedback_modal() {
  show_feedback_modal.value = true
  tooltip_disabled.value = true
}

function on_copy() {
  copy_to_clipboard()
  tooltip_disabled.value = true
}
</script>

<template>
  <OperatorInspector
    class="assistant-workspace"
    :input="sourceOperators"
    :output="comparedOperators?.output"
    :translation-mode="translation_mode"
  >
    <div class="domain-selector-container">
      <div id="formatting-tools"></div>
      <DomainSelector v-model="selectedDomain" />
    </div>
    <div class="textarea-container source-editor">
      <RichTextarea
        ref="sourceEditor"
        class="textarea"
        v-model="src_text"
        :highlight-mode="
          translation_mode ? 'all' : analysisTab === 'Barrieren' ? 'barriers' : 'operators'
        "
        :operators="sourceOperators"
        v-model:analysis-text="src_analysis_text"
        :analysis="analysis"
        :active-occurrences="activeOccurrences"
        :parlance-tokens="parlanceTokens"
        placeholder="Prüfungsaufgabe hier eingeben oder einfügen"
        @analysed-sentences="analysedSentences = $event"
        @barrier-hover="hoverOccurrences"
        @barrier-caret="pinOccurrences"
        @toggle-parlance="toggleParlance"
      />
      <button
        v-if="src_text"
        id="delete-btn"
        class="icon-btn delete-btn"
        @click="on_reset"
        @mouseleave="tooltip_disabled = false"
        @focus="tooltip_disabled = false"
        @blur="tooltip_disabled = false"
      >
        <img src="@/assets/icons/delete.png" alt="Delete" />
        <span v-if="!tooltip_disabled" class="tooltip-text">Den Text löschen!</span>
      </button>
    </div>

    <div class="btns-container">
      <button class="optimieren-btn" @click="on_translate" :disabled="!src_text.trim()">
        Optimieren
      </button>
      <button
        class="optimieren-btn barriere"
        @click="on_analyze"
        @mouseleave="tooltip_disabled = false"
        @focus="tooltip_disabled = false"
        @blur="tooltip_disabled = false"
        :disabled="!src_analysis_text.trim()"
      >
        Analysieren
        <span v-if="!tooltip_disabled" class="tooltip-text">
          Analysiere den Text auf Sprachbarrieren und Operatoren.
        </span>
      </button>
    </div>

    <!-- Right side: Translated text and icons -->
    <div v-if="translation_mode" class="textarea-container result-pane">
      <TranslationResult class="textarea" id="right-box" :html="renderedTranslation.html" />
      <div v-if="wait_res" class="skeleton">
        <div class="skeleton-text shimmer"></div>
        <div class="skeleton-text shimmer"></div>
        <div class="skeleton-text shimmer"></div>
        <div class="skeleton-text shimmer"></div>
        <div class="skeleton-text short shimmer"></div>
        <QueueOverlay
          :wait-res="wait_res"
          :delay-ms="8000"
          theme="light"
          :closable="false"
          :close-on-backdrop="false"
        />
      </div>
      <div v-if="target_text" class="icons result-footer">
        <OperatorComparison
          v-if="comparisonStatus"
          :status="comparisonStatus"
          :results="comparison"
        />

        <button
          class="icon-btn"
          v-if="target_text"
          @click="open_feedback_modal"
          @mouseleave="tooltip_disabled = false"
          @focus="tooltip_disabled = false"
          @blur="tooltip_disabled = false"
        >
          <img src="@/assets/icons/rate.png" alt="Rate" />
          <span v-if="!tooltip_disabled" class="tooltip-text">Bewerten Sie das Ergebnis.</span>
        </button>
        <button
          class="icon-btn"
          v-if="target_text"
          @click="on_copy"
          @mouseleave="tooltip_disabled = false"
          @focus="tooltip_disabled = false"
          @blur="tooltip_disabled = false"
        >
          <img src="@/assets/icons/copy.png" alt="Copy" />
          <span v-if="!tooltip_disabled" class="tooltip-text">Kopieren Sie das Ergebnis.</span>
          <span v-if="copy_success_message" class="tooltip-text">Erfolgreich kopiert!</span>
        </button>
      </div>
    </div>
    <AnalysisResults
      v-show="!translation_mode"
      v-model:tab="analysisTab"
      class="textarea result-pane"
      :analysis="operatorAnalysis"
      :status="operatorStatus"
    >
      <template #barriers>
        <BarrierList
          :analysis="analysis"
          :status="analysisStatus"
          :analysed-sentences="analysedSentences"
          :active-occurrences="activeOccurrences"
          :pinned="pinnedBarriers"
          @hover="hoveredBarriers = $event"
          @pin="pinFromList"
          @reanalyze="analyzeSource"
        />
      </template>
      <div class="icons">
        <button
          class="icon-btn"
          @click="open_feedback_modal"
          @mouseleave="tooltip_disabled = false"
          @focus="tooltip_disabled = false"
          @blur="tooltip_disabled = false"
        >
          <img src="@/assets/icons/rate.png" alt="Rate" />
          <span v-if="!tooltip_disabled" class="tooltip-text">Bewerten Sie die Analyse.</span>
        </button>
      </div>
    </AnalysisResults>
  </OperatorInspector>

  <transition name="fade">
    <div
      v-if="show_feedback_modal"
      class="feedback-modal"
      style="position: absolute; top: 70px; left: 30px; z-index: 999"
    >
      <FeedbackModal
        :text="target_text"
        :is_visible="show_feedback_modal"
        :is_translate_model="translation_mode"
        @give-feedback="store_feedback"
        @close="show_feedback_modal = false"
      />
    </div>
  </transition>

  <transition name="fade">
    <div v-if="show_barrier_lexikon_modal" class="barrier-lexikon-modal">
      <div class="modal-overlay" @click="show_barrier_lexikon_modal = false"></div>
      <div class="modal-content">
        <div class="modal-header">
          <h2>Barriere-Lexikon</h2>
          <button class="close-btn" @click="show_barrier_lexikon_modal = false">✕</button>
        </div>
        <div class="modal-body">
          <div v-if="all_barriers.length === 0" class="no-barriers">Keine Barrieren verfügbar.</div>
          <div v-else class="barriers-list">
            <div v-for="(barrier, index) in all_barriers" :key="index" class="barrier-item">
              <h3 class="barrier-title">{{ barrier.title }}</h3>
              <p class="barrier-description">{{ barrier.description }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </transition>
</template>

<style>
/* style for modal */
.feedback-modal {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 99; /* Ensure the modal is on top */
  display: flex;
  width: 45%; /* Adjust the width as needed */
  min-width: 500px;
  height: auto; /* Adjust the height as needed */
  /*background-color: whitesmoke; /* Background color for the modal */
  /*border-radius: 10px; /* Rounded corners */
  /*box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2); /* Shadow effect */
  /*padding: 20px; /* Padding inside the modal */
}
/* style for Survey End*/
.assistant-workspace {
  --panel-radius: 15px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-areas:
    'domain .'
    'source result'
    'actions .';
  column-gap: 20px;
  align-items: start;
  width: 100%;
}
.domain-selector-container {
  grid-area: domain;
}
.source-editor {
  grid-area: source;
}
.result-pane {
  grid-area: result;
}
.btns-container {
  grid-area: actions;
}

@media (max-width: 768px) {
  .assistant-workspace {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'domain' 'source' 'actions' 'result';
  }
  .result-pane {
    margin-top: 20px;
  }
}

.textarea-container {
  position: relative;
  width: 100%;
}

.source-editor .textarea {
  padding-right: max(4vh, calc(2vh + 22px));
}
.domain-selector-container {
  display: flex;
  flex-wrap: wrap-reverse;
  justify-content: space-between;
  align-items: center;
  gap: 0.3rem 0.5rem;
  box-sizing: border-box;
  width: 100%;
  padding: 3px 0;
  margin-bottom: 5px;
}

#formatting-tools {
  min-width: 0;
  max-width: 100%;
}

.domain-select {
  padding: 0.25rem;
  font: inherit;
  font-size: 0.875rem;
}

#delete-btn {
  position: absolute;
  /*bottom: 20px;*/
  top: 15px;
  right: 15px;
  width: 2vh;
  height: 2vh;
  background-color: white;
  border: none;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  /*transition: background-color 0.3s, transform 0.2s;*/
  padding: 5px;
  box-shadow: none;
}

#delete-btn img {
  width: 15px;
  height: 15px;
}

#delete-btn:hover {
  transform: scale(1.1);
}

.textarea {
  width: 100%;
  min-height: 350px;
  max-height: 350px;
  padding: 1vh 4vh 1vh 1vh;
  font-size: 1.1rem;
  background-color: white;
  letter-spacing: normal;
  font-variant-ligatures: none;
  tab-size: 2;
  border-radius: var(--panel-radius);
  box-sizing: border-box;
  resize: none !important;
}

.textarea:focus,
textarea:hover {
  outline: 2px solid #589b79; /* background - border contrast : 4.57*/
  outline-offset: 0;
}

.btns-container {
  display: flex;
  gap: 20px;
  justify-content: flex-end;
}

.optimieren-btn {
  margin-top: 10px;
  /* margin-left: 70%; */
  padding: 10px;
  width: 35%;

  font-size: 1.1rem; /* minimal 18px requirement : 1.1rem*/
  font-weight: bold;
  border-radius: 20px;
  background-color: #589b79; /* background - text contrast : 6.38 */
  color: #000000;
  cursor: pointer;
  transition:
    background-color 0.3s,
    opacity 0.9s;
  border: 2px solid transparent;
}

.optimieren-btn:disabled {
  background-color: #cccccc;
  color: #666666;
  cursor: default;
  opacity: 0.6;
}

.optimieren-btn:not(:disabled):hover {
  background-color: rgb(231, 228, 228);
  opacity: 0.9;
  border: 2px solid grey;
  /* margin-top: 6px; */
  transform: translateY(-1px);
}

.textarea-container.result-pane {
  background: rgb(231, 228, 228);
  border-radius: var(--panel-radius);
  height: 350px;
  display: flex;
  flex-direction: column;
}

.result-footer.icons {
  position: static;
  align-items: center;
  justify-content: flex-end;
  border-top: 1px solid #d2d3cf;
  padding: 0.5rem 1rem 0.65rem;
  padding-inline-start: 1vh;
}

#right-box {
  flex: 1;
  min-height: 0;
  background-color: rgb(231, 228, 228);
  border: none;
}
#right-box:focus {
  border: none;
  outline: none;
}

.skeleton {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  padding: 8px;
  box-sizing: border-box;
  pointer-events: none;
  border-radius: 4px;
  z-index: 2;
}
.skeleton-text {
  background-color: #c6c6c6;
  border-radius: 4px;
  margin-bottom: 12px;
  padding: 2px;
  position: relative;
  overflow: hidden;
}
.skeleton-text {
  width: 90%;
  height: 18px;
}
.skeleton-text.short {
  width: 60%;
}
.shimmer::before {
  content: '';
  position: absolute;
  top: 0;
  left: -150px;
  height: 100%;
  width: 150px;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.4), transparent);
  animation: shimmer 1.2s infinite;
}

@keyframes shimmer {
  100% {
    transform: translateX(300px);
  }
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.5s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/* Barrier Lexikon Modal */
.barrier-lexikon-modal {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: rgba(0, 0, 0, 0.5);
  cursor: pointer;
}

.modal-content {
  position: relative;
  background: white;
  border-radius: 8px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
  width: 90%;
  max-width: 600px;
  max-height: 80vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px;
  border-bottom: 1px solid #e0e0e0;
}

.modal-header h2 {
  margin: 0;
  font-size: 1.5rem;
}

.close-btn {
  background: none;
  border: none;
  font-size: 1.5rem;
  cursor: pointer;
  padding: 0;
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  transition: background-color 0.2s;
}

.close-btn:hover {
  background-color: #f0f0f0;
}

.modal-body {
  overflow-y: auto;
  padding: 20px;
  flex: 1;
}

.barriers-list {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.barrier-item {
  padding: 16px;
  border: 1px solid #e0e0e0;
  border-radius: 6px;
  transition: all 0.2s;
}

.barrier-item:hover {
  border-color: #589b7a;
  box-shadow: 0 2px 8px rgba(88, 155, 122, 0.1);
}

.barrier-title {
  margin: 0 0 8px 0;
  font-size: 1.1rem;
  color: #589b7a;
  font-weight: 600;
}

.barrier-description {
  margin: 0;
  color: #555;
  line-height: 1.5;
}

.no-barriers {
  text-align: center;
  color: #999;
  padding: 40px 20px;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
