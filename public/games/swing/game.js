import { Swing, limit } from "./physics.js";
import { Voice } from "./audio.js";

const canvas = document.querySelector("#playfield");
const painter = canvas.getContext("2d");
const controls = Object.fromEntries(["sound", "automatic", "motion", "pause", "unlock", "status", "turns", "speed", "invitation"].map((id) => [id, document.getElementById(id)]));
const simulation = new Swing(innerWidth, innerHeight);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const portrait = new Image();
portrait.src = "./assets/portrait-ed6afb067a.webp";
const storageKey = "niuren-swing-turns-v1";
let turns = 0;
try { turns = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(Number(localStorage.getItem(storageKey)) || 0))); } catch { /* Storage is optional. */ }
let mode = "idle";
let paused = false;
let pointerId = null;
let phase = 0;
let manualDistance = 0;
let pixelRatio = 1;
let frameId = 0;
let previousTime = 0;
let hudAt = 0;
let idleSeconds = 0;
let saveTimer = 0;
let motionTimeout = 0;
let motionGeneration = 0;
let receivedMotion = false;
let lastMotionAt = 0;
let motionBase = null;
let errorMessage = "";
const motionForce = { x: 0, y: 0 };
const trail = [];
const voice = new Voice((message) => { errorMessage = message; updateControls(); });

function updateControls() {
  controls.turns.textContent = turns.toLocaleString("zh-CN");
  controls.automatic.innerHTML = `<span aria-hidden="true">↻</span> ${mode === "auto" ? "停止自动" : "自动甩"}`;
  controls.automatic.setAttribute("aria-pressed", String(mode === "auto"));
  controls.motion.textContent = mode === "motion" ? "停止体感" : "甩手机";
  controls.motion.setAttribute("aria-pressed", String(mode === "motion"));
  controls.pause.textContent = paused ? "继续" : "暂停";
  controls.pause.setAttribute("aria-pressed", String(paused));
  controls.sound.textContent = voice.muted ? "已静音" : "声音开";
  controls.sound.setAttribute("aria-pressed", String(voice.muted));
  controls.status.textContent = errorMessage || (paused ? "歇一会儿，点「继续」再玩" : mode === "auto" ? "自动体验中 · 不计入个人圈数" : mode === "motion" ? "握稳手机，轻轻画圈 · 体感甩动也计数" : "手动甩动才计数 · 记录保存在这台设备");
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try { localStorage.setItem(storageKey, String(turns)); } catch { /* Storage is optional. */ }
}

function changeMode(next) {
  motionGeneration++;
  clearTimeout(motionTimeout);
  window.removeEventListener("devicemotion", onMotion);
  mode = next;
  manualDistance = 0;
  motionBase = null;
  motionForce.x = motionForce.y = 0;
  controls.invitation.classList.add("dismissed");
  updateControls();
}

function play() {
  if (!frameId && !document.hidden) {
    previousTime = performance.now();
    frameId = requestAnimationFrame(frame);
  }
}

function resize() {
  const width = innerWidth;
  const height = innerHeight;
  if (!width || !height) return;
  pixelRatio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  painter.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  simulation.resize(width, height);
  manualDistance = 0;
  trail.length = 0;
  play();
}

