import { type RefObject, useEffect, useRef, useState } from "react";

const NEAR_MARGIN = "600px";

interface NearViewport {
  ref: RefObject<HTMLElement | null>;
  near: boolean;
}

// @unit git.use-near-viewport Tell when an element has come near its scroll area
// Latches: once near, always near, so content that has loaded is not thrown
// away by scrolling past it. The scroll area is the closest `review-all`; with
// no IntersectionObserver the element counts as near from the start.
export function useNearViewport(): NearViewport {
  const ref = useRef<HTMLElement>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    const element = ref.current;
    if (!element || near) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      {
        root: element.closest('[data-pane-ade-slot="review-all"]'),
        rootMargin: NEAR_MARGIN,
      },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);

  return { ref, near };
}
