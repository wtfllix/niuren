type Bounds = Pick<DOMRectReadOnly, "left" | "top" | "right" | "bottom" | "width" | "height">;

export function shouldOccludeTimeMachine(car: Bounds, machine: Bounds, hidden: boolean) {
  if (car.width <= 0 || car.height <= 0 || machine.width <= 0 || machine.height <= 0) return false;
  if (hidden) {
    // After passage, restore only when the entire car returns above the
    // button with a 12px gap. Departing sideways or below keeps it hidden.
    return car.bottom > machine.top - 12;
  }
  // A fast scroll can skip the intersection entirely.
  if (car.top >= machine.bottom) return true;
  const width = Math.max(0, Math.min(car.right, machine.right) - Math.max(car.left, machine.left));
  const height = Math.max(0, Math.min(car.bottom, machine.bottom) - Math.max(car.top, machine.top));
  // Ignore tangencies and small corner overlaps, including transparent margins.
  return width >= 14 && height >= 14 && width * height >= car.width * car.height * .18;
}