function draw(time) {
  const { anchor, ball, radius, speed } = simulation;
  painter.clearRect(0, 0, simulation.width, simulation.height);
  if (!reducedMotion && speed > .7) {
    trail.push({ ...ball });
    if (trail.length > 14) trail.shift();
    trail.forEach((point, index) => {
      painter.beginPath();
      painter.fillStyle = `rgba(255,211,151,${index / trail.length * .24})`;
      painter.arc(point.x, point.y, 1 + index / trail.length * 2, 0, Math.PI * 2);
      painter.fill();
    });
  } else trail.length = 0;
  painter.beginPath();
  painter.strokeStyle = "#ead3ad";
  painter.lineWidth = 2;
  painter.moveTo(anchor.x, anchor.y);
  const distance = Math.hypot(ball.x - anchor.x, ball.y - anchor.y);
  painter.quadraticCurveTo((anchor.x + ball.x) / 2, (anchor.y + ball.y) / 2 + Math.max(0, simulation.length - distance) * .8, ball.x, ball.y);
  painter.stroke();
  // A small wooden handle stays separate from the portrait pendant.
  painter.save();
  painter.translate(anchor.x, anchor.y);
  painter.rotate(-.34);
  painter.lineCap = "round";
  painter.lineWidth = 7;
  painter.strokeStyle = "#a87849";
  painter.beginPath(); painter.moveTo(0, 0); painter.lineTo(0, 40); painter.stroke();
  painter.lineWidth = 3; painter.strokeStyle = "#e1b986";
  painter.beginPath(); painter.moveTo(-1, 1); painter.lineTo(-1, 36); painter.stroke();
  painter.restore();
  painter.save();
  painter.translate(ball.x, ball.y);
  painter.rotate(reducedMotion ? 0 : limit((ball.x - anchor.x) / simulation.length, -1, 1) * .30);
  painter.shadowColor = "rgba(0,0,0,.35)";
  painter.shadowBlur = 14;
  painter.shadowOffsetY = 5;
  painter.beginPath(); painter.arc(0, 0, radius + 4, 0, Math.PI * 2);
  painter.fillStyle = "#e8bc80"; painter.fill();
  painter.shadowBlur = painter.shadowOffsetY = 0;
  painter.beginPath(); painter.arc(0, 0, radius, 0, Math.PI * 2); painter.clip();
  painter.fillStyle = "#243d55"; painter.fillRect(-radius, -radius, radius * 2, radius * 2);
  if (portrait.complete && portrait.naturalWidth) {
    // Crop just inside the original white square corners.
    const inset = portrait.naturalWidth * .015;
    painter.drawImage(portrait, inset, inset, portrait.naturalWidth - inset * 2, portrait.naturalHeight - inset * 2, -radius, -radius, radius * 2, radius * 2);
  }
  painter.restore();
  if (!reducedMotion && speed > 1) {
    const pulse = (time / 900) % 1;
    painter.strokeStyle = `rgba(255,220,161,${(1 - pulse) * .3})`;
    painter.lineWidth = 1;
    painter.beginPath(); painter.arc(ball.x, ball.y, radius + 8 + pulse * 27, 0, Math.PI * 2); painter.stroke();
  }
}

function frame(time) {
  frameId = 0;
  const dt = Math.min((time - previousTime) / 1000, .035);
  previousTime = time;
  if (!paused && dt > 0) {
    if (mode === "auto") {
      phase += dt * Math.PI * 2 * 2.25;
      simulation.demonstrate(phase, 2.25);
    }
    if (mode === "motion") {
      if (receivedMotion && time - lastMotionAt > 3000) {
        changeMode("idle");
        errorMessage = "体感信号中断，可以按住画圈继续玩";
        updateControls();
      } else simulation.aim(simulation.width / 2 + motionForce.x * 20, simulation.height * .40 - motionForce.y * 20);
    }
    const travel = mode === "auto" ? 0 : simulation.step(dt);
    if (["manual", "motion"].includes(mode) && simulation.speed > .65) {
      manualDistance += Math.abs(travel);
      if (manualDistance >= Math.PI * 2) {
        const completed = Math.floor(manualDistance / (Math.PI * 2));
        manualDistance -= completed * Math.PI * 2;
        turns = Math.min(Number.MAX_SAFE_INTEGER, turns + completed);
        controls.turns.textContent = turns.toLocaleString("zh-CN");
        if (!saveTimer) saveTimer = setTimeout(save, 500);
      }
    }
    voice.update(simulation.speed, true);
  }
  draw(time);
  if (time - hudAt > 150) {
    hudAt = time;
    controls.speed.textContent = paused ? "0.0" : simulation.speed.toFixed(1);
    controls.unlock.hidden = !(voice.context && voice.context.state !== "running" && simulation.speed > .7 && !paused && !voice.muted);
  }
  const resting = mode !== "auto" && mode !== "motion" && pointerId === null && simulation.speed < .04;
  idleSeconds = resting ? idleSeconds + dt : 0;
  if (paused || idleSeconds > 5) {
    voice.suspend();
    return;
  }
  playNext();
}

function playNext() { if (!document.hidden && !frameId) frameId = requestAnimationFrame(frame); }

function activate() {
  idleSeconds = 0;
  paused = false;
  errorMessage = voice.error;
  voice.unlock();
  play();
}

