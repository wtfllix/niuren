import { copy } from "@/lib/copy";

export function DemoNotice() {
  return (
    <aside className="demo-notice" aria-label={copy.accessibility.demoNoticeLabel}>
      <span>{copy.demoNotice.badge}</span>
      <p><strong>{copy.demoNotice.title}</strong> {copy.demoNotice.description}</p>
    </aside>
  );
}
