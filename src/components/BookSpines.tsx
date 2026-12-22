const HEIGHTS = ["h-28", "h-32", "h-24", "h-30", "h-26", "h-32", "h-28"];

export function BookSpines({ count, color }: { count: number; color: string }) {
  return (
    <div aria-hidden className="flex h-32 items-end gap-1 border-b-4 border-ink/80">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          style={{ backgroundColor: color }}
          className={`${HEIGHTS[i % HEIGHTS.length]} flex w-8 items-start justify-center rounded-t-sm pt-3 text-sm text-paper`}
        >
          {i + 1}
        </span>
      ))}
    </div>
  );
}
