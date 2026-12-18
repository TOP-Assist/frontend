// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComparedText, OperatorMatch } from '@/analysis/validation'
import katex from 'katex'
import { Marked, Renderer, type TokenizerAndRendererExtension } from 'marked'

const delimiters = [
  { left: '$$', right: '$$', display: true },
  { left: '$', right: '$', display: false },
  { left: '\\[', right: '\\]', display: true },
  { left: '\\(', right: '\\)', display: false },
]

function readMath(source: string) {
  const delimiter = delimiters.find(({ left }) => source.startsWith(left))
  if (!delimiter) return

  const { left, right, display } = delimiter
  let braceDepth = 0
  for (let index = left.length; index < source.length; index++) {
    if (braceDepth <= 0 && source.startsWith(right, index)) {
      return {
        raw: source.slice(0, index + right.length),
        latex: source.slice(left.length, index),
        display,
      }
    }
    const character = source[index]
    if (character === '\\') index++
    if (character === '{') braceDepth++
    if (character === '}') braceDepth--
  }
}

function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function isWebUrl(href: string) {
  try {
    const { protocol } = new URL(href, 'https://example.invalid')
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

function mathExtension(level: 'block' | 'inline'): TokenizerAndRendererExtension {
  const name = level === 'block' ? 'displayMath' : 'inlineMath'
  return {
    name,
    level,
    start: level === 'inline' ? (source) => source.search(/\$|\\[\[(]/) : undefined,
    tokenizer(source) {
      const math = readMath(source)
      if (!math) return
      if (
        level === 'block' &&
        (!math.display || !/^[ \t]*(?:\n|$)/.test(source.slice(math.raw.length)))
      ) {
        return
      }

      return { type: name, ...math }
    },
    renderer({ raw, latex, display }) {
      try {
        return katex.renderToString(latex, { displayMode: display, trust: false, strict: 'ignore' })
      } catch {
        return escapeHtml(raw)
      }
    },
  }
}

const markdown = new Marked({
  breaks: true,
  extensions: [mathExtension('block'), mathExtension('inline')],
  renderer: {
    // The editor serializes underline as bare <u> tags. Escape other raw HTML.
    html: ({ raw }) => (/^<\/?u>$/i.test(raw) ? raw : escapeHtml(raw)),
    link(token) {
      if (!isWebUrl(token.href) && !/^mailto:/i.test(token.href)) {
        return this.parser.parseInline(token.tokens)
      }
      // Escape entities so the browser sees the same URL that passed validation.
      return Renderer.prototype.link.call(this, { ...token, href: escapeHtml(token.href) })
    },
    image(token) {
      if (!isWebUrl(token.href)) return escapeHtml(token.text)
      return Renderer.prototype.image.call(this, { ...token, href: escapeHtml(token.href) })
    },
  },
})

export function renderTranslationMarkdown(text: string) {
  return markdown.parse(text, { async: false })
}

/** A range of the projected text [start, end) to mark as an operator. */
export interface OperatorMark {
  id: string
  start: number
  end: number
  match: OperatorMatch
}

/**
 * The ranges of the projected text to mark as operators: the operators with a match, if
 * the analysis is of exactly this text.
 */
export function operatorMarks(text: string, operators?: ComparedText): OperatorMark[] {
  if (!operators || operators.layout.text !== text) return []
  return operators.layout.operators.flatMap((operator) => {
    const match = operators.matches.get(operator.id)?.match
    if (!match) return []
    return operator.ranges.map((range) => ({ id: operator.id, ...range, match }))
  })
}

// Project the rendered Markdown to the text that is validated, counting JavaScript string
// units like the analysis layout. KaTeX emits multiple representations of each formula,
// so skip its subtree.
export function translationDocument(markdown: string, operators?: ComparedText) {
  const template = document.createElement('template')
  template.innerHTML = renderTranslationMarkdown(markdown)
  let text = ''
  const runs: { node: Text; start: number; end: number }[] = []

  function visit(node: Node) {
    if (node instanceof Text) {
      const start = text.length
      text += node.data
      runs.push({ node, start, end: text.length })
    } else if (node instanceof Element && node.matches('.katex, .katex-display')) {
      text += ' '
    } else if (node instanceof HTMLBRElement) {
      text += '\n'
    } else {
      node.childNodes.forEach(visit)
    }
  }
  visit(template.content)

  const marks = operatorMarks(text, operators)
  for (const run of runs) {
    const fragment = document.createDocumentFragment()
    let cursor = run.start
    for (const { id, start, end, match } of marks) {
      if (start >= run.end || end <= cursor) continue
      const from = Math.max(start, cursor)
      const to = Math.min(end, run.end)
      fragment.append(text.slice(cursor, from))
      const mark = document.createElement('span')
      mark.className = 'operator-highlight'
      mark.dataset.match = match
      mark.dataset.operator = id
      mark.dataset.side = 'output'
      mark.setAttribute('aria-describedby', `operator-output-${id}`)
      mark.tabIndex = 0
      mark.textContent = text.slice(from, to)
      fragment.append(mark)
      cursor = to
    }
    if (cursor > run.start) {
      fragment.append(text.slice(cursor, run.end))
      run.node.replaceWith(fragment)
    }
  }
  return { text, html: template.innerHTML }
}
