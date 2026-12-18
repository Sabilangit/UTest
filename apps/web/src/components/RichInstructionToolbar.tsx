import type { RefObject } from 'react';
import { Bold, Copy, List } from 'lucide-react';

interface RichInstructionToolbarProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
}

export function RichInstructionToolbar({
  textareaRef,
  value,
  onChange,
}: RichInstructionToolbarProps) {
  const applyWrap = (prefix: string, suffix: string, fallback: string) => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const selected = value.slice(start, end);
    const inner = selected || fallback;
    const next = value.slice(0, start) + prefix + inner + suffix + value.slice(end);
    onChange(next);

    const selStart = start + prefix.length;
    const selEnd = selStart + inner.length;
    window.requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(selStart, selEnd);
    });
  };

  const applyBullet = () => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    if (start !== end) {
      const selected = value.slice(start, end);
      const bulleted = selected
        .split(/\r?\n/)
        .map((line) => (line.trim() ? (line.trim().startsWith('- ') ? line : `- ${line.trim()}`) : line))
        .join('\n');
      const next = value.slice(0, start) + bulleted + value.slice(end);
      onChange(next);
      window.requestAnimationFrame(() => {
        if (!textareaRef.current) return;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(start, start + bulleted.length);
      });
      return;
    }

    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const needsPrefix = !value.slice(lineStart, start).trimStart().startsWith('- ');
    const insert = needsPrefix ? '- ' : '';
    const next = value.slice(0, lineStart) + insert + value.slice(lineStart);
    const cursor = start + insert.length;
    onChange(next);
    window.requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <div className="inline-flex items-center gap-1" role="toolbar" aria-label="Format instruksi">
      <button
        type="button"
        onClick={() => applyWrap('**', '**', 'tebal')}
        title="Tebal (**teks**)"
        aria-label="Tebal"
        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill-secondary cursor-pointer utest-pressable"
      >
        <Bold className="w-3 h-3" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={applyBullet}
        title="Daftar poin (- item)"
        aria-label="Daftar poin"
        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill-secondary cursor-pointer utest-pressable"
      >
        <List className="w-3 h-3" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => applyWrap('`', '`', 'teks salin')}
        title="Chip salin 1-klik (`teks`)"
        aria-label="Chip salin"
        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill-secondary cursor-pointer utest-pressable"
      >
        <Copy className="w-3 h-3" aria-hidden="true" />
        <span>Chip</span>
      </button>
    </div>
  );
}
