import { HelpCircle } from 'lucide-react';

export function TooltipIcon({ text }: { text: string }) {
  return (
    <span className="relative inline-flex items-center group ml-1 align-middle">
      <HelpCircle className="w-3.5 h-3.5 text-zinc-400 hover:text-zinc-600 cursor-help" />
      <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 w-52 px-2.5 py-1.5 rounded-md bg-zinc-900 text-white text-[11px] leading-snug z-30">
        {text}
      </span>
    </span>
  );
}
