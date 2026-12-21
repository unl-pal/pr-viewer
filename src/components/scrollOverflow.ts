/**
 * Returns true when the element's content is clipped in either direction,
 * meaning keyboard-only users cannot reach the clipped content unless the
 * scroll container itself is focusable.
 */
export function scrollableOverflows(element: {
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
}): boolean {
  return (
    element.scrollWidth > element.clientWidth + 1 ||
    element.scrollHeight > element.clientHeight + 1
  );
}
