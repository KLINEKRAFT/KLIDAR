// augmented-ui (BSD-2-Clause, propjockey) draws the chamfered frames and their borders.
export const AUG = 'tl-clip br-clip border';

export function frame<T extends HTMLElement>(node: T): T {
  node.setAttribute('data-augmented-ui', AUG);
  return node;
}

// One corner-to-corner draw of the border, then back to the resting hairline.
export function drawOnce(node: HTMLElement, ms = 1100): Promise<void> {
  node.classList.remove('draw');
  void node.offsetWidth;
  node.classList.add('draw');
  return new Promise(resolve => setTimeout(() => { node.classList.remove('draw'); resolve(); }, ms));
}
