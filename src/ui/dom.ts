export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; text?: string; attrs?: Record<string, string>; style?: Partial<CSSStyleDeclaration> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) node.setAttribute(k, v);
  if (props.style) Object.assign(node.style, props.style);
  node.append(...children);
  return node;
}

/** Put a control inside a list item. The control keeps its own role (a button stays a button). */
export function listItem<T extends HTMLElement>(child: T): HTMLElement {
  const li = document.createElement('div');
  li.setAttribute('role', 'listitem');
  li.append(child);
  return li;
}

export function tapTarget(b: HTMLElement): HTMLElement {
  b.style.minWidth = '44px';
  b.style.minHeight = '44px';
  return b;
}

const TAB_STOPS = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keep Tab inside a dialog while it is open: it wraps at both ends, and comes back in if focus
 * is somewhere else. Returns a function that lets Tab go again.
 */
export function keepTabInside(box: HTMLElement): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const items = [...box.querySelectorAll<HTMLElement>(TAB_STOPS)].filter((x) => !x.hidden);
    const first = items[0] ?? box, last = items[items.length - 1] ?? box;
    const at = document.activeElement;
    if (!box.contains(at)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && (at === first || at === box)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey, true);
  return () => document.removeEventListener('keydown', onKey, true);
}
