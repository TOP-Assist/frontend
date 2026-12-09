// SPDX-FileCopyrightText: 2026 Bergische Universität Wuppertal
// SPDX-FileCopyrightText: 2026 deepsight GmbH
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { JSONContent } from '@tiptap/core'
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics'
import { Markdown } from '@tiptap/markdown'
import { Marked, type marked } from 'marked'

export interface MathMatch {
  raw: string
  latex: string
  display: boolean
}

/**
 * Strip leading/trailing blank lines and remove common horizontal indentation
 * from multi-line display math (e.g. when nested inside lists).
 */
export function dedentBlockLatex(source: string): string {
  const normalized = source.replace(/\r\n/g, '\n')
  const trimmedBlankLines = normalized.replace(/^(?:[ \t]*\n)+/, '').replace(/(?:\n[ \t]*)+$/, '')
  if (!trimmedBlankLines.includes('\n')) return trimmedBlankLines.trim()

  const lines = trimmedBlankLines.split('\n')
  let minIndent = Number.POSITIVE_INFINITY
  for (const line of lines) {
    if (!line.trim()) continue
    const indent = line.length - line.trimStart().length
    if (indent < minIndent) minIndent = indent
  }
  if (!Number.isFinite(minIndent) || minIndent === 0) return trimmedBlankLines.trimEnd()
  return lines
    .map((line) => (line.trim() ? line.slice(minIndent) : ''))
    .join('\n')
    .trimEnd()
}

/**
 * Match a standalone display math block at the start of `source`:
 *   [spaces]$$...$$[spaces](newline|EOF)
 *   [spaces]\[...\][spaces](newline|EOF)
 */
export function matchBlockMath(source: string): MathMatch | undefined {
  const leading = /^[ \t]*/.exec(source)
  const offset = leading ? leading[0].length : 0

  let open: '$$' | '\\['
  let close: '$$' | '\\]'
  if (source.startsWith('$$', offset) && source[offset + 2] !== '$') {
    open = '$$'
    close = '$$'
  } else if (source.startsWith('\\[', offset)) {
    open = '\\['
    close = '\\]'
  } else {
    return undefined
  }

  for (let i = offset + open.length; i < source.length; i++) {
    if (source.startsWith(close, i) && (close !== '$$' || source[i + 2] !== '$')) {
      const closeEnd = i + close.length
      const rest = source.slice(closeEnd)
      const trailingMatch = /^[ \t]*(?=\r?\n|$)/.exec(rest)
      if (!trailingMatch) return undefined
      const latex = dedentBlockLatex(source.slice(offset + open.length, i))
      if (!latex) return undefined
      return {
        raw: source.slice(0, closeEnd + trailingMatch[0].length),
        latex,
        display: true,
      }
    }
    if (source[i] === '\\') i++
  }

  return undefined
}

/**
 * Find the start offset of the next standalone display math block after a line break,
 * used by marked's `start` hook so block math only interrupts paragraphs at line boundaries.
 */
export function findBlockMathStart(source: string): number {
  const pattern = /\n(?=[ \t]*(?:\$\$|\\\[))/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(source)) !== null) {
    const lineStart = match.index + 1
    if (matchBlockMath(source.slice(lineStart))) return lineStart
  }
  return -1
}

/**
 * Match an inline math expression at the start of `source`:
 *   - `$$...$$` (when occurring inline on a line with other text)
 *   - `\[...\]` (when occurring inline on a line with other text)
 *   - `\(...\)`
 *   - `$...$` (single-line, with Markdown/Pandoc whitespace & currency boundaries)
 */
export function matchInlineMath(source: string): MathMatch | undefined {
  if (source.startsWith('$$') && source[2] !== '$') {
    for (let i = 2; i < source.length; i++) {
      if (source.startsWith('$$', i) && source[i + 2] !== '$') {
        const latex = dedentBlockLatex(source.slice(2, i))
        if (!latex) return undefined
        return { raw: source.slice(0, i + 2), latex, display: true }
      }
      if (source[i] === '\\') i++
    }
    return undefined
  }

  if (source.startsWith('\\[')) {
    for (let i = 2; i < source.length; i++) {
      if (source.startsWith('\\]', i)) {
        const latex = dedentBlockLatex(source.slice(2, i))
        if (!latex) return undefined
        return { raw: source.slice(0, i + 2), latex, display: true }
      }
      if (source[i] === '\\') i++
    }
    return undefined
  }

  if (source.startsWith('\\(')) {
    for (let i = 2; i < source.length; i++) {
      if (source.startsWith('\\)', i)) {
        const latex = source.slice(2, i).trim()
        if (!latex) return undefined
        return { raw: source.slice(0, i + 2), latex, display: false }
      }
      if (source[i] === '\\') i++
    }
    return undefined
  }

  if (source[0] === '$' && source.length > 2 && source[1] !== '$') {
    const leadingSpace = /\s/.test(source[1]!)
    let braceDepth = 0
    for (let i = 1; i < source.length; i++) {
      const ch = source[i]!
      if (ch === '\n' || ch === '\r') return undefined
      if (ch === '$' && braceDepth <= 0) {
        const trailingSpace = /\s/.test(source[i - 1]!)
        const next = source[i + 1]
        if (next !== undefined && /\d/.test(next)) return undefined
        const inner = source.slice(1, i)
        if (!leadingSpace && !trailingSpace) {
          if (!inner) return undefined
          return { raw: source.slice(0, i + 1), latex: inner, display: false }
        }
        // Allow symmetric space-padded `$ x^2 + 1 $` only when it contains math syntax,
        // avoiding false positives on currency prose like `5 $ und 10 $`.
        const trimmed = inner.trim()
        if (leadingSpace && trailingSpace && trimmed && /[\\^_=<>+\-*/{}]/.test(trimmed)) {
          return { raw: source.slice(0, i + 1), latex: trimmed, display: false }
        }
        return undefined
      }
      if (ch === '\\') {
        i++
      } else if (ch === '{') {
        braceDepth++
      } else if (ch === '}' && braceDepth > 0) {
        braceDepth--
      }
    }
  }

  return undefined
}

