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

export function generateStableSelector(el: Element): string {
  const testId = el.getAttribute('data-testid');
  if (testId) {
    const sel = `[data-testid="${escapeAttr(testId)}"]`;
    if (isUnique(sel)) return sel;
  }

  if (el.id) {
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

  const classes = Array.from(el.classList).filter((c) => c && !c.startsWith('utest-'));
  if (classes.length > 0) {
    const classSel = `${tag}.${classes.map((c) => CSS.escape(c)).join('.')}`;
    if (isUnique(classSel)) return classSel;
  }

  const parts: string[] = [];
  let current: Element | null = el;
  while (current && current !== document.documentElement && parts.length < 4) {
    let part = current.tagName.toLowerCase();
    if (current.id) {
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
