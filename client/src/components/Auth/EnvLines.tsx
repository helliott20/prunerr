/** Environment variables to copy. Selected whole on click: the clipboard API needs https. */
export function EnvLines({ lines }: { lines: string[] }) {
  return (
    <code className="block max-w-full select-all whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg border border-surface-700/60 bg-surface-950/60 px-3 py-2 font-mono text-xs leading-relaxed text-surface-100">
      {/* Lets a long list wrap after a comma without changing what is copied. */}
      {lines.join('\n').split(/(?<=,)/).map((part, index) => (
        <span key={index}>
          {part}
          <wbr />
        </span>
      ))}
    </code>
  );
}
