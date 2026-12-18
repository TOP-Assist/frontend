// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest'
import { getSchema, type JSONContent } from '@tiptap/core'
import { InlineMath } from '@tiptap/extension-mathematics'
import { Node } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import type { DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import {
  analysisOffsetAt,
  createAnalysisKey,
  createAnalysisPlugin,
  relocateAnalysisTransaction,
  showAnalysisTransaction,
  type AnalysisHighlightOptions,
} from './editorExtension'
import { layoutAnalysis, type AnalysisLayout } from './layout'
import {
  docTextBetween,
  ERLAEUTERN,
  LONG,
  NENNEN,
  NUMERAL,
  offsetToPos,
  operator,
  PASSIVE,
  result,
  sentence,
  textToDoc,
} from './testing'

const schema = getSchema([StarterKit, InlineMath])

const layout = layoutAnalysis(
  result(
    sentence('Ich werde zum Essen nach unten gerufen. ', [{ type: PASSIVE.id, tokens: [1, 6] }]),
    sentence('Drei sind genug.', [{ type: NUMERAL.id, tokens: [0] }], [2]),
  ),
)

function setup(
  content: string | JSONContent,
  analysis: AnalysisLayout | null,
  overrides: Partial<AnalysisHighlightOptions> = {},
) {
  const plugin = createAnalysisPlugin({
    getLayout: () => analysis,
    getActiveOccurrences: () => new Set(),
    getParlanceTokens: () => new Set(analysis?.parlance),
    showBarriers: () => true,
    showParlance: () => true,
    showOperators: () => true,
    onAnalysedSentencesChange: () => {},
    onCaretOccurrencesChange: () => {},
    ...overrides,
  })
  const doc = Node.fromJSON(schema, typeof content === 'string' ? textToDoc(content) : content)
  let state = EditorState.create({ doc, plugins: [plugin] })
  state = state.apply(showAnalysisTransaction(state, analysis))

  const decorations = (kind: string, current = state) => {
    const set = plugin.props.decorations!.call(plugin, current) as DecorationSet | null
    return (set?.find() ?? []).filter((decoration) => decoration.spec.kind === kind)
  }
  const shown = (kind: string, current = state) =>
    decorations(kind, current).map((decoration) =>
      docTextBetween(current.doc, decoration.from, decoration.to),
    )
  const bracketed = (current = state) => {
    const markers = decorations('sentence-marker', current)
    const ends = markers.filter((marker) => marker.spec.edge === 'end')
    return markers
      .filter((marker) => marker.spec.edge === 'start')
      .map((start, index) => docTextBetween(current.doc, start.from, ends[index]!.from))
  }
  const edit = (from: number, text: string, to = from) =>
    state.apply(state.tr.insertText(text, from, to))

  return { state, shown, decorations, bracketed, edit }
}

const operators = layoutAnalysis(
  result(
    sentence('Nennen Sie Beispiele. ', [], null, [operator(NENNEN, 0)]),
    sentence('Erläutern Sie das.', [], null, [operator(ERLAEUTERN, 0)]),
  ),
)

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

  it('brackets sentences with sentence-scoped barriers instead of underlining them', () => {
    const long = layoutAnalysis(
      result(sentence('Ein sehr langer Satz.', [{ type: LONG.id, tokens: [0, 1, 2, 3] }])),
    )
    const { shown, bracketed } = setup(long.text, long)

    expect(shown('barrier')).toEqual([])
    expect(bracketed()).toEqual(['Ein sehr langer Satz.'])
  })

  it('closes a bracketed sentence before opening one directly after it', () => {
    const adjacent = layoutAnalysis(
      result(
        sentence('Ja.', [{ type: LONG.id, tokens: [0, 1] }]),
        sentence('Nein.', [{ type: LONG.id, tokens: [0, 1] }]),
      ),
    )
    const { decorations } = setup(adjacent.text, adjacent)

    // Like ProseMirror draws them: by position, and at one position by side.
    const markers = decorations('sentence-marker').sort(
      (a, b) => a.from - b.from || a.spec.side - b.spec.side,
    )
    expect(markers[1]!.from).toBe(markers[2]!.from)
    expect(markers.map((marker) => marker.spec.edge)).toEqual(['start', 'end', 'start', 'end'])
  })

  it('locates positions in the analysed text after earlier edits', () => {
    const { state, edit } = setup(layout.text, layout)
    const before = offsetToPos(layout.text.indexOf('genug'))

    const edited = edit(offsetToPos(layout.text.indexOf('unten')), 'ganz ')

    expect(analysisOffsetAt(state, before)).toBe(layout.text.indexOf('genug'))
    expect(analysisOffsetAt(edited, before + 'ganz '.length)).toBe(layout.text.indexOf('genug'))
  })
})

