import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import TurndownService from 'turndown';
import { getCachedKatex, renderKatexWithModule } from './katexLoader';

const markdownSanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'input'],
  attributes: {
    ...defaultSchema.attributes,
    // Allow remark-math's language-math / math-inline / math-display classes and GFM task list checkboxes
    code: [...(defaultSchema.attributes?.code ?? []), 'className'],
    span: [...(defaultSchema.attributes?.span ?? []), 'className'],
    div: [...(defaultSchema.attributes?.div ?? []), 'className'],
    ul: [...(defaultSchema.attributes?.ul ?? []), 'className', 'dataType'],
    li: [...(defaultSchema.attributes?.li ?? []), 'className', 'dataType', 'dataChecked'],
    input: ['type', 'checked', 'disabled'],
  },
};

const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeSanitize, markdownSanitizeSchema)
  .use(rehypeLazyKatex)
  .use(rehypeSafeLinks)
  .use(rehypeStringify, { allowDangerousHtml: true });

interface HastNode {
  type?: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function getHastText(node: HastNode): string {
  if (node.type === 'text' && typeof node.value === 'string') {
    return node.value;
  }
  if (!Array.isArray(node.children)) return '';
  return node.children.map(getHastText).join('');
}

function hasMathClass(node: HastNode, target: string): boolean {
  const cls = node.properties?.className;
  if (Array.isArray(cls)) return cls.includes(target);
  if (typeof cls === 'string') return cls.split(/\s+/).includes(target);
  return false;
}

function transformKatexTree(node: HastNode): void {
  if (!Array.isArray(node.children)) return;

  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    if (child.type !== 'element') continue;

    // Handle <pre><code class="language-math ...">...</code></pre>
    if (child.tagName === 'pre' && Array.isArray(child.children)) {
      const codeChild = child.children.find(
        (c) => c.type === 'element' && c.tagName === 'code'
      );
      if (
        codeChild &&
        (hasMathClass(codeChild, 'math-display') ||
          hasMathClass(codeChild, 'language-math'))
      ) {
        const latex = getHastText(codeChild).trim();
        const katexMod = getCachedKatex();
        if (katexMod) {
          node.children[i] = {
            type: 'raw',
            value: renderKatexWithModule(katexMod, latex, true),
          };
        } else {
          node.children[i] = {
            type: 'element',
            tagName: 'div',
            properties: {
              'data-type': 'math-block',
              'data-latex': latex,
              className: ['folio-math-block'],
            },
            children: [{ type: 'text', value: `$$${latex}$$` }],
          };
        }
        continue;
      }
    }

    if (
      child.tagName === 'code' &&
      (hasMathClass(child, 'math-inline') ||
        hasMathClass(child, 'math-display') ||
        hasMathClass(child, 'language-math'))
    ) {
      const isDisplay = hasMathClass(child, 'math-display');
      const latex = getHastText(child).trim();
      const katexMod = getCachedKatex();
      if (katexMod) {
        node.children[i] = {
          type: 'raw',
          value: renderKatexWithModule(katexMod, latex, isDisplay),
        };
      } else {
        node.children[i] = {
          type: 'element',
          tagName: isDisplay ? 'div' : 'span',
          properties: {
            'data-type': isDisplay ? 'math-block' : 'math-inline',
            'data-latex': latex,
            className: [isDisplay ? 'folio-math-block' : 'folio-math-inline'],
          },
          children: [
            { type: 'text', value: isDisplay ? `$$${latex}$$` : `$${latex}$` },
          ],
        };
      }
      continue;
    }

    transformKatexTree(child);
  }
}

function rehypeLazyKatex() {
  return (tree: HastNode) => {
    transformKatexTree(tree);
  };
}

function sanitizeLinksTree(node: HastNode): void {
  if (node.type === 'element' && node.tagName === 'a' && node.properties) {
    const rawHref = typeof node.properties.href === 'string' ? node.properties.href.trim() : '';
    const isSafeHref =
      rawHref.startsWith('#') ||
      rawHref.startsWith('/') ||
      /^https?:\/\//i.test(rawHref) ||
      /^mailto:/i.test(rawHref);

    if (!isSafeHref) {
      delete node.properties.href;
    } else if (/^https?:\/\//i.test(rawHref)) {
      node.properties.target = '_blank';
      node.properties.rel = 'noopener noreferrer';
    }
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      sanitizeLinksTree(child);
    }
  }
}

