import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

const EASE = [0.32, 0.72, 0, 1] as const;

/**
 * Shows or hides its children by growing and shrinking their height, so the
 * content below slides instead of jumping when a section appears.
 */
export function Collapse({
  open,
  children,
  className,
  gap,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
  /**
   * Inside a `space-y-*` stack, the space above in px. It moves inside the
   * animated box (the stack's margin would otherwise pop in and out).
   */
  gap?: number;
}) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="collapse"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.24, ease: EASE }}
          style={{ overflow: 'hidden', ...(gap !== undefined ? { marginTop: 0 } : {}) }}
        >
          <div className={className} style={{ display: 'flow-root', ...(gap !== undefined ? { paddingTop: gap } : {}) }}>
            {children}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Animates its own height to fit whatever it holds, and cross-fades when
 * `swapKey` changes, so swapping one block of text for a longer one eases
 * the layout rather than snapping it.
 */
export function AnimatedSwap({ swapKey, children, className }: { swapKey: string; children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | 'auto'>('auto');

  useLayoutEffect(() => {
    const el = inner.current;
    // Without ResizeObserver (old browsers, tests) the height just stays auto.
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      animate={{ height }}
      initial={false}
      transition={{ duration: reduce ? 0 : 0.24, ease: EASE }}
      style={{ overflow: 'hidden' }}
    >
      {/* flow-root keeps children's margins inside the measured height. */}
      <div ref={inner} className={className} style={{ display: 'flow-root' }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={swapKey}
            style={{ display: 'flow-root' }}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: reduce ? 0 : 0.12 }}
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
