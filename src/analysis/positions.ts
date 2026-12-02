// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Conversion between plain text and the editor document.
 *
 * The editor represents a paragraph break ("\n\n") as two adjacent paragraphs and a
 * single newline as a hard break. Both occupy as many document positions as the
 * characters they stand for, so a text offset maps to a document position by
 * skipping the opening of the first paragraph.
 */

import type { JSONContent } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

/** Build editor content whose text is exactly `text`. */
export function textToDoc(text: string): JSONContent {
  return {
    type: 'doc',
    content: text.split('\n\n').map((paragraph) => {
      const content: JSONContent[] = []
      paragraph.split('\n').forEach((line, index) => {
        if (index > 0) content.push({ type: 'hardBreak' })
        if (line) content.push({ type: 'text', text: line })
      })
      return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
    }),
  }
}

/** The document position of a text offset (both counted in UTF-16 code units). */
export function offsetToPos(offset: number): number {
  return offset + 1
}

/** The text between two document positions, with the same newlines as the editor's text. */
export function docTextBetween(doc: ProseMirrorNode, from: number, to: number): string {
  return doc.textBetween(from, to, '\n\n', '\n')
}
