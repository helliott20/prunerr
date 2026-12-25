import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Scissors } from 'lucide-react';

/** The centred card behind the sign-in and first-time screens. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-950 p-4">
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
        className="card w-full max-w-sm p-6 sm:p-8"
      >
        <div className="mb-6 flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent-500 to-accent-600 shadow-lg shadow-accent-500/20">
            <Scissors className="h-6 w-6 text-amber-950" aria-hidden />
          </div>
          <div>
            <p className="text-sm font-medium text-surface-400">Prunerr</p>
            <h1 className="font-display text-xl font-bold tracking-tight text-surface-50">
              {title}
            </h1>
          </div>
        </div>

        {children}
      </motion.div>
    </main>
  );
}