const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })
const text = (value: string): JSONContent => ({ type: 'text', text: value })

describe('operator highlighting', () => {
  it('highlights operators by their ids', () => {
    const { shown, decorations } = setup(operators.text, operators)

    expect(shown('operator')).toEqual(['Nennen', 'Erläutern'])
    expect(decorations('operator').map((d) => d.spec.operator)).toEqual(['0:0', '1:0'])
  })

  it('shows how operators compare to another text', () => {
    const { decorations } = setup(operators.text, operators, {
      getOperatorMatches: () => new Map([['1:0', { match: 'moved', counterparts: ['0:0'] }]]),
    })

    expect(decorations('operator').map((d) => d.spec.match)).toEqual([undefined, 'moved'])
  })

  it('hides operators unless they are shown', () => {
    const { shown } = setup(operators.text, operators, { showOperators: () => false })

    expect(shown('operator')).toEqual([])
  })

  it('hides the operators of an edited sentence', () => {
    const { shown, edit } = setup(operators.text, operators)

    const edited = edit(offsetToPos(operators.text.indexOf('das')), 'all ')

    expect(shown('operator', edited)).toEqual(['Nennen'])
  })
})

describe('several analyses in one editor', () => {
  const comparisonKey = createAnalysisKey('comparison')

  function setupBoth() {
    const options = {
      getActiveOccurrences: () => new Set<string>(),
      getParlanceTokens: () => new Set<string>(),
      showParlance: () => false,
      onAnalysedSentencesChange: () => {},
      onCaretOccurrencesChange: () => {},
    }
    // The barrier analysis is of an earlier version of the text.
    const barriers = layoutAnalysis(
      result(
        sentence('Nennen Sie Beispiele. ', [{ type: NUMERAL.id, tokens: [2] }]),
        sentence('Erläutern Sie es.'),
      ),
    )
    const analysis = createAnalysisPlugin({
      ...options,
      getLayout: () => barriers,
      showBarriers: () => true,
      showOperators: () => false,
    })
    const comparison = createAnalysisPlugin({
      ...options,
      key: comparisonKey,
      getLayout: () => operators,
      showBarriers: () => false,
      showOperators: () => true,
      markUnanalysed: false,
    })
    const doc = Node.fromJSON(schema, textToDoc(operators.text))
    let state = EditorState.create({ doc, plugins: [analysis, comparison] })
    state = state.apply(showAnalysisTransaction(state, barriers))
    state = state.apply(showAnalysisTransaction(state, operators, comparisonKey))

    const shown = (plugin: typeof analysis) => {
      const set = plugin.props.decorations!.call(plugin, state) as DecorationSet | null
      return (set?.find() ?? []).map(
        (d) => `${d.spec.kind}: ${docTextBetween(state.doc, d.from, d.to)}`,
      )
    }
    return { analysisShown: shown(analysis), comparisonShown: shown(comparison) }
  }

  it('tracks each analysis on its own', () => {
    const { analysisShown, comparisonShown } = setupBoth()

    expect(analysisShown).toEqual(['barrier: Beispiele', 'unanalysed: Erläutern Sie das.'])
    expect(comparisonShown).toEqual(['operator: Nennen', 'operator: Erläutern'])
  })
})

