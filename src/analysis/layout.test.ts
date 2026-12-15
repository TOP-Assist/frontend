// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest'
import { layoutAnalysis } from './layout'
import { ERLAEUTERN, LONG, NENNEN, NUMERAL, operator, PASSIVE, result, sentence } from './testing'

const slice = (text: string, range: { start: number; end: number }) =>
  text.slice(range.start, range.end)

describe('layoutAnalysis', () => {
  it('reconstructs the analysed text from the tokens', () => {
    const layout = layoutAnalysis(result(sentence('  Ich 😀 lese. '), sentence('\n\nDu auch.')))

    expect(layout.text).toBe('  Ich 😀 lese. \n\nDu auch.')
  })

  it('locates tokens in JavaScript string units', () => {
    const layout = layoutAnalysis(result(sentence('Ein 😀 Emoji.')))

    const token = layout.sentences[0]!.tokens[2]!
    expect(token.text).toBe('Emoji')
    expect(slice(layout.text, token)).toBe('Emoji')
  })

  it('gives each sentence a content range without surrounding whitespace', () => {
    const layout = layoutAnalysis(result(sentence('Eins. '), sentence(' Zwei!'), sentence('\n')))

    const [first, second, blank] = layout.sentences
    expect(slice(layout.text, first!.content!)).toBe('Eins.')
    expect(slice(layout.text, second!.content!)).toBe('Zwei!')
    expect(blank!.content).toBeNull()
  })

  it('assigns occurrences stable ids in text order', () => {
    const layout = layoutAnalysis(
      result(
        sentence('Ich werde gerufen. ', [{ type: PASSIVE.id, tokens: [1, 2] }]),
        sentence('Drei werden gerufen.', [
          { type: PASSIVE.id, tokens: [1, 2] },
          { type: NUMERAL.id, tokens: [0] },
        ]),
      ),
    )

    expect(layout.occurrences.map((o) => [o.id, o.type.id])).toEqual([
      ['0:0', PASSIVE.id],
      ['1:1', NUMERAL.id],
      ['1:0', PASSIVE.id],
    ])
  })

  it('splits non-adjacent tokens into separate fragments', () => {
    const layout = layoutAnalysis(
      result(
        sentence('Ich werde zum Essen nach unten gerufen.', [{ type: PASSIVE.id, tokens: [1, 6] }]),
      ),
    )

    expect(layout.occurrences[0]!.fragments).toEqual(['werde', 'gerufen'])
  })

  it('joins adjacent tokens into one fragment and one underline run', () => {
    const layout = layoutAnalysis(
      result(
        sentence('Er ist in der Lage, das zu tun.', [{ type: PASSIVE.id, tokens: [2, 3, 4] }]),
      ),
    )

    const [occurrence] = layout.occurrences
    expect(occurrence!.fragments).toEqual(['in der Lage'])
    expect(layout.segments.map((s) => slice(layout.text, s))).toEqual(['in der Lage'])
  })

  it('does not underline tokens without letters', () => {
    const layout = layoutAnalysis(
      result(sentence('Das ist, so gesagt, gut.', [{ type: PASSIVE.id, tokens: [1, 2, 3] }])),
    )

    expect(layout.segments.map((s) => slice(layout.text, s))).toEqual(['ist', 'so'])
    expect(layout.occurrences[0]!.fragments).toEqual(['ist, so'])
  })

  it('merges overlapping occurrences into disjoint segments', () => {
    const layout = layoutAnalysis(
      result(
        sentence('Er ist in der Lage.', [
          { type: PASSIVE.id, tokens: [2, 3, 4] },
          { type: NUMERAL.id, tokens: [4] },
        ]),
      ),
    )

    expect(layout.segments.map((s) => [slice(layout.text, s), s.occurrences])).toEqual([
      ['in der ', ['0:0']],
      ['Lage', ['0:0', '0:1']],
    ])
  })

  it('does not underline sentence-scoped barriers', () => {
    const layout = layoutAnalysis(
      result(sentence('Ein sehr langer Satz.', [{ type: LONG.id, tokens: [0, 1, 2, 3] }])),
    )

    expect(layout.occurrences).toHaveLength(1)
    expect(layout.segments).toEqual([])
  })

  it('collects parlance tokens as references', () => {
    const layout = layoutAnalysis(result(sentence('Das Drehmoment.', [], [1])))

    expect(layout.parlance).toEqual(['0:1'])
  })

  it('finds the word token at a text offset', () => {
    const layout = layoutAnalysis(result(sentence('Eins. '), sentence('Zwei Drei.')))

    expect(layout.tokenAt(6)).toEqual({ ref: '1:0', text: 'Zwei' })
    expect(layout.tokenAt(9)).toEqual({ ref: '1:0', text: 'Zwei' })
    expect(layout.tokenAt(10)).toBeNull()
    expect(layout.tokenAt(4)).toBeNull() // punctuation is not a word
  })

  describe('operators', () => {
    const layout = layoutAnalysis(
      result(
        sentence('Nennen Sie Beispiele. ', [], null, [operator(NENNEN, 0)]),
        sentence('Bitte 😀 erläutere und tu das.', [], null, [
          operator(ERLAEUTERN, 2),
          { operator: 'unbekannt', lemma: 'tun', tokens: [4] },
        ]),
      ),
    )

    it('locates operators by their tokens and ids', () => {
      expect(
        layout.operators.map((o) => ({
          id: o.id,
          sentence: o.sentence,
          text: o.text,
          located: o.ranges.map((range) => slice(layout.text, range)),
        })),
      ).toEqual([
        { id: '0:0', sentence: 0, text: 'Nennen', located: ['Nennen'] },
        { id: '1:0', sentence: 1, text: 'erläutere', located: ['erläutere'] },
      ])
    })

    it('resolves the definition and keeps the lemma', () => {
      const [, erlaeutern] = layout.operators

      expect(erlaeutern!.definition).toEqual(ERLAEUTERN)
      expect(erlaeutern!.lemma).toBe('erläutern')
    })

    it('skips operators without a definition', () => {
      expect(layout.operators.map((o) => o.definition.id)).not.toContain('unbekannt')
    })

    it('has no operators if they were not requested', () => {
      expect(layoutAnalysis(result(sentence('Nennen Sie.'))).operators).toEqual([])
    })
  })
})
