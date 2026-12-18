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
import { docText } from './positions'
import { mapTrackedRanges, type TrackedRange } from './tracking'
import type { MatchedOperator } from './validation'

export interface AnalysisHighlightOptions {
  /** Identifies the analysis, so that one editor can show several; see `createAnalysisKey`. */
  key?: AnalysisKey
  getLayout: () => AnalysisLayout | null
  getActiveOccurrences: () => ReadonlySet<string>
  getParlanceTokens: () => ReadonlySet<TokenRef>
  showBarriers: () => boolean
  showParlance: () => boolean
  showOperators: () => boolean
  /** How the operators compare to the operators of another text, by operator id. */
  getOperatorMatches?: () => ReadonlyMap<string, MatchedOperator>
  /** Whether to mark the text outside of the analysed sentences; `true` by default. */
  markUnanalysed?: boolean
  /** Called whenever the set of sentences that still match the analysis changes. */
  onAnalysedSentencesChange: (sentences: Set<number>) => void
  /** Called whenever the caret of the focused editor moves, with the barriers under it. */
  onCaretOccurrencesChange: (occurrences: string[]) => void
}

/**
 * Where the content of an analysed sentence is in the document, relative to the `from`
 * of its tracked range. A sentence can span blocks, so its text is not contiguous in the
 * document; but no edit has touched it while it is tracked, so its inner layout is fixed.
 */
interface Placement {
  /** The offset of the sentence content in the analysed text. */
  start: number
  /** Per string unit of the content: its position minus `from`, if it has a position. */
  positions: readonly (number | undefined)[]
}

interface ShownAnalysis {
  /** The ranges of the sentences that still match the analysis. */
  ranges: readonly TrackedRange[]
  placements: ReadonlyMap<number, Placement>
}

/** Identifies an analysis shown in the editor; its state is `null` while none is shown. */
export type AnalysisKey = PluginKey<ShownAnalysis | null>

/** A key for an analysis shown in addition to the default one. */
export function createAnalysisKey(name: string): AnalysisKey {
  return new PluginKey(name)
}

const analysisKey = createAnalysisKey('analysis')

/** Show `layout` in the editor; sentences whose text no longer matches count as changed. */
export function showAnalysis(
  view: EditorView,
  layout: AnalysisLayout | null,
  key: AnalysisKey = analysisKey,
) {
  view.dispatch(showAnalysisTransaction(view.state, layout, key))
}

/**
 * The transaction that makes the editor show `layout` (or no analysis for `null`).
 *
 * Each sentence is looked up at the offset `located` gives for it, by default where it
 * was in the analysed text; sentences missing from `located` count as changed.
 */
export function showAnalysisTransaction(
  state: EditorState,
  layout: AnalysisLayout | null,
  key: AnalysisKey = analysisKey,
  located?: ReadonlyMap<number, number>,
) {
  let shown: ShownAnalysis | null = null
  if (layout) {
    const { text, positions } = docText(state.doc)
    const ranges: TrackedRange[] = []
    const placements = new Map<number, Placement>()
    layout.sentences.forEach((sentence, index) => {
      if (!sentence.content) return
      const start = located ? located.get(index) : sentence.content.start
      if (start === undefined) return
      const end = start + sentence.content.end - sentence.content.start
      const expected = layout.text.slice(sentence.content.start, sentence.content.end)
      if (text.slice(start, end) !== expected) return

      const units = positions.slice(start, end)
      const bounds = positionBounds(units)
      if (!bounds) return
      const first = bounds.from
      ranges.push({ sentence: index, from: first, to: bounds.to })
      placements.set(index, {
        start: sentence.content.start,
        positions: units.map((pos) => (pos === undefined ? undefined : pos - first)),
      })
    })
    shown = { ranges, placements }
  }
  return state.tr.setMeta(key, shown)
}

/**
 * The transaction that keeps showing `layout` after the whole document was replaced, as
 * editing its Markdown source does: sentences within the unchanged beginning and end of
 * the text stay analysed. `previous` is the state before the replacement.
 */
