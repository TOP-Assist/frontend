// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import { Node } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { docTextBetween, offsetToPos, textToDoc } from './positions'

const schema = getSchema([StarterKit])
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

describe('textToDoc', () => {
  it.each(samples)('round-trips %j', (text) => {
    const doc = build(text)

    expect(docTextBetween(doc, 0, doc.content.size)).toBe(text)
  })
})

/** Offsets between the two newlines of a paragraph break have no position of their own. */
function insideParagraphBreaks(text: string): Set<number> {
  const inside = new Set<number>()
  let offset = 0
  for (const paragraph of text.split('\n\n').slice(0, -1)) {
    offset += paragraph.length
    inside.add(offset + 1)
    offset += 2
  }
  return inside
}

describe('offsetToPos', () => {
  it.each(samples.filter(Boolean))('maps every text offset into %j', (text) => {
    const doc = build(text)
    const excluded = insideParagraphBreaks(text)

    for (let start = 0; start < text.length; start++) {
      if (excluded.has(start)) continue
      for (let end = start + 1; end <= text.length; end++) {
        if (excluded.has(end)) continue
        expect(docTextBetween(doc, offsetToPos(start), offsetToPos(end))).toBe(
          text.slice(start, end),
        )
      }
    }
  })
})
