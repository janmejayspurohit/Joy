/** Follows whether an element can be seen, for drawings that rest while the sidebar hides. */
export function watchSight(element: Element): { seen: () => boolean; stop: () => void } {
  let seen = true;
  const observer = new IntersectionObserver(function changed(entries) { seen = entries.at(-1)?.isIntersecting ?? seen; });
  observer.observe(element);
  return { seen: () => seen, stop: () => observer.disconnect() };
}