function rehypeSafeLinks() {
  return (tree: HastNode) => {
    sanitizeLinksTree(tree);
  };
}

export function sanitizeLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('#') ||
    trimmed.startsWith('/') ||
    /^https?:\/\//i.test(trimmed) ||
    /^mailto:/i.test(trimmed)
  ) {
    return trimmed;
  }
  // Reject explicit dangerous schemes (javascript:, data:, vbscript:, file:, etc.)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(trimmed)) {
    return null;
  }
  // Convenience: bare domain like "example.com/docs" -> "https://example.com/docs"
  if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([/?#].*)?$/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return null;
}

const aiMarkdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype)
  .use(rehypeSanitize, markdownSanitizeSchema)
  .use(rehypeLazyKatex)
  .use(rehypeSafeLinks)
  .use(rehypeStringify, { allowDangerousHtml: true });

function unwrapPlainNumberLatex(text: string): string {
  // Unwrap standalone numbers wrapped in inline LaTeX like $5$ -> 5 (ignoring $$5$$, escaped \$, and ^/_ suffixes)
  return text.replace(/(^|[^$\\])\$(-?\d+(?:[.,]\d+)?)\$(?!\$|\^|_)/g, '$1$2');
}

function normalizeLatexDelimiters(markdown: string, unwrapNumbers: boolean): string {
  // Preserve fenced code blocks and inline code spans before normalizing LaTeX delimiters
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      const withBullets = segment.replace(/^([ \t]*)[•◦▪]\s+/gm, '$1- ');
      const converted = withBullets
        .replace(/\\\[([\s\S]+?)\\\]/g, (_, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
        .replace(/^[ \t]*\$\$([^\n]+?)\$\$[ \t]*$/gm, (_, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
        .replace(/\\\(([^\n]+?)\\\)/g, (_, inner: string) => `$${inner.trim()}$`);
      return unwrapNumbers ? unwrapPlainNumberLatex(converted) : converted;
    })
    .join('');
}

export function aiMarkdownToHtml(markdown: string): string {
  if (!markdown) return '';
  const normalized = normalizeLatexDelimiters(markdown, true);
  const file = aiMarkdownProcessor.processSync(normalized);
  return String(file).trim();
}

const turndownService = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
});

// Preserve tables cleanly in Turndown
turndownService.addRule('tableCell', {
  filter: ['th', 'td'],
  replacement(content) {
    return ` ${content.replace(/\n/g, ' ').trim()} |`;
  },
});

turndownService.addRule('tableRow', {
  filter: 'tr',
  replacement(content, node) {
    const row = `|${content}\n`;
    const parent = node.parentNode;
    const isHeaderRow =
      parent &&
      parent.nodeName === 'THEAD' &&
      node === parent.firstChild;
    if (isHeaderRow) {
      const cells = Array.from(node.childNodes).filter(
        (c) => c.nodeName === 'TH' || c.nodeName === 'TD'
      );
      const separator = `|${cells.map(() => ' --- |').join('')}\n`;
      return row + separator;
    }
    return row;
  },
});

turndownService.addRule('table', {
  filter: 'table',
  replacement(content) {
    return `\n\n${content}\n\n`;
  },
});

turndownService.addRule('mathInline', {
  filter(node) {
    return (
      node.nodeName === 'SPAN' &&
      (node as HTMLElement).getAttribute('data-type') === 'math-inline'
    );
  },
  replacement(_, node) {
    const latex = (node as HTMLElement).getAttribute('data-latex') || '';
    return `$${latex}$`;
  },
});

turndownService.addRule('mathBlock', {
  filter(node) {
    return (
      node.nodeName === 'DIV' &&
      (node as HTMLElement).getAttribute('data-type') === 'math-block'
    );
  },
  replacement(_, node) {
    const latex = (node as HTMLElement).getAttribute('data-latex') || '';
    return `\n\n$$\n${latex}\n$$\n\n`;
  },
});

