import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { containsRtlScript } from '../../utils/text';

const smartDecorationsKey = new PluginKey('smartDecorations');

function buildDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    // Skip code blocks completely for RTL, colon labels, and quote highlighting
    if (node.type.name === 'codeBlock') {
      return false;
    }

    // 1. RTL / Urdu script detection on textblock nodes
    if (node.isTextblock && node.textContent) {
      if (containsRtlScript(node.textContent)) {
        decorations.push(
          Decoration.node(pos, pos + node.nodeSize, {
            dir: 'rtl',
            class: 'folio-rtl',
          })
        );
      }
    }

    // 2. Colon-prefixed labels at start of paragraph (e.g. "Note:", "Status:", "Key Idea:")
    if (node.type.name === 'paragraph' && node.firstChild?.isText && node.firstChild.text) {
      const firstText = node.firstChild.text;
      const labelMatch = firstText.match(/^([A-Za-z][A-Za-z0-9 _-]{1,24}:)(?=\s|$)/);
      if (labelMatch) {
        const labelLen = labelMatch[1].length;
        decorations.push(
          Decoration.inline(pos + 1, pos + 1 + labelLen, {
            class: 'folio-colon-label',
          })
        );
      }
    }

    // 3. Inline quote highlighting ("..." or “...”), [bracketed], and (parenthesized) text in non-code text nodes
    if (node.isText && node.text && !node.marks.some((m) => m.type.name === 'code')) {
      const quoteRegex = /("[^"\n]{2,140}"|“[^”\n]{2,140}”)/g;
      let match: RegExpExecArray | null;
      while ((match = quoteRegex.exec(node.text)) !== null) {
        const from = pos + match.index;
        const to = from + match[0].length;
        decorations.push(
          Decoration.inline(from, to, {
            class: 'folio-inline-quote',
          })
        );
      }

      const bracketRegex = /\[[^\]\n]+\]/g;
      while ((match = bracketRegex.exec(node.text)) !== null) {
        const from = pos + match.index;
        const to = from + match[0].length;
        decorations.push(
          Decoration.inline(from, to, {
            class: 'folio-bracket-text',
          })
        );
      }

      const parenRegex = /\((?:[^()\n]|\([^()\n]*\))+\)/g;
      while ((match = parenRegex.exec(node.text)) !== null) {
        const from = pos + match.index;
        const to = from + match[0].length;
        decorations.push(
          Decoration.inline(from, to, {
            class: 'folio-paren-text',
          })
        );
      }

      const singleQuoteRegex =
        /(?:^|[^A-Za-z0-9_])('(?:[^'\n]|'(?=[A-Za-z0-9_]))+'|\u2018(?:[^\u2019\n]|\u2019(?=[A-Za-z0-9_]))+\u2019)(?![A-Za-z0-9_])/g;
      while ((match = singleQuoteRegex.exec(node.text)) !== null) {
        const prefixLen = match[0].length - match[1].length;
        const from = pos + match.index + prefixLen;
        const to = from + match[1].length;
        decorations.push(
          Decoration.inline(from, to, {
            class: 'folio-single-quote-text',
          })
        );
      }
    }
  });

  return DecorationSet.create(doc, decorations);
}

export const SmartDecorations = Extension.create({
  name: 'smartDecorations',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: smartDecorationsKey,
        state: {
          init(_, { doc }) {
            return buildDecorations(doc);
          },
          apply(tr, oldSet) {
            if (tr.docChanged) {
              return buildDecorations(tr.doc);
            }
            return oldSet;
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});
