export type SmartChunkOptions = {
  chunkSize?: number;
  overlap?: number;
};

const DEFAULT_CHUNK_SIZE = 1000;
const DEFAULT_OVERLAP = 200;

function findPreferredBreakEnd(text: string, start: number, maxEnd: number, minEnd: number): number {
  const window = text.slice(start, maxEnd);

  // 1. Prefer paragraph breaks (\n\n)
  const paragraphIdx = window.lastIndexOf("\n\n");
  if (paragraphIdx >= 0 && start + paragraphIdx + 2 >= minEnd) {
    return start + paragraphIdx + 2;
  }

  // 2. Prefer single line breaks
  const newlineIdx = window.lastIndexOf("\n");
  if (newlineIdx >= 0 && start + newlineIdx + 1 >= minEnd) {
    return start + newlineIdx + 1;
  }

  // 3. Prefer sentence endings (. ? !) followed by whitespace
  const sentenceMatch = [...window.matchAll(/[.!?](?=\s)/g)];
  if (sentenceMatch.length > 0) {
    const last = sentenceMatch[sentenceMatch.length - 1];
    const candidate = start + (last.index ?? 0) + 1;
    if (candidate >= minEnd) return candidate;
  }

  // 4. Fall back to the last word boundary
  const spaceIdx = window.lastIndexOf(" ");
  if (spaceIdx >= 0 && start + spaceIdx >= minEnd) {
    return start + spaceIdx;
  }

  return maxEnd;
}

function alignOverlapStart(text: string, rawStart: number, end: number, previousStart: number): number {
  if (rawStart <= previousStart) {
    return Math.min(end, previousStart + 1);
  }
  const searchLimit = Math.min(end, rawStart + 120);
  const window = text.slice(rawStart, searchLimit);
  // If rawStart lands in the middle of a word, advance to the start of the next word.
  const prevChar = rawStart > 0 ? text[rawStart - 1] : " ";
  const currChar = text[rawStart] ?? " ";
  if (!/\s/.test(prevChar) && !/\s/.test(currChar)) {
    const nextSpace = window.search(/\s/);
    if (nextSpace >= 0) {
      let aligned = rawStart + nextSpace;
      while (aligned < end && /\s/.test(text[aligned])) aligned += 1;
      if (aligned < end && aligned > previousStart) {
        return aligned;
      }
    }
  }
  while (rawStart < end && /\s/.test(text[rawStart])) rawStart += 1;
  return rawStart > previousStart && rawStart < end ? rawStart : Math.min(end, previousStart + 1);
}

/**
 * Splits extracted document text into overlapping chunks while respecting
 * paragraph, line, sentence, and word boundaries so citations stay readable.
 */
export function createSmartChunks(text: string, options: SmartChunkOptions = {}): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const chunkSize = Math.max(100, options.chunkSize ?? DEFAULT_CHUNK_SIZE);
  const overlap = Math.max(0, Math.min(options.overlap ?? DEFAULT_OVERLAP, Math.floor(chunkSize / 2)));
  const minEndOffset = Math.floor(chunkSize * 0.45);
  const chunks: string[] = [];

  let start = 0;
  while (start < normalized.length) {
    const maxEnd = Math.min(start + chunkSize, normalized.length);
    const end =
      maxEnd >= normalized.length
        ? normalized.length
        : findPreferredBreakEnd(normalized, start, maxEnd, Math.min(normalized.length, start + minEndOffset));

    const chunk = normalized.slice(start, end).trim();
    if (chunk) {
      chunks.push(chunk);
    }

    if (end >= normalized.length) {
      break;
    }

    const rawNextStart = Math.max(start + 1, end - overlap);
    start = alignOverlapStart(normalized, rawNextStart, end, start);
  }

  return chunks;
}
