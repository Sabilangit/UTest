const DYNAMIC_ID_PREFIX = /^(radix|headlessui|mui|react-aria|chakra|mantine|floating-ui|rc_select|el-id)-/i;
const UUID_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;
const LONG_HASH_ID = /^[a-z0-9_-]*[a-f0-9]{8,}$/i;

const UTILITY_CLASS_PREFIXES = [
  'bg-',
  'text-',
  'border-',
  'ring-',
  'outline-',
  'shadow-',
  'rounded',
  'p-',
  'px-',
  'py-',
  'pt-',
  'pr-',
  'pb-',
  'pl-',
  'm-',
  'mx-',
  'my-',
  'mt-',
  'mr-',
  'mb-',
  'ml-',
  'w-',
  'h-',
  'min-',
  'max-',
  'size-',
  'flex',
  'inline',
  'grid',
  'block',
  'hidden',
  'gap-',
  'space-',
  'items-',
  'justify-',
  'self-',
  'place-',
  'col-',
  'row-',
  'top-',
  'right-',
  'bottom-',
  'left-',
  'inset-',
  'z-',
  'overflow-',
  'opacity-',
  'transition',
  'duration-',
  'ease-',
  'animate-',
  'scale-',
  'rotate-',
  'translate-',
  'cursor-',
  'select-',
  'pointer-',
  'font-',
  'leading-',
  'tracking-',
  'whitespace-',
  'truncate',
  'break-',
  'sr-only',
  'relative',
  'absolute',
  'fixed',
  'sticky',
  'static',
  'group',
  'peer',
];

function escapeAttr(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function isUnique(selector: string): boolean {
  try {
    return document.querySelectorAll(selector).length === 1;
  } catch {
    return false;
  }
}

function isDynamicId(id: string): boolean {
  if (!id) return true;
  if (id.startsWith(':') || id.includes(':r')) return true;
  if (DYNAMIC_ID_PREFIX.test(id) || UUID_PREFIX.test(id)) return true;
  if (/\d{5,}$/.test(id)) return true;
  if (/\d/.test(id) && LONG_HASH_ID.test(id) && id.length >= 12) return true;
  return false;
}

function isUtilityClass(cls: string): boolean {
  if (!cls || cls.startsWith('utest-')) return true;
  if (cls.includes(':') || cls.includes('[') || cls.includes(']')) return true;
  return UTILITY_CLASS_PREFIXES.some((prefix) => cls === prefix || cls.startsWith(prefix));
}

export function generateStableSelector(el: Element): string {
  for (const attr of ['data-testid', 'data-cy', 'data-test'] as const) {
    const val = el.getAttribute(attr);
    if (val) {
      const sel = `[${attr}="${escapeAttr(val)}"]`;
      if (isUnique(sel)) return sel;
    }
  }

  if (el.id && !isDynamicId(el.id)) {
    const sel = `#${CSS.escape(el.id)}`;
    if (isUnique(sel)) return sel;
  }

  const tag = el.tagName.toLowerCase();
  const name = el.getAttribute('name');
  if (name) {
    const sel = `${tag}[name="${escapeAttr(name)}"]`;
    if (isUnique(sel)) return sel;
  }

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel) {
    const sel = `${tag}[aria-label="${escapeAttr(ariaLabel)}"]`;
    if (isUnique(sel)) return sel;
  }

  if (tag === 'a') {
    const href = el.getAttribute('href');
    if (href && !href.startsWith('javascript:') && href.length <= 120) {
      const sel = `a[href="${escapeAttr(href)}"]`;
      if (isUnique(sel)) return sel;
    }
  }

  if (tag === 'input' || tag === 'textarea') {
    const placeholder = el.getAttribute('placeholder');
    if (placeholder) {
      const sel = `${tag}[placeholder="${escapeAttr(placeholder)}"]`;
      if (isUnique(sel)) return sel;
    }
  }

  const semanticClasses = Array.from(el.classList).filter((c) => !isUtilityClass(c));
  if (semanticClasses.length >= 1 && semanticClasses.length <= 3) {
    const classSel = `${tag}.${semanticClasses.map((c) => CSS.escape(c)).join('.')}`;
    if (isUnique(classSel)) return classSel;
  }

  const parts: string[] = [];
  let current: Element | null = el;
  while (current && current !== document.documentElement && parts.length < 4) {
    let part = current.tagName.toLowerCase();
    const curTestId = current.getAttribute('data-testid');
    if (curTestId) {
      const anchor = `[data-testid="${escapeAttr(curTestId)}"]`;
      if (isUnique(anchor)) {
        parts.unshift(anchor);
        break;
      }
    }
    if (current.id && !isDynamicId(current.id)) {
      part = `#${CSS.escape(current.id)}`;
      parts.unshift(part);
      break;
    }
    const parent: Element | null = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(
        (c: Element) => c.tagName === current!.tagName,
      );
      if (siblings.length > 1) {
        const idx = siblings.indexOf(current) + 1;
        part += `:nth-of-type(${idx})`;
      }
    }
    parts.unshift(part);
    current = parent;
  }

  return parts.join(' > ');
}
