import { beforeAll, describe, expect, it } from 'vitest';
import { loadKatex } from '../src/utils/katexLoader';
import {
  aiMarkdownToHtml,
  cleanPastedText,
  groupMarkdownParagraphs,
  htmlToMarkdown,
  looksLikeMarkdown,
  markdownToHtml,
  sanitizeLinkUrl,
  unwrapSingleParagraphHtml,
} from '../src/utils/markdown';

describe('markdown & sanitization utilities', () => {
  beforeAll(async () => {
    await loadKatex();
  });
  it('sanitizes unsafe raw HTML and javascript: links in AI markdown output', () => {
    const malicious = [
      '# Study Summary',
      '<img src=x onerror="alert(1)" />',
      '<script>window.pwned = true;</script>',
      '[Click me](javascript:alert(1))',
      '[Safe](https://example.com)',
    ].join('\n\n');

    const html = aiMarkdownToHtml(malicious);
    expect(html).toContain('<h1>Study Summary</h1>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('validates and normalizes link URLs safely via sanitizeLinkUrl', () => {
    expect(sanitizeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeLinkUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeLinkUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeLinkUrl('   ')).toBeNull();
    expect(sanitizeLinkUrl('https://supabase.com/docs')).toBe(
      'https://supabase.com/docs'
    );
    expect(sanitizeLinkUrl('mailto:teacher@example.com')).toBe(
      'mailto:teacher@example.com'
    );
    expect(sanitizeLinkUrl('example.com/lecture-1')).toBe(
      'https://example.com/lecture-1'
    );
  });

  it('normalizes LaTeX delimiters while unwrapping plain numbers like $5$', () => {
    const md = 'The result of \\(E = mc^2\\) with $5$ apples is:\n\\[\\frac{a}{b}\\]';
    const html = aiMarkdownToHtml(md);
    expect(html).toContain('katex');
    expect(html).toContain('with 5 apples');
  });

  it('converts GFM checklists to TipTap taskList HTML and round-trips to Markdown', () => {
    const md = '- [x] Review chapter 1\n- [ ] Solve practice quiz';
    const html = markdownToHtml(md);
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-type="taskItem"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('data-checked="false"');

    const exported = htmlToMarkdown(html);
    expect(exported).toContain('- [x] Review chapter 1');
    expect(exported).toContain('- [ ] Solve practice quiz');
  });

  it('cleans pasted text meta-brackets and detects Markdown patterns', () => {
    const dirty = 'See [[ Topic A ]] and [ 1 ] at https://example.com / notes';
    const cleaned = cleanPastedText(dirty);
    expect(cleaned).toBe('See [[Topic A]] and [1] at https://example.com/notes');
    expect(looksLikeMarkdown('## Lecture Heading\n- Point 1')).toBe(true);
    expect(looksLikeMarkdown('Just a normal sentence without formatting.')).toBe(
      false
    );
  });

  it('groups multi-paragraph markdown blocks (tables, lists, fences, math) while leaving plain prose untouched', () => {
    const chunks = groupMarkdownParagraphs([
      { from: 0, to: 20, text: 'Plain intro sentence.' },
      { from: 20, to: 40, text: '## Section Title' },
      { from: 40, to: 55, text: '- First item' },
      { from: 55, to: 70, text: '- Second item' },
      { from: 70, to: 90, text: '| Col A | Col B |' },
      { from: 90, to: 110, text: '| --- | --- |' },
      { from: 110, to: 130, text: '| 1 | 2 |' },
      { from: 130, to: 140, text: '```ts' },
      { from: 140, to: 160, text: 'const x = 1;' },
      { from: 160, to: 170, text: '```' },
      { from: 170, to: 175, text: '$$' },
      { from: 175, to: 190, text: 'E = mc^2' },
      { from: 190, to: 195, text: '$$' },
      { from: 195, to: 215, text: 'Plain outro sentence.' },
    ]);

    expect(chunks).toHaveLength(5);
    expect(chunks[0]).toMatchObject({ from: 20, to: 40 });
    expect(chunks[0].html).toContain('<h2>Section Title</h2>');

    expect(chunks[1]).toMatchObject({ from: 40, to: 70 });
    expect(chunks[1].html).toContain('<ul><li>First item</li><li>Second item</li></ul>');

    expect(chunks[2]).toMatchObject({ from: 70, to: 130 });
    expect(chunks[2].html).toContain('<table>');
    expect(chunks[2].html).toContain('<th>Col A</th>');

    expect(chunks[3]).toMatchObject({ from: 130, to: 170 });
    expect(chunks[3].html).toContain('<pre><code class="language-ts">const x = 1;');

    expect(chunks[4]).toMatchObject({ from: 170, to: 195 });
    expect(chunks[4].html).toContain('katex-display');
  });

  it('unwraps single-paragraph inline markdown HTML without stripping multi-paragraph HTML', () => {
    expect(unwrapSingleParagraphHtml('<p><strong>bold</strong></p>')).toBe(
      '<strong>bold</strong>'
    );
    expect(unwrapSingleParagraphHtml('<p>One</p><p>Two</p>')).toBe(
      '<p>One</p><p>Two</p>'
    );
  });

  it('normalizes Unicode bullets in AI markdown into proper HTML lists', () => {
    const aiReply = [
      'Here are the key points:',
      '• **First point**: Simple explanation',
      '• **Second point**: Another detail',
      '  ◦ Nested detail',
    ].join('\n');

    const html = aiMarkdownToHtml(aiReply);
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>');
    expect(html).toContain('<strong>First point</strong>');
    expect(html).not.toContain('•');
  });
});
