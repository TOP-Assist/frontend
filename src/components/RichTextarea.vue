<!--
SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
SPDX-FileCopyrightText: 2026 deepsight GmbH

SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
  <div
    class="editor"
    v-bind="$attrs"
    :class="{ readonly }"
    @click="focusEditor"
    @dblclick="handleDoubleClick"
    @mouseover="handleMouseOver"
    @mouseleave="setHovered([])"
  >
    <EditorContent v-if="editor" :editor="editor" class="editor-content" />

    <!-- Kontextmenü -->
    <div
      v-if="contextMenu"
      class="context-menu"
      :style="{ top: contextMenu.y + 'px', left: contextMenu.x + 'px' }"
      @mouseleave="closeContextMenu"
    >
      <button
        class="context-menu-item"
        :class="{ remove: contextMenu.isParlance }"
        @click="toggleParlance"
      >
        {{ contextMenu.isParlance ? 'Fachwort entfernen' : 'Fachwort hinzufügen' }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, watch, ref, nextTick } from 'vue'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

import { operatorMatchLabels, type OperatorHighlight } from '@/operatorHighlights'
import { analysisOffsetAt, createAnalysisHighlight, showAnalysis } from '@/analysis/editorExtension'
import type { AnalysisLayout, TokenRef } from '@/analysis/layout'
import { textToDoc } from '@/analysis/positions'

defineOptions({
  inheritAttrs: false,
})

const props = withDefaults(
  defineProps<{
    modelValue?: string
    readonly?: boolean
    highlightMode?: 'all' | 'barriers' | 'operators'
    operators?: OperatorHighlight[]
    placeholder?: string
    /** The analysis of (an earlier version of) the text. */
    analysis?: AnalysisLayout | null
    /** Barrier occurrences to emphasize. */
    activeOccurrences?: ReadonlySet<string>
    parlanceTokens?: ReadonlySet<TokenRef>
  }>(),
  {
    modelValue: '',
    readonly: false,
    highlightMode: 'all',
    operators: () => [],
    placeholder: '',
    analysis: null,
    activeOccurrences: () => new Set(),
    parlanceTokens: () => new Set(),
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  /** The sentences of `analysis` that still match the text. */
  'analysed-sentences': [sentences: Set<number>]
  /** Barrier occurrences under the mouse pointer. */
  'barrier-hover': [occurrences: string[]]
  /** Barrier occurrences under the caret, whenever the caret moves. */
  'barrier-caret': [occurrences: string[]]
  'toggle-parlance': [token: TokenRef]
}>()

const contextMenu = ref<{ x: number; y: number; token: TokenRef; isParlance: boolean } | null>(null)

const isSettingContent = { value: false }

const analysisHighlight = createAnalysisHighlight({
  getLayout: () => props.analysis,
  getActiveOccurrences: () => props.activeOccurrences,
  getParlanceTokens: () => props.parlanceTokens,
  showBarriers: () => props.highlightMode !== 'operators',
  showParlance: () => props.highlightMode === 'all',
  onAnalysedSentencesChange: (sentences) => emit('analysed-sentences', sentences),
  onCaretOccurrencesChange: (occurrences) => emit('barrier-caret', occurrences),
})

const operatorHighlight = Extension.create({
  name: 'operatorHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations({ doc }) {
            if (props.highlightMode === 'barriers' || !props.operators.length) return null

            // Our plain-text editor represents a hard break as one newline and a
            // paragraph boundary as two. Both occupy the same width in the document.
            // Text starts at position 1 and ProseMirror counts UTF-16 code units.
            const positions = [1]
            let position = 1
            for (const character of props.modelValue) {
              position += character.length
              positions.push(position)
            }

            const marks = []
            for (const { start, end, token, match } of props.operators) {
              const from = positions[start]
              const to = positions[end]
              if (from === undefined || to === undefined || from >= to || to > doc.content.size)
                continue
              if (doc.textBetween(from, to) === token) {
                const attributes = match
                  ? {
                      class: 'operator-highlight',
                      'data-match': match,
                      title: operatorMatchLabels[match],
                    }
                  : { class: 'operator-highlight' }
                marks.push(Decoration.inline(from, to, attributes))
              }
            }
            return DecorationSet.create(doc, marks)
          },
        },
      }),
    ]
  },
})

const editor = useEditor({
  content: textToDoc(props.modelValue || ''),
  editable: !props.readonly,
  extensions: [
    StarterKit.configure({
      undoRedo: false,
      bold: false,
      italic: false,
      strike: false,
      code: false,
      codeBlock: false,
      heading: false,
      blockquote: false,
      horizontalRule: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
    }),
    Placeholder.configure({
      placeholder: props.placeholder || '',
      emptyEditorClass: 'is-editor-empty',
      showOnlyWhenEditable: false,
    }),
    analysisHighlight,
    operatorHighlight,
  ],
  onUpdate: ({ editor }) => {
    if (props.readonly || isSettingContent.value) return
    emit('update:modelValue', editor.getText())
  },
  onCreate: ({ editor }) => {
    if (props.analysis) showAnalysis(editor.view, props.analysis)
  },
})

watch(
  () => props.modelValue,
  (value) => {
    if (!editor.value) return
    const text = value || ''
    if (editor.value.getText() === text) return
    isSettingContent.value = true
    editor.value.commands.setContent(textToDoc(text), { emitUpdate: false })
    isSettingContent.value = false
  },
)