describe('analysis highlighting in structured documents', () => {
  // A heading the analysis merged into the following sentence, a list and a formula.
  const structured: JSONContent = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [text('Aufgabe 1')] },
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [paragraph(text('Ich werde gerufen.'))] },
          { type: 'listItem', content: [paragraph(text('Drei sind genug.'))] },
        ],
      },
      paragraph(
        text('Berechne '),
        { type: 'inlineMath', attrs: { latex: 'x^2' } },
        text(' werde jetzt.'),
      ),
    ],
  }
  const analysed = layoutAnalysis(
    result(
      sentence('Aufgabe 1\n\nIch werde gerufen.\n', [
        { type: PASSIVE.id, tokens: [4, 5] },
        { type: LONG.id, tokens: [0, 1, 3, 4, 5, 6] },
      ]),
      sentence('Drei sind genug.\n\n', [{ type: NUMERAL.id, tokens: [0] }], [2]),
      sentence('Berechne   werde jetzt.', [{ type: PASSIVE.id, tokens: [2] }]),
    ),
  )

  it('analyses the text the editor projects', () => {
    expect(analysed.text).toBe(
      'Aufgabe 1\n\nIch werde gerufen.\nDrei sind genug.\n\nBerechne   werde jetzt.',
    )
  })

  it('places results across block boundaries and after formulas', () => {
    const { shown, bracketed } = setup(structured, analysed)

    expect(shown('barrier')).toEqual(['werde gerufen', 'Drei', 'werde'])
    expect(shown('parlance')).toEqual(['genug'])
    expect(bracketed()).toEqual(['Aufgabe 1\n\nIch werde gerufen.'])
    expect(shown('unanalysed')).toEqual([])
  })

  it('keeps later results in place when an earlier list item is edited', () => {
    const { state, shown, edit } = setup(structured, analysed)
    let gerufen = -1
    state.doc.descendants((node, pos) => {
      if (node.text?.includes('gerufen')) gerufen = pos + node.text.indexOf('gerufen')
    })

    const edited = edit(gerufen, 'laut ')

    expect(shown('barrier', edited)).toEqual(['Drei', 'werde'])
    expect(shown('parlance', edited)).toEqual(['genug'])
    expect(shown('unanalysed', edited)).toEqual(['Aufgabe 1', 'Ich werde laut gerufen.'])
  })

  it('locates positions after a formula in the analysed text', () => {
    const { state } = setup(structured, analysed)
    let jetzt = -1
    state.doc.descendants((node, pos) => {
      if (node.text?.includes('jetzt')) jetzt = pos + node.text.indexOf('jetzt')
    })

    expect(analysisOffsetAt(state, jetzt)).toBe(analysed.text.indexOf('jetzt'))
  })

  it('counts string units like the layout does', () => {
    const emoji = layoutAnalysis(
      result(sentence('Mit 😀 werde gerufen.', [{ type: PASSIVE.id, tokens: [2, 3] }])),
    )
    const { shown } = setup(emoji.text, emoji)

    expect(shown('barrier')).toEqual(['werde gerufen'])
  })
})

describe('relocating an analysis after the document was replaced', () => {
  function replace(content: string) {
    const { state, shown } = setup(layout.text, layout)
    const replacement = Node.fromJSON(schema, textToDoc(content))
    const replaced = state.apply(state.tr.replaceWith(0, state.doc.content.size, replacement))
    return {
      replaced,
      relocated: replaced.apply(relocateAnalysisTransaction(replaced, state, layout)),
      shown,
    }
  }

  it('keeps sentences in the unchanged end of the text', () => {
    const { replaced, relocated, shown } = replace(layout.text.replace('unten', 'ganz unten'))

    expect(shown('barrier', replaced)).toEqual([])
    expect(shown('barrier', relocated)).toEqual(['Drei'])
    expect(shown('parlance', relocated)).toEqual(['genug'])
    expect(shown('unanalysed', relocated)).toEqual(['Ich werde zum Essen nach ganz unten gerufen.'])
  })

  it('keeps sentences in the unchanged beginning of the text', () => {
    const { relocated, shown } = replace(layout.text.replace('genug', 'mehr als genug'))

    expect(shown('barrier', relocated)).toEqual(['werde', 'gerufen'])
    expect(shown('unanalysed', relocated)).toEqual(['Drei sind mehr als genug.'])
  })

  it('counts a change directly after a sentence as editing it', () => {
    const { relocated, shown } = replace(layout.text + ' Neu.')

    expect(shown('barrier', relocated)).toEqual(['werde', 'gerufen'])
    expect(shown('unanalysed', relocated)).toEqual(['Drei sind genug. Neu.'])
  })
})