turndownService.addRule('taskListItem', {
  filter(node) {
    return (
      node.nodeName === 'LI' &&
      (node as HTMLElement).getAttribute('data-type') === 'taskItem'
    );
  },
  replacement(content, node) {
    const el = node as HTMLElement;
    const isChecked =
      el.getAttribute('data-checked') === 'true' ||
      Boolean(el.querySelector('input[type="checkbox"]:checked'));
    const text = content
      .replace(/^\s*\[[ xX]\]\s*/, '')
      .replace(/\n+/g, ' ')
      .trim();
    return `- [${isChecked ? 'x' : ' '}] ${text}\n`;
  },
});

export function cleanPastedText(text: string): string {
  if (!text) return '';
  // Convert ChatGPT/Gemini LaTeX delimiters \(...\) and \[...\] to $...$ and $$...$$
  const withNormalizedMath = unwrapPlainNumberLatex(
    text
      // Strip any raw <meta ...> tags if pasted as text
      .replace(/<meta\b[^>]*>/gi, '')
      // Remove spaces inside double-bracket wiki/meta references: [[ Foo ]] -> [[Foo]]
      .replace(/\[\[\s*([^\]]+?)\s*\]\]/g, (_, inner: string) => `[[${inner.trim()}]]`)
      // Remove spaces inside single-bracket citation/meta refs: [ 1 ] or [ ref ] -> [1] / [ref]
      .replace(/\[\s+([^\]]+?)\s+\]/g, (_, inner: string) => `[${inner.trim()}]`)
      // Remove space after # or @ in inline pasted tag/mention meta references, never at start of a line (headings)
      .replace(/([^\s\n#])([ \t]+)([#@])[ \t]+([A-Za-z0-9_-]+)/g, '$1$2$3$4')
      .replace(/\\\[([\s\S]+?)\\\]/g, (_, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
      .replace(/\\\(([^\n]+?)\\\)/g, (_, inner: string) => `$${inner.trim()}$`)
  );
  return withNormalizedMath
    // Remove stray spaces around slashes in URLs: "https://example.com / path" -> "https://example.com/path"
    .replace(/(https?:\/\/[^\s]+?)\s+\/\s+([^\s]+)/g, '$1/$2')
    // Collapse multiple horizontal spaces (preserving leading list indentation) and trim line endings
    .split(/\r?\n/)
    .map((line) => {
      const indent = line.match(/^\s*/)?.[0] ?? '';
      const rest = line.slice(indent.length).replace(/[ \t]{2,}/g, ' ').trimEnd();
      return rest ? `${indent}${rest}` : '';
    })
    .join('\n')
    // Remove blank lines between consecutive list items so points stay tight
    .replace(/^(\s*(?:[-*+]|\d+\.)\s+.+)\n\s*\n+(?=\s*(?:[-*+]|\d+\.)\s+)/gm, '$1\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/"/g, '&quot;');
}

function convertLatexInTextSegment(text: string): string {
  // 1. Convert \[...\] and $$...$$ block math
  let out = text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, inner: string) => {
      const latex = inner.trim();
      return latex ? `<div data-type="math-block" data-latex="${escapeHtmlAttr(latex)}"></div>` : _;
    })
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, inner: string) => {
      const latex = inner.trim();
      return latex ? `<div data-type="math-block" data-latex="${escapeHtmlAttr(latex)}"></div>` : _;
    });

  // 2. Convert \(...\) inline math (unwrapping plain numbers like \(5\) -> 5)
  out = out.replace(/\\\(([^\n]+?)\\\)/g, (full, inner: string) => {
    const latex = inner.trim();
    if (!latex) return full;
    if (/^-?\d+(?:[.,]\d+)?$/.test(latex)) return latex;
    return `<span data-type="math-inline" data-latex="${escapeHtmlAttr(latex)}"></span>`;
  });

  // 3. Convert $...$ inline math (unwrapping plain numbers like $5$ -> 5, guarding against currency like $5 and $10)
  out = out.replace(
    /(^|[^$\\])\$([^\s$\n](?:[^\n$]*?[^\s$\n])?)\$(?!\$|\d|\^|_)/g,
    (full, prefix: string, inner: string) => {
      const latex = inner.trim();
      if (!latex) return full;
      if (/^-?\d+(?:[.,]\d+)?$/.test(latex)) return `${prefix}${latex}`;
      return `${prefix}<span data-type="math-inline" data-latex="${escapeHtmlAttr(latex)}"></span>`;
    }
  );

  return out;
}

