import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import TurndownService from 'turndown';

const markdownSanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    // Allow remark-math's language-math / math-inline / math-display classes before rehype-katex runs
    code: [...(defaultSchema.attributes?.code ?? []), 'className'],
    span: [...(defaultSchema.attributes?.span ?? []), 'className'],
    div: [...(defaultSchema.attributes?.div ?? []), 'className'],
  },
};

const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeSanitize, markdownSanitizeSchema)
  .use(rehypeKatex)
  .use(rehypeSafeLinks)
  .use(rehypeStringify);

interface HastNode {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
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

const aiMarkdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype)
  .use(rehypeKatex)
  .use(rehypeSafeLinks)
  .use(rehypeStringify);

function normalizeAiLatexDelimiters(markdown: string): string {
  // Preserve fenced code blocks and inline code spans before converting \(...\) and \[...\]
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      return segment
        .replace(/\\\[([\s\S]+?)\\\]/g, (_, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
        .replace(/\\\(([^\n]+?)\\\)/g, (_, inner: string) => `$${inner.trim()}$`);
    })
    .join('');
}

export function aiMarkdownToHtml(markdown: string): string {
  if (!markdown) return '';
  const normalized = normalizeAiLatexDelimiters(markdown);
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

export function cleanPastedText(text: string): string {
  if (!text) return '';
  return text
    // Strip any raw <meta ...> tags if pasted as text
    .replace(/<meta\b[^>]*>/gi, '')
    // Remove spaces inside double-bracket wiki/meta references: [[ Foo ]] -> [[Foo]]
    .replace(/\[\[\s*([^\]]+?)\s*\]\]/g, (_, inner: string) => `[[${inner.trim()}]]`)
    // Remove spaces inside single-bracket citation/meta refs: [ 1 ] or [ ref ] -> [1] / [ref]
    .replace(/\[\s+([^\]]+?)\s+\]/g, (_, inner: string) => `[${inner.trim()}]`)
    // Remove space after # or @ in inline pasted tag/mention meta references, never at start of a line (headings)
    .replace(/([^\s\n#])([ \t]+)([#@])[ \t]+([A-Za-z0-9_-]+)/g, '$1$2$3$4')
    // Convert ChatGPT/Gemini LaTeX delimiters \(...\) and \[...\] to $...$ and $$...$$
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
    .replace(/\\\(([^\n]+?)\\\)/g, (_, inner: string) => `$${inner.trim()}$`)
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

export function cleanPastedHtml(html: string, stripAllStyles = true): string {
  if (!html) return '';
  return html
    .replace(/<head\b[\s\S]*?<\/head>/gi, '')
    .replace(/<\/?(?:html|body)\b[^>]*>/gi, '')
    .replace(/<!--(?:Start|End)Fragment-->/gi, '')
    .replace(/<meta\b[^>]*>/gi, '')
    // Remove foreign inline spacing/font/color styles from pasted rich HTML
    .replace(/\sstyle="([^"]*)"/gi, (_, styles: string) => {
      const pattern = stripAllStyles
        ? /(?:margin|padding|text-indent|text-align|line-height|font-family|font-size|color|background-color)[^;"]*;?/gi
        : /(?:margin|padding|text-indent|line-height|font-family:\s*[^;"]*Google Sans[^;"]*|color:\s*rgb\(31,\s*31,\s*31\))[^;"]*;?/gi;
      const cleaned = styles.replace(pattern, '').trim();
      return cleaned ? ` style="${cleaned}"` : '';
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
  const file = markdownProcessor.processSync(markdown);
  return String(file)
    .replace(/<(ul|ol)>\s+/g, '<$1>')
    .replace(/\s+<\/(ul|ol)>/g, '</$1>')
    .replace(/<\/li>\s+<li>/g, '</li><li>');
}

export function htmlToMarkdown(html: string): string {
  if (!html) return '';
  return turndownService.turndown(html).trim();
}
