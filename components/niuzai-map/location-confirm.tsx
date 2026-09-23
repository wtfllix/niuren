import type { CurrentLocation } from "./map-types";

export function LocationConfirm({ location, onConfirm, onDismiss }: { location: CurrentLocation; onConfirm: () => void; onDismiss: () => void }) {
  return (
    <div className="niuzai-location-confirm">
      <span className="niuzai-location-icon" aria-hidden="true">✦</span>
      <div><strong>检测到你可能在{location.city}</strong><small>这只是示例位置，点亮状态仅在本页展示</small></div>
      <div className="niuzai-location-actions">
        <button type="button" onClick={onConfirm}>点亮{location.city}</button>
        <button type="button" onClick={onDismiss}>不是这里</button>
      </div>
    </div>
  );
}
