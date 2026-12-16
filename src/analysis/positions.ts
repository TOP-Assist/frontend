// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
//
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Conversion between the analysed text and the editor document.
 *
 * The analysed text is the editor's text projection (see `editorText`). Besides the
 * text itself it contains characters without a document position of their own: block
 * boundaries, hard breaks and formulas. Offsets here count JavaScript string units,
 * like the analysis layout, whereas `editorText` counts code points.
 */

import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { editorText } from '@/components/editorText'

export interface DocText {
  /** The analysable text of the document. */
  text: string
  /** The document position of each string unit of `text`; `undefined` if it has none. */
  positions: readonly (number | undefined)[]
}

const docTexts = new WeakMap<ProseMirrorNode, DocText>()

/** The analysable text of a document and where each of its string units is. */
export function docText(doc: ProseMirrorNode): DocText {
  let result = docTexts.get(doc)
  if (!result) {
    const projection = editorText(doc)
    const positions: (number | undefined)[] = []
    projection.characters.forEach((character, index) => {
      const pos = projection.positions[index]
      for (let unit = 0; unit < character.length; unit++) {
        positions.push(pos === undefined ? undefined : pos + unit)
      }
    })
    result = { text: projection.text, positions }
    docTexts.set(doc, result)
  }
  return result
}
