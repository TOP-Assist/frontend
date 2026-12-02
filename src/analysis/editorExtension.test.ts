// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import { Node } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import type { DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import {
  analysisOffsetAt,
  createAnalysisPlugin,
  showAnalysisTransaction,
  type AnalysisHighlightOptions,
} from './editorExtension'
import { layoutAnalysis, type AnalysisLayout } from './layout'
import { docTextBetween, offsetToPos, textToDoc } from './positions'
import { LONG, NUMERAL, PASSIVE, result, sentence } from './testing'

const schema = getSchema([StarterKit])

const layout = layoutAnalysis(
  result(
    sentence('Ich werde zum Essen nach unten gerufen. ', [{ type: PASSIVE.id, tokens: [1, 6] }]),
    sentence('Drei sind genug.', [{ type: NUMERAL.id, tokens: [0] }], [2]),
  ),
)

function setup(
  text: string,
  analysis: AnalysisLayout | null,
  overrides: Partial<AnalysisHighlightOptions> = {},
) {
  const plugin = createAnalysisPlugin({
    getLayout: () => analysis,
    getActiveOccurrences: () => new Set(),
    getParlanceTokens: () => new Set(analysis?.parlance),
    showBarriers: () => true,
    showParlance: () => true,
    onAnalysedSentencesChange: () => {},
    onCaretOccurrencesChange: () => {},
    ...overrides,
  })
  let state = EditorState.create({ doc: Node.fromJSON(schema, textToDoc(text)), plugins: [plugin] })
  state = state.apply(showAnalysisTransaction(state, analysis))

  const shown = (kind: string, current = state) => {
    const set = plugin.props.decorations!.call(plugin, current) as DecorationSet | null
    return (set?.find() ?? [])
      .filter((decoration) => decoration.spec.kind === kind)
      .map((decoration) => docTextBetween(current.doc, decoration.from, decoration.to))
  }
  const edit = (from: number, text: string, to = from) =>
    state.apply(state.tr.insertText(text, from, to))

  return { state, shown, edit }
}

describe('analysis highlighting', () => {
  it('underlines barriers and highlights parlance words', () => {
    const { shown } = setup(layout.text, layout)

    expect(shown('barrier')).toEqual(['werde', 'gerufen', 'Drei'])
    expect(shown('parlance')).toEqual(['genug'])
    expect(shown('unanalysed')).toEqual([])
  })

  it('hides the results of an edited sentence and marks it as not analysed', () => {
    const { shown, edit } = setup(layout.text, layout)

    const edited = edit(offsetToPos(layout.text.indexOf('genug')), 'mehr als ')

    expect(shown('barrier', edited)).toEqual(['werde', 'gerufen'])
    expect(shown('parlance', edited)).toEqual([])
    expect(shown('unanalysed', edited)).toEqual(['Drei sind mehr als genug.'])
  })

  it('keeps the results of other sentences in place when an earlier one is edited', () => {
    const { shown, edit } = setup(layout.text, layout)

    const edited = edit(offsetToPos(layout.text.indexOf('unten')), 'ganz ')

    expect(shown('barrier', edited)).toEqual(['Drei'])
    expect(shown('parlance', edited)).toEqual(['genug'])
    expect(shown('unanalysed', edited)).toEqual(['Ich werde zum Essen nach ganz unten gerufen.'])
  })

  it('counts typing directly after a sentence as editing it', () => {
    const { state, shown, edit } = setup(layout.text, layout)

    const edited = edit(state.doc.content.size - 1, ' Neuer Satz.')

    expect(shown('barrier', edited)).toEqual(['werde', 'gerufen'])
    expect(shown('unanalysed', edited)).toEqual(['Drei sind genug. Neuer Satz.'])
  })

  it('marks text added between sentences as not analysed', () => {
    const spaced = layoutAnalysis(
      result(
        sentence('Drei sind genug. ', [{ type: NUMERAL.id, tokens: [0] }]),
        sentence('   Ich werde gerufen.', [{ type: PASSIVE.id, tokens: [2, 3] }]),
      ),
    )
    const { shown, edit } = setup(spaced.text, spaced)

    const edited = edit(offsetToPos(spaced.text.indexOf('  Ich')), 'Neu.')

    expect(shown('barrier', edited)).toEqual(['Drei', 'werde gerufen'])
    expect(shown('unanalysed', edited)).toEqual(['Neu.'])
  })

  it('treats sentences that differ from the editor content as not analysed', () => {
    // Sentences are matched by position: this only works while earlier sentences keep
    // their length, which holds because results for an outdated text are discarded.
    const { shown } = setup('Ich werde zum Essen nach innen gerufen. Drei sind genug.', layout)

    expect(shown('barrier')).toEqual(['Drei'])
    expect(shown('unanalysed')).toEqual(['Ich werde zum Essen nach innen gerufen.'])
  })

  it('shows nothing without an analysis', () => {
    const { shown } = setup(layout.text, null)

    expect(shown('barrier')).toEqual([])
    expect(shown('unanalysed')).toEqual([])
  })

  it('emphasizes active occurrences', () => {
    const { state } = setup(layout.text, layout, {
      getActiveOccurrences: () => new Set(['0:0']),
    })
    const plugin = state.plugins[0]!
    const set = plugin.props.decorations!.call(plugin, state) as DecorationSet

    expect(
      set
        .find()
        .filter((d) => d.spec.active)
        .map((d) => docTextBetween(state.doc, d.from, d.to)),
    ).toEqual(['werde', 'gerufen'])
  })

  it('marks sentence-scoped barriers once per sentence instead of underlining them', () => {
    const long = layoutAnalysis(
      result(sentence('Ein sehr langer Satz.', [{ type: LONG.id, tokens: [0, 1, 2, 3] }])),
    )
    const { shown } = setup(long.text, long)

    expect(shown('barrier')).toEqual([])
    expect(shown('sentence-marker')).toEqual([''])
  })

  it('locates positions in the analysed text after earlier edits', () => {
    const { state, edit } = setup(layout.text, layout)
    const before = offsetToPos(layout.text.indexOf('genug'))

    const edited = edit(offsetToPos(layout.text.indexOf('unten')), 'ganz ')

    expect(analysisOffsetAt(state, layout, before)).toBe(layout.text.indexOf('genug'))
    expect(analysisOffsetAt(edited, layout, before + 'ganz '.length)).toBe(
      layout.text.indexOf('genug'),
    )
  })
})
