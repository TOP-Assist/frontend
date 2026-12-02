// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Editor extension that shows an analysis in the text and keeps track of which
 * sentences still match it while the user edits.
 */

import { Extension } from '@tiptap/core'
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { AnalysisLayout, Occurrence, TokenRef } from './layout'
import { docTextBetween, offsetToPos } from './positions'
import { mapTrackedRanges, type TrackedRange } from './tracking'

export interface AnalysisHighlightOptions {
  getLayout: () => AnalysisLayout | null
  getActiveOccurrences: () => ReadonlySet<string>
  getParlanceTokens: () => ReadonlySet<TokenRef>
  showBarriers: () => boolean
  showParlance: () => boolean
  /** Called whenever the set of sentences that still match the analysis changes. */
  onAnalysedSentencesChange: (sentences: Set<number>) => void
  /** Called whenever the caret of the focused editor moves, with the barriers under it. */
  onCaretOccurrencesChange: (occurrences: string[]) => void
}

/** `null` while no analysis is shown, otherwise the ranges of still-analysed sentences. */
const analysisKey = new PluginKey<readonly TrackedRange[] | null>('analysis')

/** Show `layout` in the editor; sentences whose text no longer matches count as changed. */
export function showAnalysis(view: EditorView, layout: AnalysisLayout | null) {
  view.dispatch(showAnalysisTransaction(view.state, layout))
}

/** The transaction that makes the editor show `layout` (or no analysis for `null`). */
export function showAnalysisTransaction(state: EditorState, layout: AnalysisLayout | null) {
  const { doc } = state
  const ranges = layout
    ? layout.sentences.flatMap((sentence, index) => {
        if (!sentence.content) return []
        const from = offsetToPos(sentence.content.start)
        const to = offsetToPos(sentence.content.end)
        const expected = layout.text.slice(sentence.content.start, sentence.content.end)
        if (to > doc.content.size || docTextBetween(doc, from, to) !== expected) return []
        return [{ sentence: index, from, to }]
      })
    : null
  return state.tr.setMeta(analysisKey, ranges)
}

/** The offset in the analysed text at a document position within an analysed sentence. */
export function analysisOffsetAt(
  state: EditorState,
  layout: AnalysisLayout,
  pos: number,
): number | null {
  const range = analysisKey.getState(state)?.find((r) => r.from <= pos && pos < r.to)
  if (!range) return null
  return pos - shiftOf(range, layout) - offsetToPos(0)
}

/** How far a sentence has moved in the document since the analysis. */
function shiftOf(range: TrackedRange, layout: AnalysisLayout): number {
  return range.from - offsetToPos(layout.sentences[range.sentence]!.content!.start)
}

export function createAnalysisHighlight(options: AnalysisHighlightOptions) {
  return Extension.create({
    name: 'analysisHighlight',
    addProseMirrorPlugins: () => [createAnalysisPlugin(options)],
  })
}

/** The ProseMirror plugin behind `createAnalysisHighlight`. */
export function createAnalysisPlugin(options: AnalysisHighlightOptions) {
  return new Plugin<readonly TrackedRange[] | null>({
    key: analysisKey,
    state: {
      init: () => null,
      apply(tr, ranges) {
        const shown = tr.getMeta(analysisKey) as readonly TrackedRange[] | null | undefined
        if (shown !== undefined) return shown
        if (ranges && tr.docChanged) return mapTrackedRanges(ranges, tr.mapping)
        return ranges
      },
    },
    props: {
      decorations: (state) => decorate(state, options),
      attributes: (state): Record<string, string> =>
        analysisKey.getState(state) && options.getActiveOccurrences().size
          ? { class: 'has-active-barrier' }
          : {},
    },
    view: () => {
      let analysed: string | undefined
      return {
        update(view, previous) {
          const ranges = analysisKey.getState(view.state)
          const sentences = (ranges ?? []).map((r) => r.sentence)
          if (sentences.join() !== analysed) {
            analysed = sentences.join()
            options.onAnalysedSentencesChange(new Set(sentences))
          }

          const { selection } = view.state
          const moved = !selection.eq(previous.selection) || view.state.doc !== previous.doc
          if (!moved || !view.hasFocus()) return
          options.onCaretOccurrencesChange(
            selection.empty ? occurrencesAt(view.state, options, selection.from) : [],
          )
        },
      }
    },
  })
}

/** Token-scoped occurrences underlined at a document position (end inclusive). */
function occurrencesAt(state: EditorState, options: AnalysisHighlightOptions, pos: number) {
  const layout = options.getLayout()
  const ranges = analysisKey.getState(state)
  if (!layout || !ranges) return []
  const range = ranges.find((r) => r.from <= pos && pos <= r.to)
  if (!range) return []
  const offset = pos - shiftOf(range, layout) - offsetToPos(0)
  return layout.segments
    .filter((s) => s.sentence === range.sentence && s.start <= offset && offset <= s.end)
    .flatMap((s) => s.occurrences)
    .filter((id, index, ids) => ids.indexOf(id) === index)
}

