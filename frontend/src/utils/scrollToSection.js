/**
 * Smoothly scrolls to a DOM element matching selector or hash, accounting for the fixed navbar offset.
 * Uses active Lenis instance when available and falls back to native smooth scrolling.
 * @param {string} hashOrSelector
 * @returns {boolean} True if target element was found and scrolled to.
 */
export function scrollToSection(hashOrSelector) {
  if (!hashOrSelector || typeof document === "undefined") return false;
  const selector = hashOrSelector.startsWith("#") ? hashOrSelector : `#${hashOrSelector}`;
  let target;
  try {
    target = document.querySelector(selector);
  } catch {
    return false;
  }
  if (!target) return false;

  if (window.__lenis) {
    window.__lenis.scrollTo(target, { offset: -80 });
  } else {
    const top = target.getBoundingClientRect().top + window.scrollY - 80;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }
  return true;
}
