import { Node, mergeAttributes, InputRule } from '@tiptap/core';
import {
  getCachedKatex,
  loadKatex,
  renderKatexWithModule,
} from '../../utils/katexLoader';

export interface MathEditDetail {
  type: 'mathInline' | 'mathBlock';
  pos: number;
  nodeSize: number;
  latex: string;
}

export function renderKatexHtml(latex: string, displayMode: boolean): string {
  const katexMod = getCachedKatex();
  if (katexMod) {
    return renderKatexWithModule(katexMod, latex, displayMode);
  }
  const safe = (latex || '?')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<code class="folio-math-pending">${displayMode ? `$$${safe}$$` : `$${safe}$`}</code>`;
}

function extractLatexFromElement(el: HTMLElement): string {
  const direct = el.getAttribute('data-latex');
  if (direct !== null) return direct;
  const annotation = el.querySelector('annotation[encoding="application/x-tex"]');
  if (annotation?.textContent) return annotation.textContent.trim();
  return (el.textContent || '').trim();
}

function dispatchEditMathEvent(dom: HTMLElement, detail: MathEditDetail) {
  dom.dispatchEvent(
    new CustomEvent<MathEditDetail>('folio:edit-math', {
      bubbles: true,
      detail,
    })
  );
}

export const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => extractLatexFromElement(el as HTMLElement),
        renderHTML: (attrs) => ({ 'data-latex': attrs.latex }),
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'span[data-type="math-inline"]' },
      {
        tag: 'span.katex',
        getAttrs: (el) => {
          const elem = el as HTMLElement;
          if (elem.closest('.katex-display')) return false;
          return { latex: extractLatexFromElement(elem) };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'math-inline',
        class: 'folio-math-inline',
      }),
      `$${HTMLAttributes['data-latex'] || ''}$`,
    ];
  },

  addNodeView() {
    return ({ node, getPos }) => {
      let currentNode = node;
      const dom = document.createElement('span');
      dom.setAttribute('data-type', 'math-inline');
      dom.className =
        'folio-math-inline inline-block px-1 py-0.5 rounded cursor-pointer hover:bg-[var(--accent-soft)] transition-colors align-baseline';
      dom.contentEditable = 'false';

      const render = (latex: string) => {
        dom.setAttribute('data-latex', latex);
        dom.title = `Math: ${latex} (click to edit)`;
        const katexMod = getCachedKatex();
        if (katexMod) {
          dom.innerHTML = renderKatexWithModule(katexMod, latex, false);
        } else {
          dom.innerHTML = renderKatexHtml(latex, false);
          void loadKatex().then((loaded) => {
            dom.innerHTML = renderKatexWithModule(
              loaded,
              currentNode.attrs.latex,
              false
            );
          });
        }
      };

      render(currentNode.attrs.latex);

      dom.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (pos === undefined) return;
        dispatchEditMathEvent(dom, {
          type: 'mathInline',
          pos,
          nodeSize: currentNode.nodeSize,
          latex: currentNode.attrs.latex,
        });
      });

      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type.name !== 'mathInline') return false;
          currentNode = updatedNode;
          render(updatedNode.attrs.latex);
          return true;
        },
      };
    };
  },

  addInputRules() {
    return [
      new InputRule({
        find: /(?:^|[^$\\])\$([^$\n]+)\$$/,
        handler: ({ state, range, match }) => {
          const full = match[0];
          const latex = match[1].trim();
          if (!latex) return;
          const prefixLen = full.startsWith('$') ? 0 : 1;
          const from = range.from + prefixLen;
          const to = range.to;
          const tr = state.tr.replaceWith(from, to, this.type.create({ latex }));
          return tr as unknown as void;
        },
      }),
    ];
  },
});

export const MathBlock = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => extractLatexFromElement(el as HTMLElement),
        renderHTML: (attrs) => ({ 'data-latex': attrs.latex }),
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'div[data-type="math-block"]' },
      {
        tag: 'span.katex-display',
        getAttrs: (el) => ({ latex: extractLatexFromElement(el as HTMLElement) }),
      },
      {
        tag: 'div.math-display',
        getAttrs: (el) => ({ latex: extractLatexFromElement(el as HTMLElement) }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'math-block',
        class: 'folio-math-block',
      }),
      `$$${HTMLAttributes['data-latex'] || ''}$$`,
    ];
  },

  addNodeView() {
    return ({ node, getPos }) => {
      let currentNode = node;
      const dom = document.createElement('div');
      dom.setAttribute('data-type', 'math-block');
      dom.className =
        'folio-math-block my-3 py-3 px-4 rounded-xl bg-[var(--bg-secondary)]/65 border border-[var(--border-color)] cursor-pointer hover:border-[var(--accent)] transition-colors overflow-x-auto text-center';
      dom.contentEditable = 'false';

      const render = (latex: string) => {
        dom.setAttribute('data-latex', latex);
        dom.title = 'Click to edit equation';
        const katexMod = getCachedKatex();
        if (katexMod) {
          dom.innerHTML = renderKatexWithModule(katexMod, latex, true);
        } else {
          dom.innerHTML = renderKatexHtml(latex, true);
          void loadKatex().then((loaded) => {
            dom.innerHTML = renderKatexWithModule(
              loaded,
              currentNode.attrs.latex,
              true
            );
          });
        }
      };

      render(currentNode.attrs.latex);

      dom.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (pos === undefined) return;
        dispatchEditMathEvent(dom, {
          type: 'mathBlock',
          pos,
          nodeSize: currentNode.nodeSize,
          latex: currentNode.attrs.latex,
        });
      });

      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type.name !== 'mathBlock') return false;
          currentNode = updatedNode;
          render(updatedNode.attrs.latex);
          return true;
        },
      };
    };
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^\$\$([^$]+)\$\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1].trim();
          if (!latex) return;
          const tr = state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ latex })
          );
          return tr as unknown as void;
        },
      }),
    ];
  },
});
