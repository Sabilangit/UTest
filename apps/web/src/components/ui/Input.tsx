import {
  forwardRef,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

type ControlSize = 'sm' | 'md';

const INPUT_SIZE: Record<ControlSize, string> = {
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-3.5 py-2.5 text-base sm:text-sm',
};

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
  controlSize?: ControlSize;
  variant?: 'default' | 'filled';
}

export function Input({
  mono = false,
  controlSize = 'md',
  variant = 'default',
  className = '',
  ...rest
}: InputProps) {
  return (
    <input
      className={[
        'w-full rounded-[var(--radius-control)] text-ios-ink placeholder:text-ios-secondary transition-[border-color,background-color,box-shadow] duration-150 focus:outline-none disabled:bg-ios-fill-secondary disabled:text-ios-secondary',
        variant === 'filled'
          ? 'bg-ios-fill border border-transparent focus:bg-ios-surface focus:border-ios-sep-strong'
          : 'bg-ios-surface border border-ios-sep focus:border-ios-ink',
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

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { mono = false, controlSize = 'sm', className = '', ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={[
        'w-full border border-ios-sep rounded-[var(--radius-control)] bg-ios-surface text-ios-ink placeholder:text-ios-secondary transition-[border-color,background-color,box-shadow] duration-150 focus:outline-none focus:border-ios-ink disabled:bg-ios-fill-secondary disabled:text-ios-secondary',
        INPUT_SIZE[controlSize],
        mono ? 'font-mono' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  );
});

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
        'utest-select border border-ios-sep rounded-[var(--radius-control)] bg-ios-surface text-ios-ink transition-[border-color,background-color] duration-150 focus:outline-none focus:border-ios-ink disabled:bg-ios-fill-secondary disabled:text-ios-secondary cursor-pointer',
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
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer disabled:opacity-50 ${
        checked
          ? 'bg-ios-primary border-transparent'
          : 'bg-ios-fill border-ios-sep'
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-5 w-5 rounded-full shadow-xs transition-transform duration-200 ease-[var(--ease-in-out)] ${
          checked
            ? 'translate-x-[21px] bg-ios-primary-fg'
            : 'translate-x-[1px] bg-white dark:bg-zinc-200'
        }`}
      />
    </button>
  );
}
