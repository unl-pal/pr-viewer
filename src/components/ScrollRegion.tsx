import {
  createElement,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { scrollableOverflows } from "./scrollOverflow";

type ScrollRegionTag = "div" | "pre" | "aside" | "section" | "nav";

interface ScrollRegionProps {
  /** Element tag to render. Defaults to "div". */
  as?: ScrollRegionTag;
  /**
   * Accessible name exposed when the region becomes focusable. Ignored for
   * landmark elements (nav/aside/labelled section), which already carry
   * their own accessible name.
   */
  label: string;
  /**
   * Set when the rendered element is already a labelled landmark
   * (for example `<aside aria-label="...">`), so only the tab stop is added.
   */
  landmark?: boolean;
  className?: string;
  children?: ReactNode;
  id?: string;
  "aria-busy"?: boolean;
  /**
   * Persistent accessible name for landmark elements (kept at all times,
   * independent of overflow state).
   */
  "aria-label"?: string;
}

/**
 * A scroll container that becomes keyboard-focusable (tabIndex=0) only while
 * its content actually overflows. This keeps scrollable content operable for
 * keyboard-only users without adding meaningless tab stops when nothing is
 * clipped. Overflow is re-evaluated on resize and content mutations so
 * dynamic content and viewport changes are handled.
 */
export function ScrollRegion({
  as = "div",
  label,
  landmark = false,
  children,
  ...rest
}: ScrollRegionProps) {
  const ref = useRef<HTMLElement | null>(null);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const check = () => setOverflowing(scrollableOverflows(element));
    check();

    // ResizeObserver is supported by all modern browsers but is missing in
    // older ones (and some embedded webviews). Fall back to window resize
    // events so the region still becomes focusable when clipped rather than
    // never exposing the tab stop at all.
    let resizeObserver: ResizeObserver | null = null;
    const observedChildren = new Set<Element>();
    const observeChildren = () => {
      if (!resizeObserver) return;
      const current = new Set(Array.from(element.children));
      for (const child of current) {
        if (!observedChildren.has(child)) {
          resizeObserver.observe(child);
          observedChildren.add(child);
        }
      }
      for (const child of Array.from(observedChildren)) {
        if (!current.has(child)) {
          resizeObserver.unobserve(child);
          observedChildren.delete(child);
        }
      }
    };
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(check);
      resizeObserver.observe(element);
      observeChildren();
    } else {
      window.addEventListener("resize", check);
    }

    const mutationObserver = new MutationObserver(() => {
      observeChildren();
      check();
    });
    mutationObserver.observe(element, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("resize", check);
    };
  }, []);

  const focusProps = overflowing
    ? landmark
      ? { tabIndex: 0 }
      : { tabIndex: 0, role: "region", "aria-label": label }
    : {};

  return createElement(as, { ref, ...focusProps, ...rest }, children);
}
