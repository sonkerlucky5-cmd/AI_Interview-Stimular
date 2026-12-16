import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { scrollToSection } from "../utils/scrollToSection";

export default function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      let attempts = 0;
      let rafId = null;
      let timerId = null;

      const tryScroll = () => {
        if (scrollToSection(hash) || attempts >= 20) return;
        attempts += 1;
        timerId = window.setTimeout(() => {
          rafId = window.requestAnimationFrame(tryScroll);
        }, 50);
      };

      rafId = window.requestAnimationFrame(tryScroll);
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
        if (timerId) window.clearTimeout(timerId);
      };
    }

    if (window.__lenis) {
      window.__lenis.scrollTo(0, { immediate: true });
    } else {
      window.scrollTo(0, 0);
    }
    return undefined;
  }, [pathname, hash]);

  return null;
}