export function relocateAnalysisTransaction(
  state: EditorState,
  previous: EditorState,
  layout: AnalysisLayout | null,
  key: AnalysisKey = analysisKey,
) {
  const shown = key.getState(previous)
  if (!layout || !shown) return showAnalysisTransaction(state, layout, key)

  const before = docText(previous.doc)
  const after = docText(state.doc).text
  const shared = Math.min(before.text.length, after.length)
  let prefix = 0
  while (prefix < shared && before.text[prefix] === after[prefix]) prefix++
  let suffix = 0
  while (
    suffix < shared - prefix &&
    before.text[before.text.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++
  }

  const offsets = new Map(before.positions.map((pos, offset) => [pos, offset]))
  const located = new Map<number, number>()
  for (const range of shown.ranges) {
    const placement = shown.placements.get(range.sentence)!
    const start = offsets.get(range.from)! - placement.positions.indexOf(0)
    const end = start + placement.positions.length
    // Like in the editor, a change directly at a sentence's start or end touches it.
    if (end < prefix) located.set(range.sentence, start)
    else if (start > before.text.length - suffix)
      located.set(range.sentence, start + after.length - before.text.length)
  }
  return showAnalysisTransaction(state, layout, key, located)
}

/** The document range of the analysed text [start, end) within a tracked sentence. */
function rangeIn(range: TrackedRange, placement: Placement, start: number, end: number) {
  const bounds = positionBounds(
    placement.positions.slice(start - placement.start, end - placement.start),
  )
  return bounds && { from: range.from + bounds.from, to: range.from + bounds.to }
}

/** The range from the first to after the last of some positions, skipping missing ones. */
function positionBounds(positions: readonly (number | undefined)[]) {
  const defined = positions.filter((pos) => pos !== undefined)
  if (!defined.length) return null
  return { from: defined[0]!, to: defined[defined.length - 1]! + 1 }
}

/** The offset in the analysed text at a document position within a tracked sentence. */
function offsetIn(range: TrackedRange, placement: Placement, pos: number): number | null {
  const relative = pos - range.from
  const at = placement.positions.indexOf(relative)
  if (at >= 0) return placement.start + at
  // The position after the sentence's last character.
  const before = placement.positions.lastIndexOf(relative - 1)
  return before >= 0 ? placement.start + before + 1 : null
}

/** The tracked sentence around a document position, with its placement. */
function sentenceAt(shown: ShownAnalysis | null | undefined, pos: number, includeEnd: boolean) {
  const range = shown?.ranges.find((r) => r.from <= pos && (includeEnd ? pos <= r.to : pos < r.to))
  return range && { range, placement: shown!.placements.get(range.sentence)! }
}

/** The offset in the analysed text at a document position within an analysed sentence. */
export function analysisOffsetAt(state: EditorState, pos: number): number | null {
  const found = sentenceAt(analysisKey.getState(state), pos, false)
  return found ? offsetIn(found.range, found.placement, pos) : null
}

/** An editor extension showing an analysis; `name` must be unique among the extensions. */
export function createAnalysisHighlight(
  options: AnalysisHighlightOptions,
  name = 'analysisHighlight',
) {
  return Extension.create({
    name,
    addProseMirrorPlugins: () => [createAnalysisPlugin(options)],
  })
}

/** The ProseMirror plugin behind `createAnalysisHighlight`. */
export function createAnalysisPlugin(options: AnalysisHighlightOptions) {
  const key = options.key ?? analysisKey
  return new Plugin<ShownAnalysis | null>({
    key,
    state: {
      init: () => null,
      apply(tr, shown) {
        const meta = tr.getMeta(key) as ShownAnalysis | null | undefined
        if (meta !== undefined) return meta
        if (shown && tr.docChanged) {
          const ranges = mapTrackedRanges(shown.ranges, tr.mapping)
          return ranges === shown.ranges ? shown : { ...shown, ranges }
        }
        return shown
      },
    },
    props: {
      decorations: (state) => decorate(state, options),
      attributes: (state): Record<string, string> =>
        key.getState(state) && options.getActiveOccurrences().size
          ? { class: 'has-active-barrier' }
          : {},
    },
    view: () => {
      let analysed: string | undefined
      return {
        update(view, previous) {
          const ranges = key.getState(view.state)?.ranges ?? []
          const sentences = ranges.map((r) => r.sentence)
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
  const found = sentenceAt((options.key ?? analysisKey).getState(state), pos, true)
  if (!layout || !found) return []
  const offset = offsetIn(found.range, found.placement, pos)
  if (offset === null) return []
  return layout.segments
    .filter((s) => s.sentence === found.range.sentence && s.start <= offset && offset <= s.end)
    .flatMap((s) => s.occurrences)
    .filter((id, index, ids) => ids.indexOf(id) === index)
}

function decorate(state: EditorState, options: AnalysisHighlightOptions): DecorationSet | null {
  const layout = options.getLayout()
  const shown = (options.key ?? analysisKey).getState(state)
  const showBarriers = options.showBarriers()
  const showParlance = options.showParlance()
  const showOperators = options.showOperators()
  if (!layout || !shown || (!showBarriers && !showParlance && !showOperators)) return null

  const bySentence = new Map(shown.ranges.map((range) => [range.sentence, range]))
  const locate = (sentence: number, start: number, end: number) => {
    const range = bySentence.get(sentence)
    return range ? rangeIn(range, shown.placements.get(sentence)!, start, end) : null
  }
  const active = options.getActiveOccurrences()
  const decorations: Decoration[] = []

  if (showBarriers) {
    for (const segment of layout.segments) {
      const located = locate(segment.sentence, segment.start, segment.end)
      if (!located) continue
      const isActive = segment.occurrences.some((id) => active.has(id))
      decorations.push(
        Decoration.inline(
          located.from,
          located.to,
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
    // Bracket each sentence; a caret at either end of it is drawn inside the brackets. Where
    // such a sentence directly follows another one, its opening bracket must instead come
    // after the other's closing bracket: widgets at one position are ordered by their side.
    const ends = new Set([...sentenceScoped.keys()].map((sentence) => bySentence.get(sentence)!.to))
    for (const [sentence, occurrences] of sentenceScoped) {
      const range = bySentence.get(sentence)!
      const ids = occurrences.map((o) => o.id)
      const titles = occurrences.map((o) => o.type.title)
      const isActive = ids.some((id) => active.has(id))
      const marker = { ids, titles, isActive }
      decorations.push(
        sentenceMarker(range.from, 'start', ends.has(range.from) ? 2 : -1, marker),
        sentenceMarker(range.to, 'end', 1, marker),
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
      const token = layout.sentences[sentence]?.tokens[index]
      const located = token && locate(sentence, token.start, token.end)
      if (!located) continue
      decorations.push(
        Decoration.inline(
          located.from,
          located.to,
          { class: 'parlance-word' },
          { kind: 'parlance', token: ref },
        ),
      )
    }
  }

  if (showOperators) {
    const matches = options.getOperatorMatches?.()
    for (const operator of layout.operators) {
      const match = matches?.get(operator.id)?.match
      for (const range of operator.ranges) {
        const located = locate(operator.sentence, range.start, range.end)
        if (!located) continue
        // The editor holds the input text of a translation, see `OperatorInspector`.
        const attributes: Record<string, string> = {
          class: 'operator-highlight',
          'data-operator': operator.id,
          'data-side': 'input',
          'aria-describedby': `operator-input-${operator.id}`,
          tabindex: '0',
        }
        if (match) attributes['data-match'] = match
        decorations.push(
          Decoration.inline(located.from, located.to, attributes, {
            kind: 'operator',
            operator: operator.id,
            match,
          }),
        )
      }
    }
  }

  if (options.markUnanalysed ?? true) {
    decorations.push(...unanalysedDecorations(state.doc, shown.ranges))
  }
  return DecorationSet.create(state.doc, decorations)
}

/** The bracket opening (`start`) or closing (`end`) a sentence with sentence-scoped barriers. */
function sentenceMarker(
  pos: number,
  edge: 'start' | 'end',
  side: number,
  { ids, titles, isActive }: { ids: string[]; titles: string[]; isActive: boolean },
): Decoration {
  const label = titles.join(', ')
  const toDOM = () => {
    const marker = document.createElement('span')
    marker.className = `sentence-barrier-marker is-${edge}${isActive ? ' is-active' : ''}`
    marker.dataset.occurrences = ids.join(' ')
    marker.title = label
    marker.setAttribute('role', 'img')
    marker.setAttribute('aria-label', edge === 'start' ? label : `Ende: ${label}`)
    marker.contentEditable = 'false'
    return marker
  }
  return Decoration.widget(pos, toDOM, {
    side,
    ignoreSelection: true,
    key: `sentence-barrier-${edge}:${side}:${ids.join(' ')}:${isActive}`,
    kind: 'sentence-marker',
    edge,
    occurrences: ids,
    active: isActive,
  })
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
