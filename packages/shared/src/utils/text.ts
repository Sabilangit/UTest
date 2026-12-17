export interface CopyableToken {
  type: 'text' | 'copy';
  value: string;
}

/**
 * Splits inline backtick spans (`value`) into copyable chip tokens.
 */
export function parseCopyableTokens(text: string): CopyableToken[] {
  if (!text) return [];
  const tokens: CopyableToken[] = [];
  const regex = /`([^`\r\n]+)`/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    if (match[1].length > 0) {
      tokens.push({ type: 'copy', value: match[1] });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}

export interface RichInlineToken {
  type: 'text' | 'bold' | 'copy';
  value: string;
}

export interface RichInstructionBlock {
  kind: 'paragraph' | 'bullet';
  marker?: string;
  tokens: RichInlineToken[];
}

/**
 * Splits inline backtick (`copy`) and double-asterisk (**bold**) spans into tokens.
 */
export function parseRichInline(text: string): RichInlineToken[] {
  if (!text) return [];
  const tokens: RichInlineToken[] = [];
  const regex = /`([^`\r\n]+)`|\*\*([^*\r\n]+)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined && match[1].length > 0) {
      tokens.push({ type: 'copy', value: match[1] });
    } else if (match[2] !== undefined && match[2].length > 0) {
      tokens.push({ type: 'bold', value: match[2] });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Parses lines into paragraphs and bullet/numbered items with rich inline tokens.
 */
export function parseRichInstruction(text: string): RichInstructionBlock[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const blocks: RichInstructionBlock[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const numbered = /^(\d+\.)\s+(.+)$/.exec(trimmed);
    if (numbered) {
      blocks.push({
        kind: 'bullet',
        marker: numbered[1],
        tokens: parseRichInline(numbered[2]),
      });
      continue;
    }

    const unordered = /^[-•*]\s+(.+)$/.exec(trimmed);
    if (unordered) {
      blocks.push({
        kind: 'bullet',
        tokens: parseRichInline(unordered[1]),
      });
      continue;
    }

    blocks.push({
      kind: 'paragraph',
      tokens: parseRichInline(trimmed),
    });
  }

  return blocks;
}

/**
 * Counts readable words after stripping markdown markers and bullet prefixes.
 */
export function countWords(text: string): number {
  if (!text) return 0;
  const cleaned = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-•*]|\d+\.)\s+/, ''))
    .join(' ')
    .replace(/\*\*([^*\r\n]+)\*\*/g, '$1')
    .replace(/`/g, '')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}