watch(
  () => props.readonly,
  (value) => {
    if (!editor.value) return
    editor.value.setEditable(!value)
  },
)

watch(
  () => props.analysis,
  (analysis) => {
    if (editor.value) showAnalysis(editor.value.view, analysis)
  },
)

watch(
  [
    () => props.highlightMode,
    () => props.activeOccurrences,
    () => props.parlanceTokens,
    () => props.operators,
  ],
  () => {
    if (!editor.value) return
    editor.value.view.dispatch(editor.value.state.tr)
  },
  { deep: true },
)

const focusEditor = () => {
  contextMenu.value = null
  if (!editor.value || props.readonly) return
  editor.value.commands.focus()
}

let hovered = ''
const setHovered = (occurrences: string[]) => {
  if (occurrences.join(' ') === hovered) return
  hovered = occurrences.join(' ')
  emit('barrier-hover', occurrences)
}

const handleMouseOver = (event: MouseEvent) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-occurrences]')
  setHovered(target?.dataset.occurrences?.split(' ') ?? [])
}

/** Scroll the first highlight of a barrier occurrence into view. */
const revealOccurrence = (id: string) => {
  const editorElement = editor.value?.view.dom
  const target = editorElement?.querySelector(`[data-occurrences~="${id}"]`)
  target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

defineExpose({ revealOccurrence })

const handleDoubleClick = async (e: MouseEvent) => {
  if (props.readonly || !props.analysis) return

  // Wait until ProseMirror has selected the double-clicked word.
  await nextTick()
  if (!editor.value) return

  const { state } = editor.value
  const offset = analysisOffsetAt(state, props.analysis, state.selection.from)
  const token = offset === null ? null : props.analysis.tokenAt(offset)
  if (!token) return

  contextMenu.value = {
    x: e.clientX,
    y: e.clientY,
    token: token.ref,
    isParlance: props.parlanceTokens.has(token.ref),
  }
}

const toggleParlance = () => {
  if (contextMenu.value) emit('toggle-parlance', contextMenu.value.token)
  closeContextMenu()
}

const closeContextMenu = () => {
  contextMenu.value = null
}

onBeforeUnmount(() => {
  editor.value?.destroy()
})
</script>

<style scoped>
.editor {
  width: 100%;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
}

.editor-content {
  min-height: 100%;
}

.editor.readonly {
  cursor: default;
}

:deep(.ProseMirror) {
  outline: none;
  white-space: pre-wrap;
  min-height: 100%;
}

:deep(.ProseMirror p.is-editor-empty:first-child::before) {
  content: attr(data-placeholder);
  color: #999;
  pointer-events: none;
  user-select: none;
  float: left;
  height: 0;
}

:deep(.barrier) {
  text-decoration: underline;
  text-decoration-color: #589b7a;
  text-underline-offset: 3px;
  text-decoration-thickness: 2px;
  border-radius: 2px;
  transition:
    background-color 0.15s ease,
    text-decoration-color 0.15s ease;
}

/* While a barrier is explored, all other barriers recede. */
:deep(.has-active-barrier .barrier) {
  text-decoration-color: #589b7a55;
}

:deep(.has-active-barrier .barrier.is-active) {
  background-color: #589b7a33;
  text-decoration-color: #2f6b4d;
}

:deep(.sentence-barrier.is-active) {
  background-color: #589b7a1f;
}

:deep(.sentence-barrier-marker) {
  display: inline-block;
  width: 0.35em;
  height: 1em;
  margin-right: 0.25em;
  vertical-align: -0.1em;
  border-radius: 0.2em;
  background-color: #589b7a99;
  cursor: default;
}

:deep(.sentence-barrier-marker.is-active) {
  background-color: #2f6b4d;
}

/* Text that was changed since the analysis and therefore has not been analysed. */
:deep(.unanalysed) {
  background-image: repeating-linear-gradient(
    135deg,
    transparent 0 3px,
    rgba(0, 0, 0, 0.09) 3px 6px
  );
  border-radius: 2px;
}

:deep(.parlance-word) {
  font-weight: bold;
  position: relative;
}

:deep(.parlance-word::before) {
  content: 'Fachwort';
  position: absolute;
  bottom: 125%;
  left: 50%;
  transform: translateX(-50%);
  background-color: rgba(0, 0, 0, 0.85);
  color: white;
  padding: 6px 10px;
  border-radius: 4px;
  font-size: 0.75em;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.3s ease;
  z-index: 10;
  font-weight: normal;
}

:deep(.parlance-word:hover::before) {
  opacity: 1;
}

:deep(.context-menu) {
  position: fixed;
  background: white;
  border: 1px solid #ddd;
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  z-index: 1000;
  min-width: 200px;
  overflow: hidden;
}

:deep(.context-menu-item) {
  display: block;
  width: 100%;
  padding: 10px 16px;
  border: none;
  background: none;
  text-align: left;
  cursor: pointer;
  font-size: 0.95rem;
  transition: background-color 0.2s;
  color: #333;
}

:deep(.context-menu-item:hover) {
  background-color: #f5f5f5;
}

:deep(.context-menu-item.remove:hover) {
  background-color: #ffe0e0;
  color: #d32f2f;
}
</style>
