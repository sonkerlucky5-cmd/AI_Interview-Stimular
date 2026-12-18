/**
 * Smoothly scrolls to a DOM element matching selector or hash, accounting for the fixed navbar offset.
 * Uses active Lenis instance when available and falls back to native smooth scrolling.
 */
const HEADER_OFFSET = 80;

function getTargetElement(hashOrSelector) {
  if (!hashOrSelector || typeof document === "undefined") return null;
  const selector = hashOrSelector.startsWith("#") ? hashOrSelector : `#${hashOrSelector}`;
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

function revealUpToTarget(target) {
  if (typeof window === "undefined" || !target) return 0;
  const rect = target.getBoundingClientRect();
  const targetDocTop = Math.max(0, rect.top + window.scrollY);
  const maxDocY = targetDocTop + Math.max(rect.height, window.innerHeight || 900);
  window.dispatchEvent(new CustomEvent("nexa:reveal-sections", { detail: { maxDocY } }));
  return targetDocTop;
}

function performScroll(target, { immediate = false } = {}) {
  const targetDocTop = revealUpToTarget(target);
  const scrollTop = Math.max(0, targetDocTop - HEADER_OFFSET);
  if (window.__lenis) {
    if (typeof window.__lenis.resize === "function") {
      window.__lenis.resize();
    }
    window.__lenis.scrollTo(scrollTop, immediate ? { immediate: true } : undefined);
  } else {
    window.scrollTo({
      top: scrollTop,
      behavior: immediate ? "auto" : "smooth",
    });
  }
}

/**
 * Scroll immediately to an element matching selector/hash and reveal sections above/within it.
 * @param {string} hashOrSelector
 * @param {{ immediate?: boolean }} options
 * @returns {boolean} True if target element was found and scrolled to.
 */
export function scrollToSection(hashOrSelector, options = {}) {
  const target = getTargetElement(hashOrSelector);
  if (!target) return false;
  performScroll(target, options);
  return true;
}

/**
 * Waits for a lazy route target to mount and stabilize across layout frames
 * before scrolling to it and revealing all sections above and within view.
 * Returns a cleanup cancel function.
 */
export function scrollToSectionWhenReady(hashOrSelector, { maxWaitMs = 4000 } = {}) {
  if (!hashOrSelector || typeof document === "undefined" || typeof window === "undefined") {
    return () => {};
  }

  let cancelled = false;
  let rafId = null;
  let timerId = null;
  const startedAt = performance.now();
  let lastDocTop = null;
  let stableFrames = 0;

  const scheduleNextFrame = (fn) => {
    rafId = window.requestAnimationFrame(() => {
      if (!cancelled) fn();
    });
  };

  const settleAndScroll = (target) => {
    if (cancelled) return;
    const currentTop = Math.round(target.getBoundingClientRect().top + window.scrollY);
    if (lastDocTop !== null && Math.abs(currentTop - lastDocTop) <= 2) {
      stableFrames += 1;
    } else {
      stableFrames = 0;
    }
    lastDocTop = currentTop;

    if (stableFrames >= 2 || performance.now() - startedAt > maxWaitMs) {
      performScroll(target, { immediate: true });
      // Re-verify one frame later in case newly revealed content shifted offsets
      scheduleNextFrame(() => {
        const freshTarget = getTargetElement(hashOrSelector);
        if (freshTarget) performScroll(freshTarget, { immediate: true });
      });
      return;
    }

    scheduleNextFrame(() => settleAndScroll(target));
  };

  const waitForTarget = () => {
    if (cancelled) return;
    const target = getTargetElement(hashOrSelector);
    if (target) {
      revealUpToTarget(target);
      scheduleNextFrame(() => settleAndScroll(target));
      return;
    }

    if (performance.now() - startedAt >= maxWaitMs) {
      return;
    }

    timerId = window.setTimeout(() => {
      scheduleNextFrame(waitForTarget);
    }, 40);
  };

  scheduleNextFrame(waitForTarget);

  return () => {
    cancelled = true;
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    if (timerId !== null) window.clearTimeout(timerId);
  };
}
