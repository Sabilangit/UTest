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
