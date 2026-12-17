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

export interface ParsedThankYouMessage {
  body: string;
  ctaLabel: string | null;
  ctaUrl: string | null;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Parses an optional trailing markdown CTA link line (`[Label](https://...)`)
 * from `thankYouMessage` while keeping non-http(s) links inert.
 */
export function parseThankYouMessage(raw: string): ParsedThankYouMessage {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { body: '', ctaLabel: null, ctaUrl: null };
  }

  const lines = trimmed.split(/\r?\n/);
  const lastLine = lines[lines.length - 1]?.trim() ?? '';
  const match = /^\[([^\]\r\n]+)\]\(([^)\s]+)\)$/.exec(lastLine);
  if (match && isSafeHttpUrl(match[2])) {
    const body = lines.slice(0, -1).join('\n').trim();
    return {
      body,
      ctaLabel: match[1].trim(),
      ctaUrl: match[2].trim(),
    };
  }

  return { body: trimmed, ctaLabel: null, ctaUrl: null };
}

/**
 * Serializes body text and optional CTA link into `thankYouMessage` without schema changes.
 */
export function formatThankYouMessage(body: string, ctaLabel: string, ctaUrl: string): string {
  const cleanBody = body.trim();
  const cleanLabel = ctaLabel.replace(/[\[\]\r\n]/g, '').trim();
  const cleanUrl = ctaUrl.trim();
  if (cleanLabel && cleanUrl && isSafeHttpUrl(cleanUrl)) {
    return cleanBody ? `${cleanBody}\n\n[${cleanLabel}](${cleanUrl})` : `[${cleanLabel}](${cleanUrl})`;
  }
  return cleanBody;
}

export const SUS_NEGATIVE_HIGHLIGHT_WORDS = [
  'rumit untuk digunakan',
  'membutuhkan bantuan',
  'tidak konsisten',
  'membingungkan',
  'membiasakan diri terlebih dahulu',
] as const;

/**
 * Returns true when all 10 SUS answers are filled with the exact same number.
 */
export function isSusStraightLining(answers: (number | null)[]): boolean {
  if (answers.length !== 10) return false;
  const first = answers[0];
  if (first === null) return false;
  return answers.every((ans) => ans === first);
}