function convertLatexInHtml(html: string): string {
  // Split into HTML tags and text segments; skip code, pre, script, style, and existing math/katex nodes
  const tokens = html.split(/(<[^>]+>)/g);
  const skipStack: string[] = [];
  let result = '';

  for (const token of tokens) {
    if (!token) continue;

    if (token.startsWith('<') && token.endsWith('>')) {
      const closeMatch = token.match(/^<\/([a-zA-Z0-9-]+)\s*>$/);
      if (closeMatch) {
        const tag = closeMatch[1].toLowerCase();
        const idx = skipStack.lastIndexOf(tag);
        if (idx !== -1) {
          skipStack.splice(idx, 1);
        }
      } else if (!token.endsWith('/>')) {
        const openMatch = token.match(/^<([a-zA-Z0-9-]+)\b([^>]*)>$/);
        if (openMatch) {
          const tag = openMatch[1].toLowerCase();
          const attrs = openMatch[2] || '';
          const isSkipTag =
            tag === 'code' ||
            tag === 'pre' ||
            tag === 'script' ||
            tag === 'style' ||
            /data-type\s*=\s*["']math-(?:inline|block)["']/i.test(attrs) ||
            /class\s*=\s*["'][^"']*\bkatex\b/i.test(attrs);
          if (isSkipTag) {
            skipStack.push(tag);
          }
        }
      }
      result += token;
    } else if (skipStack.length > 0) {
      result += token;
    } else {
      result += convertLatexInTextSegment(token);
    }
  }

  return result.replace(
    /<p\b[^>]*>\s*(<div\b[^>]*data-type="math-block"[^>]*><\/div>)\s*<\/p>/gi,
    '$1'
  );
}

export function cleanPastedHtml(html: string, stripAllStyles = true): string {
  if (!html) return '';
  const cleaned = html
    .replace(/<head\b[\s\S]*?<\/head>/gi, '')
    .replace(/<\/?(?:html|body)\b[^>]*>/gi, '')
    .replace(/<!--(?:Start|End)Fragment-->/gi, '')
    .replace(/<meta\b[^>]*>/gi, '')
    // Remove foreign inline spacing/font/color styles from pasted rich HTML
    .replace(/\sstyle="([^"]*)"/gi, (_, styles: string) => {
      const pattern = stripAllStyles
        ? /(?:margin|padding|text-indent|text-align|line-height|font-family|font-size|color|background-color)[^;"]*;?/gi
        : /(?:margin|padding|text-indent|line-height|font-family:\s*[^;"]*Google Sans[^;"]*|color:\s*rgb\(31,\s*31,\s*31\))[^;"]*;?/gi;
      const stripped = styles.replace(pattern, '').trim();
      return stripped ? ` style="${stripped}"` : '';
    })
    // Remove trailing <br> at the end of paragraphs, list items, or divs
    .replace(/<br\s*\/?>\s*(?=<\/(?:p|li|div)>)/gi, '')
    // Remove empty blocks (p, div, span, headings) that create extra blank lines
    .replace(/<(p|div|span|h[1-6])[^>]*>\s*(?:&nbsp;|&#160;|<br\s*\/?>|\s)*<\/\1>/gi, '')
    // Merge adjacent lists that were split by empty paragraphs
    .replace(/<\/(ul|ol)>\s*<\1>/gi, '')
    // Collapse multiple <br> tags into one
    .replace(/(?:<br\s*\/?>\s*){2,}/gi, '<br>')
    // Remove whitespace/newlines between block tags so TipTap doesn't insert extra nodes
    .replace(
      /(<\/?(?:p|div|ul|ol|li|h[1-6]|blockquote|table|thead|tbody|tr|th|td|pre|hr)\b[^>]*>)\s+(?=<\/?(?:p|div|ul|ol|li|h[1-6]|blockquote|table|thead|tbody|tr|th|td|pre|hr)\b)/gi,
      '$1'
    )
    // Remove spaces inside meta references
    .replace(/\[\[\s*([^\]]+?)\s*\]\]/g, (_, inner: string) => `[[${inner.trim()}]]`)
    .replace(/\[\s+([^\]]+?)\s+\]/g, (_, inner: string) => `[${inner.trim()}]`)
    .trim();

  return convertLatexInHtml(cleaned);
}

export function hasRichHtmlFormatting(html: string): boolean {
  if (!html) return false;
  return (
    /<(?:h[1-6]|strong|b|em|i|u|s|del|ul|ol|li|table|blockquote|pre|code|a|hr|img)\b/i.test(html) ||
    /font-weight\s*:\s*(?:bold|bolder|[5-9]\d{2})/i.test(html) ||
    /font-style\s*:\s*italic/i.test(html)
  );
}

export function looksLikeMarkdown(text: string): boolean {
  if (!text || text.trim().length < 2) return false;
  const patterns = [
    /^\s*#{1,6}\s+\S/m, // Headings
    /^\s*[-*+]\s+\S/m, // Unordered list
    /^\s*\d+\.\s+\S/m, // Ordered list
    /^\s*>\s+\S/m, // Blockquote
    /```[\s\S]*?```/, // Code fence
    /`[^`\n]+`/, // Inline code
    /\*\*[^*]+\*\*/, // Bold **...**
    /__[^_\n]+__/, // Bold __...__
    /(?:^|[^\w*])\*[^*\s][^*\n]*?\*(?:$|[^\w*])/, // Italic *...*
    /(?:^|[^\w_])_[^_\s][^_\n]*?_(?:$|[^\w_])/, // Italic _..._
    /~~[^~\n]+~~/, // Strikethrough
    /^\s*(?:---|\*\*\*|___)\s*$/m, // Horizontal rule
    /\[[^\]]+\]\([^)]+\)/, // Link
    /\$\$[\s\S]+?\$\$/, // Block math
    /(^|[^\\])\$[^$\n]+\$/, // Inline math
    /\\\[[\s\S]+?\\\]/, // Block math \[...\]
    /\\\([^\n]+?\\\)/, // Inline math \(...\)
    /^\|.+\|\s*$/m, // Table
  ];
  return patterns.some((re) => re.test(text));
}

export function markdownToHtml(markdown: string): string {
  const normalized = normalizeLatexDelimiters(markdown, true);
  const file = markdownProcessor.processSync(normalized);
  return String(file)
    // Convert GFM task lists into TipTap TaskList / TaskItem structure
    .replace(/<ul class="contains-task-list">/g, '<ul data-type="taskList">')
    .replace(
      /<li class="task-list-item">\s*(?:<p>)?\s*<input type="checkbox"( checked)? disabled>\s*/g,
      (_, checked?: string) =>
        `<li data-type="taskItem" data-checked="${checked ? 'true' : 'false'}"><p>`
    )
    .replace(/<(ul|ol)([^>]*)>\s+/g, '<$1$2>')
    .replace(/\s+<\/(ul|ol)>/g, '</$1>')
    .replace(/<\/li>\s+<li/g, '</li><li');
}

export function htmlToMarkdown(html: string): string {
  if (!html) return '';
  return turndownService.turndown(html).trim();
}

export interface PlainParagraphNode {
  from: number;
  to: number;
  text: string;
}

export interface MarkdownRenderChunk {
  from: number;
  to: number;
  markdown: string;
  html: string;
}

export function unwrapSingleParagraphHtml(html: string): string {
  const trimmed = html.trim();
  const match = trimmed.match(/^<p\b[^>]*>([\s\S]*)<\/p>$/i);
  if (!match) return trimmed;
  if (/<p\b/i.test(match[1])) return trimmed;
  return match[1];
}

export function groupMarkdownParagraphs(
  paragraphs: PlainParagraphNode[]
): MarkdownRenderChunk[] {
  const chunks: MarkdownRenderChunk[] = [];
  let inFence: { char: string; len: number } | null = null;
  let inDisplayMath: '$$' | '\\[' | null = null;

  let current: {
    from: number;
    to: number;
    lines: string[];
    kind: 'fence' | 'math' | 'table' | 'list' | 'quote';
  } | null = null;

  const flush = () => {
    if (!current) return;
    const markdown = current.lines.join('\n');
    const shouldConvert =
      current.kind === 'table'
        ? /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/m.test(markdown)
        : looksLikeMarkdown(markdown);

    if (shouldConvert) {
      const html = markdownToHtml(markdown);
      if (html) {
        chunks.push({ from: current.from, to: current.to, markdown, html });
      }
    }
    current = null;
  };

  for (const p of paragraphs) {
    const lines = p.text.split('\n');

    if (inFence) {
      current!.lines.push(p.text);
      current!.to = p.to;
      for (const line of lines) {
        const closeMatch = line.trim().match(/^(`{3,}|~{3,})\s*$/);
        if (
          closeMatch &&
          closeMatch[1][0] === inFence.char &&
          closeMatch[1].length >= inFence.len
        ) {
          inFence = null;
          flush();
          break;
        }
      }
      continue;
    }

    if (inDisplayMath) {
      current!.lines.push(p.text);
      current!.to = p.to;
      for (const line of lines) {
        if (
          (inDisplayMath === '$$' && /^\s*\$\$\s*$/.test(line)) ||
          (inDisplayMath === '\\[' && /\\\]\s*$/.test(line))
        ) {
          inDisplayMath = null;
          flush();
          break;
        }
      }
      continue;
    }

    // Check if this paragraph opens a multi-line fence that doesn't close within itself
    const firstLineFence = lines[0]?.trim().match(/^(`{3,}|~{3,})/);
    if (firstLineFence) {
      const fenceChar = firstLineFence[1][0];
      const fenceLen = firstLineFence[1].length;
      let closedInside = false;
      for (let i = 1; i < lines.length; i++) {
        const closeMatch = lines[i].trim().match(/^(`{3,}|~{3,})\s*$/);
        if (
          closeMatch &&
          closeMatch[1][0] === fenceChar &&
          closeMatch[1].length >= fenceLen
        ) {
          closedInside = true;
          break;
        }
      }
      flush();
      if (!closedInside) {
        inFence = { char: fenceChar, len: fenceLen };
        current = { from: p.from, to: p.to, lines: [p.text], kind: 'fence' };
        continue;
      }
      const html = markdownToHtml(p.text);
      if (html) {
        chunks.push({ from: p.from, to: p.to, markdown: p.text, html });
      }
      continue;
    }

    // Check if this paragraph opens a multi-line $$ or \[ math block
    if (/^\s*\$\$\s*$/.test(p.text)) {
      flush();
      inDisplayMath = '$$';
      current = { from: p.from, to: p.to, lines: [p.text], kind: 'math' };
      continue;
    }
    if (/^\s*\\\[\s*$/.test(p.text)) {
      flush();
      inDisplayMath = '\\[';
      current = { from: p.from, to: p.to, lines: [p.text], kind: 'math' };
      continue;
    }

    if (/^\s*\|.+\|\s*$/.test(p.text)) {
      if (current?.kind === 'table') {
        current.lines.push(p.text);
        current.to = p.to;
      } else {
        flush();
        current = { from: p.from, to: p.to, lines: [p.text], kind: 'table' };
      }
      continue;
    }

    if (/^\s*(?:[-*+]|\d+\.)\s+\S/.test(p.text)) {
      if (current?.kind === 'list') {
        current.lines.push(p.text);
        current.to = p.to;
      } else {
        flush();
        current = { from: p.from, to: p.to, lines: [p.text], kind: 'list' };
      }
      continue;
    }

    if (/^\s*>\s?/.test(p.text)) {
      if (current?.kind === 'quote') {
        current.lines.push(p.text);
        current.to = p.to;
      } else {
        flush();
        current = { from: p.from, to: p.to, lines: [p.text], kind: 'quote' };
      }
      continue;
    }

    flush();
    if (looksLikeMarkdown(p.text)) {
      const html = markdownToHtml(p.text);
      if (html) {
        chunks.push({ from: p.from, to: p.to, markdown: p.text, html });
      }
    }
  }

  flush();
  return chunks;
}
