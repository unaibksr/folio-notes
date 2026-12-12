import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { containsRtlScript } from '../../utils/text';

const smartDecorationsKey = new PluginKey<DecorationSet>('smartDecorations');
const QUOTE_REGEX = /("[^"\n]{2,140}"|“[^”\n]{2,140}”)/g;
const LABEL_REGEX = /^([A-Za-z][A-Za-z0-9 _-]{1,24}:)(?=\s|$)/;

function collectDecorationsInRange(
  doc: ProseMirrorNode,
  from: number,
  to: number
): Decoration[] {
  const decorations: Decoration[] = [];
  if (to <= from) return decorations;

  doc.nodesBetween(from, to, (node, pos) => {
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

    // 2. Colon-prefixed labels at start of paragraph (e.g. "Note:", "Key Idea:")
    //    and sentences/paragraphs ending with ":" (e.g. "Here are the main points:")
    if (node.type.name === 'paragraph') {
      const trimmedText = node.textContent.trim();
      const endsWithColon =
        trimmedText.length > 1 &&
        trimmedText.endsWith(':') &&
        !/https?:$/i.test(trimmedText);

      if (endsWithColon) {
        decorations.push(
          Decoration.node(pos, pos + node.nodeSize, {
            class: 'folio-colon-sentence',
          })
        );
      } else if (node.firstChild?.isText && node.firstChild.text) {
        const firstText = node.firstChild.text;
        const labelMatch = firstText.match(LABEL_REGEX);
        if (labelMatch) {
          const labelLen = labelMatch[1].length;
          decorations.push(
            Decoration.inline(pos + 1, pos + 1 + labelLen, {
              class: 'folio-colon-label',
            })
          );
        }
      }
    }

    // 3. Inline quote highlighting ("..." or “...”) in non-code text nodes
    if (
      node.isText &&
      node.text &&
      !node.marks.some((m) => m.type.name === 'code')
    ) {
      QUOTE_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = QUOTE_REGEX.exec(node.text)) !== null) {
        const qFrom = pos + match.index;
        const qTo = qFrom + match[0].length;
        decorations.push(
          Decoration.inline(qFrom, qTo, {
            class: 'folio-inline-quote',
          })
        );
      }
    }
  });

  return decorations;
}

function buildDecorations(doc: ProseMirrorNode): DecorationSet {
  if (doc.content.size === 0) return DecorationSet.empty;
  return DecorationSet.create(
    doc,
    collectDecorationsInRange(doc, 0, doc.content.size)
  );
}

function updateDecorationsIncrementally(
  tr: Transaction,
  oldSet: DecorationSet
): DecorationSet {
  const { doc } = tr;
  if (doc.content.size === 0) return DecorationSet.empty;
  if (tr.steps.length === 0 || tr.steps.length > 16) {
    return buildDecorations(doc);
  }

  // Gather touched top-level block ranges in the new document coordinates
  const rawRanges: Array<{ from: number; to: number }> = [];
  for (let i = 0; i < tr.steps.length; i++) {
    const stepMap = tr.steps[i].getMap();
    const restMapping = tr.mapping.slice(i + 1);
    stepMap.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      const mappedFrom = Math.max(
        0,
        Math.min(doc.content.size, restMapping.map(newStart, -1))
      );
      const mappedTo = Math.max(
        mappedFrom,
        Math.min(doc.content.size, restMapping.map(newEnd, 1))
      );

      const $from = doc.resolve(mappedFrom);
      const $to = doc.resolve(mappedTo);
      const blockFrom = $from.depth >= 1 ? $from.before(1) : 0;
      const blockTo = $to.depth >= 1 ? $to.after(1) : doc.content.size;
      rawRanges.push({ from: blockFrom, to: blockTo });
    });
  }

  if (rawRanges.length === 0) {
    return oldSet.map(tr.mapping, doc);
  }

  // Sort and merge overlapping/adjacent block ranges
  rawRanges.sort((a, b) => a.from - b.from);
  const merged: Array<{ from: number; to: number }> = [rawRanges[0]];
  for (let i = 1; i < rawRanges.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = rawRanges[i];
    if (cur.from <= prev.to) {
      prev.to = Math.max(prev.to, cur.to);
    } else {
      merged.push({ ...cur });
    }
  }

  // If touched ranges span more than 65% of the document, a clean full pass is faster
  const touchedSpan = merged.reduce((sum, r) => sum + (r.to - r.from), 0);
  if (touchedSpan > doc.content.size * 0.65) {
    return buildDecorations(doc);
  }

  let nextSet = oldSet.map(tr.mapping, doc);
  for (const range of merged) {
    const stale = nextSet.find(range.from, range.to);
    if (stale.length > 0) {
      nextSet = nextSet.remove(stale);
    }
    const fresh = collectDecorationsInRange(doc, range.from, range.to);
    if (fresh.length > 0) {
      nextSet = nextSet.add(doc, fresh);
    }
  }
  return nextSet;
}

export const SmartDecorations = Extension.create({
  name: 'smartDecorations',

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: smartDecorationsKey,
        state: {
          init(_, { doc }) {
            return buildDecorations(doc);
          },
          apply(tr, oldSet) {
            if (tr.docChanged) {
              return updateDecorationsIncrementally(tr, oldSet);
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
