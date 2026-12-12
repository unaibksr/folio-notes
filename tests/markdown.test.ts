import { describe, expect, it } from 'vitest';
import {
  aiMarkdownToHtml,
  cleanPastedText,
  htmlToMarkdown,
  looksLikeMarkdown,
  markdownToHtml,
  sanitizeLinkUrl,
} from '../src/utils/markdown';

describe('markdown & sanitization utilities', () => {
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
});
