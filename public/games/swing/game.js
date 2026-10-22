import { Swing, limit } from "./physics.js";
import { AutomaticSwing } from "./automatic.js";
import { Voice } from "./audio.js";
import { recordings } from "./recordings.js";

const canvas = document.querySelector("#playfield");
const painter = canvas.getContext("2d");
const controls = Object.fromEntries(["voice", "sound", "automatic", "motion", "pause", "unlock", "status", "turns", "speed", "invitation"].map((id) => [id, document.getElementById(id)]));
const simulation = new Swing(innerWidth, innerHeight);
const automatic = new AutomaticSwing();
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const portrait = new Image();
portrait.src = "./assets/portrait-ed6afb067a.webp";
const storageKey = "niuren-swing-turns-v1";
const voiceStorageKey = "niuren-swing-voice-v1";
let turns = 0;
try { turns = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(Number(localStorage.getItem(storageKey)) || 0))); } catch { /* Storage is optional. */ }
let pinned = -1;
try {
  const stored = localStorage.getItem(voiceStorageKey);
  const index = stored === null ? -1 : Math.trunc(Number(stored));
  if (Number.isInteger(index) && index >= -1 && index < recordings.length) pinned = index;
} catch { /* Storage is optional. */ }
let mode = "idle";
let paused = false;
let pointerId = null;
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
const ripples = [];
const floatingTexts = [];
let rippleIn = 0;
let captionIn = 0;
let lastCaptionKey = "";
const voice = new Voice((message) => { errorMessage = message; updateControls(); });
voice.setPinned(pinned);

const voiceMenu = document.getElementById("voiceMenu");
const voiceOptions = [
  { index: -1, name: "随机播放", hint: "每句换一条" },
  ...recordings.map((recording, index) => ({ index, name: recording.name, hint: "循环播放" })),
];
const voiceButtons = voiceOptions.map((option) => {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("role", "menuitemradio");
  const label = document.createElement("span");
  label.textContent = option.name;
  const hint = document.createElement("small");
  hint.textContent = option.hint;
  button.append(label, hint);
  button.addEventListener("click", () => chooseVoice(option.index));
  voiceMenu.append(button);
  return button;
});

function setVoiceMenu(open) {
  controls.voice.setAttribute("aria-expanded", String(open));
  voiceMenu.hidden = !open;
  if (open) voiceButtons[Math.max(0, voiceOptions.findIndex((option) => option.index === pinned))]?.focus();
}

function chooseVoice(index) {
  pinned = Number.isInteger(index) && index >= 0 && index < recordings.length ? index : -1;
  voice.setPinned(pinned);
  try { localStorage.setItem(voiceStorageKey, String(pinned)); } catch { /* Storage is optional. */ }
  setVoiceMenu(false);
  updateControls();
  controls.voice.focus();
  play();
}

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
  const pinnedRecording = pinned >= 0 ? recordings[pinned] : null;
  controls.voice.textContent = pinnedRecording ? pinnedRecording.short : "随机";
  controls.voice.setAttribute("aria-pressed", String(pinned >= 0));
  const voiceDescription = pinnedRecording ? `固定播放：${pinnedRecording.name}，点击更换` : "声音随机播放，点击选择固定一条";
  controls.voice.title = voiceDescription;
  controls.voice.setAttribute("aria-label", voiceDescription);
  voiceButtons.forEach((button, position) => button.setAttribute("aria-checked", String(voiceOptions[position].index === pinned)));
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
  if (mode === "auto") automatic.reset(simulation.angle);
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
  ripples.length = 0;
  floatingTexts.length = 0;
  rippleIn = 0;
  captionIn = 0;
  lastCaptionKey = "";
  play();
}

