import { cn } from '@/lib/utils';
import { useTypewriter } from './useTypewriter';

/**
 * Trigger label with the typewriter reveal.
 *
 * Width is reserved up front: every string in `reserve` is rendered invisibly
 * in the same grid cell, so the trigger is already its final size (the longest
 * option) while the text types in — nothing around it moves. When the trigger
 * is narrower than that (fixed width / max-width), the finished label
 * truncates with an ellipsis and the full text is in `title`.
 */
export function TypewriterLabel({
  text,
  reserve,
  playKey,
  className,
}: {
  text: string;
  reserve?: string[];
  playKey: number;
  className?: string;
}) {
  const { typed, done } = useTypewriter(text, playKey);
  const ghosts = reserve && reserve.length ? reserve : [text];

  return (
    // minmax(0,1fr) lets the cell shrink to the trigger: an auto track would
    // stay as wide as the longest option and spill past a capped trigger.
    <span className={cn('grid min-w-0 grid-cols-[minmax(0,1fr)]', className)}>
      {ghosts.map((g, i) => (
        // pr-1 leaves room for the caret, so typing the longest label doesn't widen the trigger.
        <span key={i} aria-hidden className="invisible overflow-hidden whitespace-nowrap pr-1 [grid-area:1/1]">
          {g}
        </span>
      ))}
      <span
        title={text}
        className={cn(
          'whitespace-pre overflow-hidden [grid-area:1/1]',
          done ? 'text-ellipsis' : 'text-clip'
        )}
      >
        {typed}
        {playKey > 0 && (
          <span
            key={`${playKey}-${done ? 'done' : 'typing'}`}
            aria-hidden
            className={cn('dd-caret', done && 'dd-caret-out')}
          />
        )}
      </span>
    </span>
  );
}
