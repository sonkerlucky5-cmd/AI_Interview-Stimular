import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { scrollToSectionWhenReady } from "../utils/scrollToSection";

export default function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      return scrollToSectionWhenReady(hash);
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
