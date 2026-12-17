import type {
  InputHTMLAttributes,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

type ControlSize = 'sm' | 'md';

const INPUT_SIZE: Record<ControlSize, string> = {
  sm: 'px-2.5 py-1.5 text-xs',
  md: 'px-3 py-2 text-base sm:text-sm',
};

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
  controlSize?: ControlSize;
}

export function Input({
  mono = false,
  controlSize = 'md',
  className = '',
  ...rest
}: InputProps) {
  return (
    <input
      className={[
        'w-full border border-zinc-200 rounded-md bg-white text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 disabled:bg-zinc-50 disabled:text-zinc-500',
        INPUT_SIZE[controlSize],
        mono ? 'font-mono' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  mono?: boolean;
  controlSize?: ControlSize;
}

export function Textarea({
  mono = false,
  controlSize = 'sm',
  className = '',
  ...rest
}: TextareaProps) {
  return (
    <textarea
      className={[
        'w-full border border-zinc-200 rounded-md bg-white text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 disabled:bg-zinc-50 disabled:text-zinc-500',
        INPUT_SIZE[controlSize],
        mono ? 'font-mono' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  controlSize?: ControlSize;
}

export function Select({
  controlSize = 'sm',
  className = '',
  children,
  ...rest
}: SelectProps) {
  return (
    <select
      className={[
        'utest-select border border-zinc-200 rounded-md bg-white text-zinc-800 focus:outline-none focus:border-zinc-900 disabled:bg-zinc-50 disabled:text-zinc-500 cursor-pointer',
        INPUT_SIZE[controlSize],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </select>
  );
}

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  id?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

export function Switch({
  checked,
  onCheckedChange,
  id,
  ariaLabel,
  disabled = false,
}: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
        checked ? 'bg-zinc-900 border-zinc-900' : 'bg-zinc-200 border-zinc-200'
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}
