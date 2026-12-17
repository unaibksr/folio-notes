// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  SmartDecorations,
  type SmartDecorationsOptions,
} from '../src/editor/extensions/SmartDecorations';

function createTestEditor(
  content: string,
  options?: Partial<SmartDecorationsOptions>
): Editor {
  const element = document.createElement('div');
  document.body.appendChild(element);
  return new Editor({
    element,
    extensions: [
      StarterKit,
      SmartDecorations.configure(options),
    ],
    content,
  });
}

describe('SmartDecorations extension', () => {
  const editors: Editor[] = [];

  afterEach(() => {
    while (editors.length > 0) {
      const ed = editors.pop();
      ed?.destroy();
    }
    document.body.innerHTML = '';
  });

  it('consistently applies folio-colon-label to leading labels, standalone labels, single-letter labels, and formatted labels', () => {
    const editor = createTestEditor(
      [
        '<p>Note: First item</p>',
        '<p>Summary:</p>',
        '<p>Q: What is mitosis?</p>',
        '<p><strong>Tip</strong>: Check the formula</p>',
      ].join('')
    );
    editors.push(editor);

    const labelsByParagraph = Array.from(
      editor.view.dom.querySelectorAll('p')
    ).map((p) =>
      Array.from(p.querySelectorAll('.folio-colon-label'))
        .map((el) => el.textContent)
        .join('')
    );

    expect(labelsByParagraph).toEqual(['Note:', 'Summary:', 'Q:', 'Tip:']);
  });

  it('applies folio-colon-sentence to longer sentences ending with a colon and skips URLs', () => {
    const editor = createTestEditor(
      [
        '<p>Here are the main points to remember for the exam:</p>',
        '<p>https:</p>',
      ].join('')
    );
    editors.push(editor);

    const sentences = editor.view.dom.querySelectorAll('.folio-colon-sentence');
    expect(sentences).toHaveLength(1);
    expect(sentences[0].textContent).toContain('Here are the main points');
    expect(editor.view.dom.querySelectorAll('.folio-colon-label')).toHaveLength(0);
  });

  it('highlights inline quotes outside code and detects RTL paragraphs', () => {
    const editor = createTestEditor(
      [
        '<p>She said "hello world" today.</p>',
        '<p><code>"not highlighted"</code></p>',
        '<p>یہ اردو متن ہے</p>',
      ].join('')
    );
    editors.push(editor);

    const quotes = Array.from(
      editor.view.dom.querySelectorAll('.folio-inline-quote')
    ).map((el) => el.textContent);
    expect(quotes).toEqual(['"hello world"']);

    const rtl = editor.view.dom.querySelectorAll('.folio-rtl[dir="rtl"]');
    expect(rtl).toHaveLength(1);
    expect(rtl[0].textContent).toBe('یہ اردو متن ہے');
  });

  it('respects highlightColons and highlightQuotes options when disabled', () => {
    const editor = createTestEditor(
      '<p>Note: She said "hello world" today.</p>',
      { highlightColons: false, highlightQuotes: false }
    );
    editors.push(editor);

    expect(editor.view.dom.querySelectorAll('.folio-colon-label')).toHaveLength(0);
    expect(editor.view.dom.querySelectorAll('.folio-inline-quote')).toHaveLength(0);
  });
});