/**
 * Mask inline `$...$` / `$$...$$` spans in marked's emStrong pre-pass so `*` and `_`
 * inside LaTeX (such as `$f^{**}(x)$` or `$\alpha^*$`) cannot prematurely close emphasis.
 */
export function maskMathForEmStrong(source: string): string {
  if (!source.includes('$')) return source
  let out = ''
  for (let i = 0; i < source.length;) {
    if (source[i] === '$') {
      const match = matchInlineMath(source.slice(i))
      if (match) {
        out += 'a'.repeat(match.raw.length)
        i += match.raw.length
        continue
      }
      while (source[i] === '$') {
        out += '$'
        i++
      }
      continue
    }
    out += source[i]
    i++
  }
  return out
}

/**
 * Normalize standalone `\[...\]` display-math blocks (including those indented inside lists)
 * to `$$...$$` before lexing so extensions like Tiptap's OrderedList tokenizer (which only
 * treats `$$` as a block-math interrupter) parse them as `blockMath` consistently.
 */
export function normalizeDisplayBracketBlocks(markdown: string): string {
  if (!markdown.includes('\\[')) return markdown
  let out = ''
  let i = 0
  while (i < markdown.length) {
    const atLineStart = i === 0 || markdown[i - 1] === '\n'
    if (atLineStart) {
      const block = matchBlockMath(markdown.slice(i))
      if (block) {
        const leading = /^[ \t]*/.exec(block.raw)?.[0] ?? ''
        if (block.raw.startsWith('\\[', leading.length)) {
          const trailing = /[ \t]*$/.exec(block.raw)?.[0] ?? ''
          const inner = block.raw.slice(leading.length + 2, block.raw.length - trailing.length - 2)
          out += `${leading}$$${inner}$$${trailing}`
        } else {
          out += block.raw
        }
        i += block.raw.length
        continue
      }
    }
    const nextNewline = markdown.indexOf('\n', i)
    if (nextNewline === -1) {
      out += markdown.slice(i)
      break
    }
    out += markdown.slice(i, nextNewline + 1)
    i = nextNewline + 1
  }
  return out
}

/**
 * Ensure every `listItem` in a parsed Tiptap JSON tree starts with a `paragraph`,
 * satisfying ProseMirror's `paragraph block*` content rule (e.g. for `1.\n   $$x$$`).
 */
export function normalizeParsedDoc(node: JSONContent): JSONContent {
  if (!node.content) return node
  const content = node.content.map(normalizeParsedDoc)
  if (node.type === 'listItem' && (content.length === 0 || content[0]?.type !== 'paragraph')) {
    return { ...node, content: [{ type: 'paragraph', content: [] }, ...content] }
  }
  return { ...node, content }
}

export const MarkdownBlockMath = BlockMath.extend({
  addInputRules: () => [],
  markdownTokenizer: {
    name: 'blockMath',
    level: 'block',
    start: (src) => findBlockMathStart(src),
    tokenize: (src) => {
      const match = matchBlockMath(src)
      if (!match) return undefined
      return {
        type: 'blockMath',
        raw: match.raw,
        latex: match.latex,
      }
    },
  },
  renderMarkdown: (node) => {
    const latex = (node.attrs?.latex as string | undefined) || ''
    return ['$$', latex, '$$'].join('\n')
  },
})

export const MarkdownInlineMath = InlineMath.extend({
  addInputRules: () => [],
  markdownTokenizer: {
    name: 'inlineMath',
    level: 'inline',
    start: (src) => src.search(/\$|\\[\[(]/),
    tokenize: (src, tokens) => {
      // Do not treat the second `$` of an unclosed `$$` (already emitted as text) as single-dollar math.
      const prev = tokens[tokens.length - 1]
      if (src[0] === '$' && prev?.type === 'text' && prev.raw?.endsWith('$')) return undefined
      const match = matchInlineMath(src)
      if (!match) return undefined
      return {
        type: 'inlineMath',
        raw: match.raw,
        latex: match.latex,
      }
    },
  },
  renderMarkdown: (node) => {
    const latex = (node.attrs?.latex as string | undefined) || ''
    return latex.includes('\n') ? `$$${latex}$$` : `$${latex}$`
  },
})

export const EditorMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    this.parent?.(event)
    const manager = this.editor.markdown
    if (!manager) return
    const originalParse = manager.parse.bind(manager)
    manager.parse = (markdown: string) =>
      normalizeParsedDoc(originalParse(normalizeDisplayBracketBlocks(markdown)))
  },
})

export function createMarkdownMarked(): typeof marked {
  // Marked instances provide the same Lexer/use/defaults/setOptions API that MarkdownManager uses,
  // while keeping each editor isolated from the global marked singleton.
  return new Marked({
    hooks: {
      emStrongMask: maskMathForEmStrong,
    },
  }) as unknown as typeof marked
}
