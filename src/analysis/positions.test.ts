// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import { InlineMath } from '@tiptap/extension-mathematics'
import { Node } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { docText } from './positions'
import { docTextBetween, offsetToPos, textToDoc } from './testing'

const schema = getSchema([StarterKit, InlineMath])
const build = (text: string) => Node.fromJSON(schema, textToDoc(text))

const samples = [
  'Ein Satz.',
  '  Führende Leerzeichen',
  'Absatz eins.\n\nAbsatz zwei.',
  'Zeile eins\nZeile zwei',
  '\n\nBeginnt mit Absatz',
  'Drei\n\n\nUmbrüche',
  'Emoji 😀 und 👍🏽 hier.',
  '',
]

/** Every string unit with a position is that unit of the document. */
function expectConsistent(doc: Node) {
  const { text, positions } = docText(doc)
  expect(positions).toHaveLength(text.length)
  positions.forEach((pos, offset) => {
    if (pos !== undefined) expect(doc.textBetween(pos, pos + 1)).toBe(text[offset])
  })
}

describe('docText', () => {
  it.each(samples)('reproduces the text of plain paragraphs %j', (text) => {
    const doc = build(text)

    expect(docText(doc).text).toBe(text)
    expectConsistent(doc)
  })

  it.each(samples)('places the text of plain paragraphs like textToDoc does: %j', (text) => {
    const { positions } = docText(build(text))

    positions.forEach((pos, offset) => {
      if (pos !== undefined) expect(pos).toBe(offsetToPos(offset))
    })
  })

  it('locates text in headings, lists and around formulas', () => {
    const doc = Node.fromJSON(schema, {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Titel' }] },
        {
          type: 'bulletList',
          content: ['Eins', 'Zwei'].map((text) => ({
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
          })),
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Mit ' },
            { type: 'inlineMath', attrs: { latex: 'x^2' } },
            { type: 'text', text: ' 😀 Formel.' },
          ],
        },
      ],
    })
    const { text, positions } = docText(doc)

    expect(text).toBe('Titel\n\nEins\nZwei\n\nMit   😀 Formel.')
    expectConsistent(doc)
    const at = (word: string) => positions[text.indexOf(word)]!
    expect(docTextBetween(doc, at('Zwei'), at('Zwei') + 4)).toBe('Zwei')
    expect(docTextBetween(doc, at('Formel'), at('Formel') + 6)).toBe('Formel')
    // Neither block boundaries nor formulas have a position of their own.
    expect(positions[text.indexOf('\nZwei')]).toBeUndefined()
    expect(positions[text.indexOf('  😀')]).toBeUndefined()
  })
})
