const ENTITY_MAP: Record<string, string> = {
  '&nbsp;': ' ',
  '&#160;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

export function stripHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<span\b[^>]*data-type="math-inline"[^>]*>\s*\$([^$]*)\$\s*<\/span>/gi, '$1')
    .replace(/<div\b[^>]*data-type="math-block"[^>]*>\s*\$\$([\s\S]*?)\$\$\s*<\/div>/gi, ' $1 ')
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/blockquote)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:nbsp|#160|amp|lt|gt|quot|#39);/gi, (m) => ENTITY_MAP[m.toLowerCase()] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeWordCountAndReadingTime(
  htmlOrText: string,
  isPlainText = false
): {
  wordCount: number;
  readingTime: number;
} {
  const plain = isPlainText ? htmlOrText.trim() : stripHtml(htmlOrText);
  if (!plain) {
    return { wordCount: 0, readingTime: 0 };
  }
  const words = plain.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const readingTime = Math.max(1, Math.ceil(wordCount / 200));
  return { wordCount, readingTime };
}

// Detects Arabic, Urdu, Persian, and extended RTL Unicode blocks
const RTL_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function containsRtlScript(text: string): boolean {
  return RTL_REGEX.test(text);
}

export function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export const ARCHIVE_RETENTION_DAYS = 7;
export const ARCHIVE_RETENTION_MS = ARCHIVE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function formatArchiveRemaining(deletedAt: number, now = Date.now()): string {
  const remainingMs = deletedAt + ARCHIVE_RETENTION_MS - now;
  if (remainingMs <= 0) return 'Expiring soon';
  const hourMs = 60 * 60 * 1000;
  const dayMs = 24 * hourMs;
  if (remainingMs < dayMs) {
    const hours = Math.max(1, Math.ceil(remainingMs / hourMs));
    return `${hours}h left`;
  }
  const days = Math.ceil(remainingMs / dayMs);
  return `${days}d left`;
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
