/** Where a list opens: under its box, or over it where there's more room above, and never past the window's edge. */
export function popAt(box: HTMLElement | undefined, max = 320): string {
  if (!box) return "";
  const r = box.getBoundingClientRect();
  const below = window.innerHeight - r.bottom - 8;
  const above = r.top - 8;
  const up = below < Math.min(max, 200) && above > below;
  const h = Math.min(max, up ? above : below);
  return `position: fixed; left: ${Math.round(r.left)}px; min-width: ${Math.round(r.width)}px; max-height: ${Math.round(h)}px; ${up ? `bottom: ${Math.round(window.innerHeight - r.top + 2)}px` : `top: ${Math.round(r.bottom + 2)}px`}`;
}

export function keepIn(node: HTMLElement) {
  const fit = () => {
    const r = node.getBoundingClientRect();
    const over = r.right - (window.innerWidth - 8);
    if (over > 0) node.style.left = `${Math.max(8, Math.round(r.left - over))}px`;
  };
  requestAnimationFrame(fit);
  return { update: () => requestAnimationFrame(fit) };
}
/** Drawn on the page itself, so no panel's edge cuts it off. */
export function portal(node: HTMLElement) {
  document.body.appendChild(node);
  return { destroy: () => node.remove() };
}
