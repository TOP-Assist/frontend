// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Extension } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, Selection } from '@tiptap/pm/state'
import katex from 'katex'
import { dedentBlockLatex, matchInlineMath } from './mathMarkdown'

const nonText = '\uFFFC'

interface BlockEntry {
  pos: number
  nodeSize: number
  offset: number
  text: string
  paragraph: boolean
  index: number
}

interface DelimitedMatch {
  start: number
  end: number
  latex: string
  displayMode: boolean
}

function findDelimitedMatches(text: string): DelimitedMatch[] {
  const matches: DelimitedMatch[] = []
  for (let i = 0; i < text.length;) {
    const ch = text[i]!
    // Skip escaped delimiters like \$ or \\(
    if (ch === '\\' && !text.startsWith('\\(', i) && !text.startsWith('\\[', i)) {
      i += 2
      continue
    }

    if (ch === '$') {
      const candidate = matchInlineMath(text.slice(i))
      if (candidate && !candidate.raw.includes(nonText)) {
        const latex = candidate.display ? dedentBlockLatex(candidate.latex) : candidate.latex.trim()
        if (latex) {
          matches.push({
            start: i,
            end: i + candidate.raw.length,
            latex,
            displayMode: candidate.display,
          })
          i += candidate.raw.length
          continue
        }
      }
      // If an unclosed `$$` (or longer `$` run) did not match, skip the whole run so its
      // trailing `$` is never misread as the start of single-dollar inline math (e.g. `$$x^2$`).
      while (text[i] === '$') i++
      continue
    }

    if (text.startsWith('\\(', i) || text.startsWith('\\[', i)) {
      const candidate = matchInlineMath(text.slice(i))
      if (candidate && !candidate.raw.includes(nonText)) {
        const latex = candidate.display ? dedentBlockLatex(candidate.latex) : candidate.latex.trim()
        if (latex) {
          matches.push({
            start: i,
            end: i + candidate.raw.length,
            latex,
            displayMode: candidate.display,
          })
          i += candidate.raw.length
          continue
        }
      }
    }

    i++
  }
  return matches
}

export interface DelimitedMathOptions {
  shouldSkip?: () => boolean
}

export const DelimitedMath = Extension.create<DelimitedMathOptions>({
  name: 'delimitedMath',

  addOptions() {
    return {
      shouldSkip: undefined,
    }
  },

  addProseMirrorPlugins() {
    const { shouldSkip } = this.options
    return [
      new Plugin({
        appendTransaction(transactions, _, { doc, schema, selection, tr }) {
          if (!transactions.some(({ docChanged }) => docChanged)) return null
          if (shouldSkip?.()) return null
          const plainText = doc.textContent
          if (
            !plainText.includes('$') &&
            !plainText.includes('\\(') &&
            !plainText.includes('\\[')
          ) {
            return null
          }

          const processContainer = (container: ProseMirrorNode, contentStartPos: number) => {
            let text = ''
            const blocks: BlockEntry[] = []
            const nestedContainers: { node: ProseMirrorNode; contentStartPos: number }[] = []

            container.forEach((node, offset, index) => {
              const pos = contentStartPos + offset
              if (index) text += '\n'
              const content = node.isTextblock
                ? node.textBetween(0, node.content.size, '', (leaf) =>
                    leaf.type.name === 'hardBreak' ? '\n' : nonText,
                  )
                : nonText
              blocks.push({
                pos,
                nodeSize: node.nodeSize,
                offset: text.length,
                text: content,
                paragraph: node.type.name === 'paragraph',
                index,
              })
              text += content

              if (node.type.name === 'bulletList' || node.type.name === 'orderedList') {
                node.forEach((item, itemOffset) => {
                  nestedContainers.push({
                    node: item,
                    contentStartPos: pos + 1 + itemOffset + 1,
                  })
                })
              }
            })

            let blockIndex = 0
            for (const match of findDelimitedMatches(text)) {
              const { start, end, latex, displayMode } = match
              while (blocks[blockIndex + 1] && blocks[blockIndex + 1]!.offset <= start) blockIndex++
              const first = blocks[blockIndex]!
              const firstIndex = blockIndex
              while (blocks[blockIndex + 1] && blocks[blockIndex + 1]!.offset < end) blockIndex++
              const last = blocks[blockIndex]!
              const from = start - first.offset
              const to = end - last.offset

              if (!displayMode && first !== last) continue
              if (
                displayMode &&
                first !== last &&
                !blocks.slice(firstIndex, blockIndex + 1).every(({ paragraph }) => paragraph)
              ) {
                continue
              }

              // Headings and the opening position of a listItem cannot be replaced by a blockMath node directly.
              const isListItem = container.type.name === 'listItem'
              const startsBlock =
                displayMode && first.paragraph && !first.text.slice(0, from).trim()
              const endsBlock = displayMode && last.paragraph && !last.text.slice(to).trim()
              const canPlaceBlock =
                displayMode &&
                first.paragraph &&
                last.paragraph &&
                (!isListItem || first.index > 0 || !startsBlock)
              const useBlock = canPlaceBlock

              if (!useBlock && first !== last) continue

              try {
                katex.renderToString(latex, {
                  trust: false,
                  throwOnError: true,
                  strict: 'ignore',
                  displayMode: useBlock,
                })
              } catch {
                continue
              }

              const type = useBlock ? schema.nodes.blockMath! : schema.nodes.inlineMath!
              const startPos = useBlock && startsBlock ? first.pos : first.pos + 1 + from
              const endPos = useBlock && endsBlock ? last.pos + last.nodeSize : last.pos + 1 + to
              tr.replaceWith(
                tr.mapping.map(startPos),
                tr.mapping.map(endPos),
                type.create({ latex }),
              )

              if (useBlock && selection.empty && selection.from === last.pos + 1 + to) {
                // Continue typing after the math block instead of replacing the selected node.
                const after = tr.mapping.map(endPos)
                if (after === tr.doc.content.size) {
                  tr.insert(after, schema.nodes.paragraph!.create())
                }
                const caret = Selection.findFrom(tr.doc.resolve(after), 1, true)
                if (caret) tr.setSelection(caret)
              }
            }

            for (const nested of nestedContainers) {
              processContainer(nested.node, nested.contentStartPos)
            }
          }

          processContainer(doc, 0)
          return tr.docChanged ? tr : null
        },
      }),
    ]
  },
})
