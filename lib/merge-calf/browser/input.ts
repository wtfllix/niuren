import { RULES } from "../core/rules";

export function logicalX(clientX: number, rect: { left: number; width: number }) {
  return rect.width > 0 ? Math.max(0, Math.min(RULES.width, (clientX - rect.left) / rect.width * RULES.width)) : RULES.width / 2;
}

export function attachInput(canvas: HTMLCanvasElement, actions: { aim: (x: number) => void; drop: () => void; move: (delta: number) => void; toggle: () => void; aiming: (on: boolean) => void }) {
  const pointers = new Set<number>();
  let blocked = false;
  const update = (event: PointerEvent) => { actions.aim(logicalX(event.clientX, canvas.getBoundingClientRect())); actions.aiming(true); };
  const release = (id: number) => { if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id); };
  const down = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointers.add(event.pointerId);
    if (pointers.size > 1) blocked = true;
    canvas.setPointerCapture(event.pointerId);
    canvas.focus({ preventScroll: true });
    if (!blocked) update(event);
  };
  const move = (event: PointerEvent) => {
    if (!blocked && (pointers.has(event.pointerId) || event.pointerType === "mouse")) update(event);
  };
  const up = (event: PointerEvent) => {
    const valid = pointers.has(event.pointerId) && !blocked;
    pointers.delete(event.pointerId); release(event.pointerId);
    if (valid) { update(event); actions.drop(); }
    if (!pointers.size) { blocked = false; actions.aiming(false); }
  };
  const cancel = (event: PointerEvent) => {
    pointers.delete(event.pointerId); release(event.pointerId);
    blocked = pointers.size > 0;
    if (!pointers.size) actions.aiming(false);
  };
  const leave = () => { if (!pointers.size) actions.aiming(false); };
  const reset = () => {
    const ids = [...pointers]; pointers.clear(); blocked = false;
    ids.forEach(release);
    actions.aiming(false);
  };
  const key = (event: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", " ", "Enter", "p", "P"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "ArrowLeft") actions.move(-12);
    else if (event.key === "ArrowRight") actions.move(12);
    else if (!event.repeat && event.key.toLowerCase() === "p") actions.toggle();
    else if (!event.repeat) { actions.drop(); actions.aiming(false); }
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("lostpointercapture", cancel);
  canvas.addEventListener("keydown", key);
  return { reset, dispose: () => {
    reset();
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", cancel);
    canvas.removeEventListener("pointerleave", leave);
    canvas.removeEventListener("lostpointercapture", cancel);
    canvas.removeEventListener("keydown", key);
  } };
}