controls.automatic.addEventListener("click", () => {
  const wasAuto = mode === "auto";
  activate();
  changeMode(wasAuto ? "idle" : "auto");
  if (!wasAuto) voice.trigger();
});
controls.pause.addEventListener("click", () => {
  paused = !paused;
  if (paused) { voice.suspend(); save(); }
  else { idleSeconds = 0; voice.unlock(); }
  updateControls(); play();
});
controls.sound.addEventListener("click", () => {
  voice.muted = !voice.muted;
  if (voice.muted) voice.stop(); else voice.unlock();
  updateControls(); play();
});
controls.unlock.addEventListener("click", () => { voice.unlock(); play(); });

canvas.addEventListener("pointerdown", (event) => {
  if (pointerId !== null) return;
  pointerId = event.pointerId;
  canvas.setPointerCapture(pointerId);
  canvas.classList.add("holding");
  activate();
  changeMode("manual");
  voice.trigger();
  simulation.aim(event.clientX, event.clientY - (event.pointerType === "touch" ? 80 : 0));
});
canvas.addEventListener("pointermove", (event) => {
  if (event.pointerId !== pointerId) return;
  simulation.aim(event.clientX, event.clientY - (event.pointerType === "touch" ? 80 : 0));
});
function release(event) {
  if (event.pointerId !== pointerId) return;
  pointerId = null;
  canvas.classList.remove("holding");
  save();
}
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
canvas.addEventListener("lostpointercapture", release);
canvas.addEventListener("contextmenu", (event) => event.preventDefault());
document.addEventListener("touchend", () => { if (voice.context && !paused) voice.unlock(); }, { passive: true });
window.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat || event.target.closest("button, a, input, textarea")) return;
  event.preventDefault(); controls.automatic.click();
});

function onMotion(event) {
  const acceleration = event.accelerationIncludingGravity;
  if (!acceleration || !Number.isFinite(acceleration.x) || !Number.isFinite(acceleration.y)) return;
  receivedMotion = true;
  lastMotionAt = performance.now();
  if (!motionBase) motionBase = { x: acceleration.x, y: acceleration.y };
  motionBase.x += (acceleration.x - motionBase.x) * .015;
  motionBase.y += (acceleration.y - motionBase.y) * .015;
  motionForce.x += (acceleration.x - motionBase.x - motionForce.x) * .3;
  motionForce.y += (acceleration.y - motionBase.y - motionForce.y) * .3;
}
if (window.isSecureContext && "DeviceMotionEvent" in window && matchMedia("(pointer: coarse)").matches) controls.motion.hidden = false;
controls.motion.addEventListener("click", async () => {
  if (mode === "motion") { changeMode("idle"); return; }
  const request = ++motionGeneration;
  controls.motion.disabled = true;
  // Unlock sound before awaiting the iOS permission sheet.
  voice.unlock();
  try {
    if (typeof DeviceMotionEvent.requestPermission === "function" && await DeviceMotionEvent.requestPermission() !== "granted") throw new Error("denied");
    if (request !== motionGeneration) return;
    activate(); changeMode("motion");
    voice.trigger();
    receivedMotion = false;
    window.addEventListener("devicemotion", onMotion);
    motionTimeout = setTimeout(() => {
      if (mode === "motion" && !receivedMotion) {
        changeMode("idle");
        errorMessage = "未收到体感信号，可以按住画圈继续玩";
        updateControls();
      }
    }, 2800);
  } catch {
    if (request === motionGeneration) {
      errorMessage = "未开启体感权限，可以按住画圈继续玩";
      updateControls();
    }
  } finally { controls.motion.disabled = false; }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    cancelAnimationFrame(frameId); frameId = 0;
    pointerId = null; canvas.classList.remove("holding");
    motionGeneration++;
    voice.suspend(); save();
  } else { if (!paused && mode !== "idle") voice.unlock(); play(); }
});
window.addEventListener("pagehide", () => { voice.suspend(); save(); });
window.addEventListener("pageshow", () => { play(); });
window.addEventListener("resize", resize);
portrait.addEventListener("load", play);
portrait.addEventListener("error", () => {
  errorMessage = "头像加载失败，请刷新页面重试";
  updateControls();
});
updateControls();
resize();
