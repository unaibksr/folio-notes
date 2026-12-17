import { containsRtlScript } from './text';

const URDU_SPECIFIC_REGEX = /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06CC\u06D2]/;

export function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\$\$([\s\S]+?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*(?:[-*+•◦▪]|\d+\.)[ \t]+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function stopSpeech(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore speech synthesis errors in restricted environments
  }
}

export function speakText(
  rawText: string,
  callbacks?: {
    onEnd?: () => void;
    onError?: (message: string) => void;
  }
): boolean {
  if (!isSpeechSynthesisSupported()) {
    callbacks?.onError?.('Read aloud is not supported in this browser.');
    return false;
  }

  const cleanText = stripMarkdownForSpeech(rawText);
  if (!cleanText) {
    callbacks?.onError?.('Nothing to read aloud.');
    return false;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(cleanText);
    if (containsRtlScript(cleanText)) {
      utterance.lang = URDU_SPECIFIC_REGEX.test(cleanText) ? 'ur-PK' : 'ar-SA';
    } else {
      utterance.lang = 'en-US';
    }

    utterance.onend = () => {
      callbacks?.onEnd?.();
    };
    utterance.onerror = (event) => {
      if (event.error === 'canceled' || event.error === 'interrupted') {
        callbacks?.onEnd?.();
        return;
      }
      callbacks?.onError?.('Could not play speech audio in this browser.');
    };

    synth.speak(utterance);
    return true;
  } catch {
    callbacks?.onError?.('Could not play speech audio in this browser.');
    return false;
  }
}
