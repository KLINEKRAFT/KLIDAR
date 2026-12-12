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
