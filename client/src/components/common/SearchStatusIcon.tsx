import { AnimatePresence, motion } from 'framer-motion';
import { Loader2, Search } from 'lucide-react';

/**
 * The magnifying glass at the left of a search box, swapped for a spinner
 * while results are on their way. Place inside a `group/search` wrapper.
 */
export function SearchStatusIcon({ busy }: { busy: boolean }) {
  return (
    <div className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none">
      <AnimatePresence mode="wait" initial={false}>
        {busy ? (
          <motion.div
            key="loader"
            initial={{ opacity: 0, scale: 0.5, rotate: -90 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, scale: 0.5, rotate: 90 }}
            transition={{ duration: 0.15 }}
          >
            <Loader2 className="w-4 h-4 text-accent-text animate-spin" />
          </motion.div>
        ) : (
          <motion.div
            key="search"
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.5 }}
            transition={{ duration: 0.15 }}
          >
            <Search className="w-4 h-4 text-surface-500 group-focus-within/search:text-accent-text transition-colors" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
