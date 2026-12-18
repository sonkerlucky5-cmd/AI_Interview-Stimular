import { useEffect, useRef, useState } from "react";

const getInitialReducedMotion = () => {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return true;
  }
  return typeof IntersectionObserver === "undefined";
};

export default function Reveal({ children, className = "", delay = 0 }) {
  const [reducedMotion, setReducedMotion] = useState(getInitialReducedMotion);
  const [isVisible, setIsVisible] = useState(getInitialReducedMotion);
  const ref = useRef(null);

  useEffect(() => {
    const motionQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    const handleMotionChange = (event) => {
      if (event.matches) {
        setReducedMotion(true);
        setIsVisible(true);
      } else {
        setReducedMotion(false);
      }
    };

    if (motionQuery) {
      if (typeof motionQuery.addEventListener === "function") {
        motionQuery.addEventListener("change", handleMotionChange);
      } else if (typeof motionQuery.addListener === "function") {
        motionQuery.addListener(handleMotionChange);
      }
    }

    const node = ref.current;
    if (!node || reducedMotion || typeof IntersectionObserver === "undefined") {
      return () => {
        if (motionQuery) {
          if (typeof motionQuery.removeEventListener === "function") {
            motionQuery.removeEventListener("change", handleMotionChange);
          } else if (typeof motionQuery.removeListener === "function") {
            motionQuery.removeListener(handleMotionChange);
          }
        }
      };
    }

    // threshold: 0 ensures tall elements (> viewport height, e.g. at 320px width) still trigger reliably
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.unobserve(node);
        }
      },
      { threshold: 0, rootMargin: "0px 0px -24px 0px" }
    );

    const handleRevealEvent = (event) => {
      const maxDocY = event?.detail?.maxDocY;
      if (typeof maxDocY !== "number") return;
      const nodeDocTop = node.getBoundingClientRect().top + window.scrollY;
      if (nodeDocTop <= maxDocY) {
        setIsVisible(true);
        observer.unobserve(node);
      }
    };

    window.addEventListener("nexa:reveal-sections", handleRevealEvent);
    observer.observe(node);
    return () => {
      window.removeEventListener("nexa:reveal-sections", handleRevealEvent);
      observer.disconnect();
      if (motionQuery) {
        if (typeof motionQuery.removeEventListener === "function") {
          motionQuery.removeEventListener("change", handleMotionChange);
        } else if (typeof motionQuery.removeListener === "function") {
          motionQuery.removeListener(handleMotionChange);
        }
      }
    };
  }, [reducedMotion]);

  return (
    <div
      ref={ref}
      className={`reveal-fade-up ${isVisible ? "is-visible" : ""} ${className}`}
      style={reducedMotion ? undefined : { transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}
