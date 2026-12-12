import { describe, expect, it } from 'vitest';
import {
  ARCHIVE_RETENTION_MS,
  computeWordCountAndReadingTime,
  containsRtlScript,
  formatArchiveRemaining,
  stripHtml,
} from '../src/utils/text';

describe('text & metrics utilities', () => {
  it('computes standard 200 WPM reading time without extra doubling', () => {
    expect(computeWordCountAndReadingTime('')).toEqual({
      wordCount: 0,
      readingTime: 0,
    });

    const tenWords = '<p>One two three four five six seven eight nine ten.</p>';
    expect(computeWordCountAndReadingTime(tenWords)).toEqual({
      wordCount: 10,
      readingTime: 1,
    });

    const fourHundredTenWords = Array.from({ length: 410 }, () => 'word').join(
      ' '
    );
    expect(computeWordCountAndReadingTime(fourHundredTenWords, true)).toEqual({
      wordCount: 410,
      readingTime: 3,
    });
  });

  it('strips HTML tags, decodes entities, and preserves inline math latex', () => {
    const html =
      '<h1>Title &amp; Intro</h1><p>Formula <span data-type="math-inline">$x^2$</span>&nbsp;here.</p>';
    expect(stripHtml(html)).toBe('Title & Intro Formula x^2 here.');
  });

  it('detects Urdu and Arabic RTL scripts accurately', () => {
    expect(containsRtlScript('Hello world')).toBe(false);
    expect(containsRtlScript('یہ اردو متن ہے')).toBe(true);
    expect(containsRtlScript('مرحبا بالعالم')).toBe(true);
  });

  it('formats 7-day archive retention remaining time accurately', () => {
    const now = 1_700_000_000_000;
    expect(formatArchiveRemaining(now - 1000, now)).toBe('7d left');
    expect(
      formatArchiveRemaining(now - ARCHIVE_RETENTION_MS + 3 * 3600 * 1000, now)
    ).toBe('3h left');
    expect(formatArchiveRemaining(now - ARCHIVE_RETENTION_MS - 1, now)).toBe(
      'Expiring soon'
    );
  });
});