function drawRipples(dt) {
  if (reducedMotion) return;
  const { ball, radius, speed } = simulation;
  for (let index = ripples.length - 1; index >= 0; index--) {
    ripples[index].age += dt;
    if (ripples[index].age >= 1.25) ripples.splice(index, 1);
  }
  if (speed > .75 && dt > 0) {
    rippleIn -= dt;
    if (rippleIn <= 0) {
      const energy = limit((speed - .75) / 3.85, 0, 1);
      ripples.push({ x: ball.x, y: ball.y, radius, age: 0, energy });
      rippleIn = .27 - energy * .13;
    }
  } else if (speed <= .75) rippleIn = 0;

  painter.save();
  // Each wave stays where it was released while the portrait moves onward.
  for (const ripple of ripples) {
    const progress = ripple.age / 1.25;
    const spread = ripple.radius * (2.3 + ripple.energy * 2.4);
    const alpha = (.33 + ripple.energy * .12) * Math.pow(1 - progress, 1.25);
    painter.strokeStyle = `rgba(255,218,151,${alpha})`;
    painter.lineWidth = 1.15 * (1 - progress * .45);
    painter.beginPath();
    painter.arc(ripple.x, ripple.y, ripple.radius + 3 + progress * spread, 0, Math.PI * 2);
    painter.stroke();
  }
  painter.restore();
}

function drawCaptions(dt) {
  if (reducedMotion) return;
  for (let index = floatingTexts.length - 1; index >= 0; index--) {
    floatingTexts[index].age += dt;
    if (floatingTexts[index].age >= 1.5) floatingTexts.splice(index, 1);
  }
  const caption = dt > 0 ? voice.caption : null;
  captionIn = Math.max(0, captionIn - dt);
  if (caption && (caption.key !== lastCaptionKey || captionIn <= 0)) {
    lastCaptionKey = caption.key;
    const energy = limit((simulation.speed - .75) / 3.85, 0, 1);
    captionIn = .48 - energy * .26;
    floatingTexts.push({
      text: caption.text, age: 0, x: simulation.ball.x,
      y: simulation.ball.y - simulation.radius - 12,
      size: 19 + energy * 13, drift: (Math.random() - .5) * 48,
      tilt: (Math.random() - .5) * .3,
    });
    if (floatingTexts.length > 6) floatingTexts.shift();
  }
  painter.save();
  painter.textAlign = "center";
  painter.textBaseline = "middle";
  for (const phrase of floatingTexts) {
    const progress = phrase.age / 1.5;
    const alpha = Math.min(1, phrase.age / .08) * Math.pow(1 - progress, .8);
    painter.font = `700 ${phrase.size}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
    const width = Math.min(painter.measureText(phrase.text).width, simulation.width - 48);
    const margin = width / 2 + 20;
    painter.save();
    painter.translate(
      limit(phrase.x + phrase.drift * progress, margin, simulation.width - margin),
      Math.max(phrase.size, phrase.y - progress * 64),
    );
    painter.rotate(phrase.tilt);
    painter.fillStyle = `rgba(255,170,101,${alpha})`;
    painter.shadowColor = `rgba(255,133,65,${alpha * .4})`;
    painter.shadowBlur = 9;
    painter.fillText(phrase.text, 0, 0, simulation.width - 48);
    painter.restore();
  }
  painter.restore();
}

function draw(dt) {
  const { anchor, ball, radius, speed } = simulation;
  painter.clearRect(0, 0, simulation.width, simulation.height);
  drawRipples(paused ? 0 : dt);
  if (!reducedMotion && speed > .7) {
    trail.push({ ...ball });
    if (trail.length > 20) trail.shift();
    trail.forEach((point, index) => {
      painter.beginPath();
      painter.fillStyle = `rgba(255,211,151,${index / trail.length * .24})`;
      painter.arc(point.x, point.y, 1 + index / trail.length * 3, 0, Math.PI * 2);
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
  drawCaptions(paused ? 0 : dt);
}

function frame(time) {
  frameId = 0;
  const dt = Math.min((time - previousTime) / 1000, .035);
  previousTime = time;
  if (!paused && dt > 0) {
    if (mode === "auto") {
      automatic.step(dt);
      simulation.demonstrate(automatic.phase, automatic.speed);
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
  draw(dt);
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
controls.voice.addEventListener("click", () => setVoiceMenu(voiceMenu.hidden));
voiceMenu.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  event.stopPropagation();
  setVoiceMenu(false);
  controls.voice.focus();
});
document.addEventListener("pointerdown", (event) => {
  if (voiceMenu.hidden || voiceMenu.contains(event.target) || controls.voice.contains(event.target)) return;
  setVoiceMenu(false);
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
