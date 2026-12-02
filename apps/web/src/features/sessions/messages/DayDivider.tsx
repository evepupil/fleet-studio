/** 消息流里的日期分隔：两边细线夹一段日期。 */
export function DayDivider({ label }: { label: string }) {
  return (
    <li data-day className="my-3 flex items-center gap-3" aria-label={label}>
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
      <span className="text-12 text-fg-3">{label}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </li>
  );
}