function decorate(state: EditorState, options: AnalysisHighlightOptions): DecorationSet | null {
  const layout = options.getLayout()
  const ranges = analysisKey.getState(state)
  const showBarriers = options.showBarriers()
  const showParlance = options.showParlance()
  if (!layout || !ranges || (!showBarriers && !showParlance)) return null

  const bySentence = new Map(ranges.map((range) => [range.sentence, range]))
  const shift = (sentence: number) => {
    const range = bySentence.get(sentence)
    return range ? shiftOf(range, layout) : undefined
  }
  const active = options.getActiveOccurrences()
  const decorations: Decoration[] = []

  if (showBarriers) {
    for (const segment of layout.segments) {
      const by = shift(segment.sentence)
      if (by === undefined) continue
      const isActive = segment.occurrences.some((id) => active.has(id))
      decorations.push(
        Decoration.inline(
          offsetToPos(segment.start) + by,
          offsetToPos(segment.end) + by,
          {
            class: isActive ? 'barrier is-active' : 'barrier',
            'data-occurrences': segment.occurrences.join(' '),
          },
          { kind: 'barrier', occurrences: segment.occurrences, active: isActive },
        ),
      )
    }

    const sentenceScoped = new Map<number, Occurrence[]>()
    for (const occurrence of layout.occurrences) {
      if (occurrence.type.scope !== 'sentence' || !bySentence.has(occurrence.sentence)) continue
      sentenceScoped.set(occurrence.sentence, [
        ...(sentenceScoped.get(occurrence.sentence) ?? []),
        occurrence,
      ])
    }
    for (const [sentence, occurrences] of sentenceScoped) {
      const range = bySentence.get(sentence)!
      const ids = occurrences.map((o) => o.id)
      const titles = occurrences.map((o) => o.type.title)
      const isActive = ids.some((id) => active.has(id))
      decorations.push(
        Decoration.widget(range.from, () => sentenceMarker(ids, titles, isActive), {
          side: -1,
          ignoreSelection: true,
          key: `sentence-barrier:${ids.join(' ')}:${isActive}`,
          kind: 'sentence-marker',
          occurrences: ids,
          active: isActive,
        }),
      )
      if (isActive) {
        decorations.push(
          Decoration.inline(
            range.from,
            range.to,
            { class: 'sentence-barrier is-active' },
            { kind: 'sentence-barrier', occurrences: ids, active: true },
          ),
        )
      }
    }
  }

  if (showParlance) {
    for (const ref of options.getParlanceTokens()) {
      const [sentence, index] = ref.split(':').map(Number) as [number, number]
      const by = shift(sentence)
      const token = layout.sentences[sentence]?.tokens[index]
      if (by === undefined || !token) continue
      decorations.push(
        Decoration.inline(
          offsetToPos(token.start) + by,
          offsetToPos(token.end) + by,
          { class: 'parlance-word' },
          { kind: 'parlance', token: ref },
        ),
      )
    }
  }

  decorations.push(...unanalysedDecorations(state.doc, ranges))
  return DecorationSet.create(state.doc, decorations)
}

function sentenceMarker(ids: string[], titles: string[], isActive: boolean): HTMLElement {
  const marker = document.createElement('span')
  marker.className = isActive ? 'sentence-barrier-marker is-active' : 'sentence-barrier-marker'
  marker.dataset.occurrences = ids.join(' ')
  marker.title = titles.join(', ')
  marker.setAttribute('role', 'img')
  marker.setAttribute('aria-label', titles.join(', '))
  marker.contentEditable = 'false'
  return marker
}

/** Mark all non-whitespace text outside of still-analysed sentences. */
function unanalysedDecorations(
  doc: ProseMirrorNode,
  ranges: readonly TrackedRange[],
): Decoration[] {
  const sorted = [...ranges].sort((a, b) => a.from - b.from)
  const decorations: Decoration[] = []

  doc.descendants((node, pos) => {
    if (!node.isText) return
    const text = node.text ?? ''
    let pieces: [number, number][] = [[pos, pos + text.length]]
    for (const range of sorted) {
      pieces = pieces.flatMap(([from, to]): [number, number][] =>
        range.to <= from || range.from >= to
          ? [[from, to]]
          : ([
              [from, Math.max(from, range.from)],
              [Math.min(to, range.to), to],
            ].filter(([a, b]) => a! < b!) as [number, number][]),
      )
    }
    for (const [from, to] of pieces) {
      const piece = text.slice(from - pos, to - pos)
      const leading = piece.length - piece.trimStart().length
      const trailing = piece.length - piece.trimEnd().length
      if (from + leading >= to - trailing) continue
      decorations.push(
        Decoration.inline(
          from + leading,
          to - trailing,
          { class: 'unanalysed', title: 'Noch nicht analysiert' },
          { kind: 'unanalysed' },
        ),
      )
    }
  })
  return decorations
}
