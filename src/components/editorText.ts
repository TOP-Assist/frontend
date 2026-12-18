// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

const projections = new WeakMap<ProseMirrorNode, ReturnType<typeof projectText>>()

function projectText(doc: ProseMirrorNode) {
  const characters: string[] = []
  const positions: (number | undefined)[] = []

  const append = (text: string, pos?: number) => {
    // Python counts Unicode code points. ProseMirror positions count UTF-16 units.
    for (const character of text) {
      positions.push(pos)
      if (pos !== undefined) pos += character.length
      characters.push(character)
    }
  }

  doc.descendants((node, pos, parent, index) => {
    if (parent === doc && index > 0) append('\n\n')
    else if (
      index > 0 &&
      parent &&
      (parent.type.name === 'bulletList' ||
        parent.type.name === 'orderedList' ||
        parent.type.name === 'listItem')
    ) {
      append('\n')
    }
    if (node.text) append(node.text, pos)
    if (node.type.name === 'hardBreak') append('\n')
    if (node.type.name === 'inlineMath') append(' ')
  })

  return { text: characters.join(''), characters, positions }
}

export function editorText(doc: ProseMirrorNode) {
  let projection = projections.get(doc)
  if (!projection) {
    projection = projectText(doc)
    projections.set(doc, projection)
  }
  return projection
}
