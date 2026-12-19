import type { ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'preview';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'icon';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-ios-primary text-ios-primary-fg hover:bg-ios-primary-hover border border-transparent',
  secondary:
    'border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill-secondary',
  ghost:
    'bg-transparent text-ios-secondary hover:bg-ios-fill-secondary hover:text-ios-ink border border-transparent',
  destructive: 'bg-rose-600 text-white hover:bg-rose-700 border border-rose-600',
  preview:
    'border border-ios-sep bg-ios-surface text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-500/15',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'px-2.5 py-1 text-xs rounded-md',
  sm: 'px-3 py-1.5 text-xs rounded-md',
  md: 'px-3.5 py-2 text-xs sm:text-sm rounded-md',
  icon: 'p-1.5 rounded-md ios-touch-target',
};

export function buttonClasses({
  variant = 'secondary',
  size = 'sm',
  className = '',
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return [
    'inline-flex items-center justify-center gap-1.5 font-medium whitespace-nowrap transition-[background-color,border-color,color,opacity,transform] duration-150 disabled:opacity-60 disabled:cursor-not-allowed utest-pressable',
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    className,
  ]
    .filter(Boolean)
    .join(' ');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'sm',
  loading = false,
  disabled,
  type = 'button',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={buttonClasses({ variant, size, className })}
      {...rest}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}
