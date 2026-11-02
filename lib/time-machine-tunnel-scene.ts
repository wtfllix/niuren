import * as THREE from "three";
import { FLIGHT_ARRIVAL_MS, flightDistanceAt } from "@/lib/time-machine-flight";

export type TunnelPreview = { coverImage: string | null; date: string };

// The tunnel is a stylized memory corridor rather than a metallic ship: a
// procedurally textured wall, flowing light ribbons, drifting memory frames and
// soft haze keep the cow pilot readable while adding material depth.
export function createTimeTunnel(
  canvas: HTMLCanvasElement,
  seconds: () => number,
  dates: string[],
  previews: TunnelPreview[],
  onFailure: () => void,
) {
  const mobile = window.innerWidth <= 640;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "low-power" });
  const context = renderer.getContext();
  const debug = context.getExtension("WEBGL_debug_renderer_info");
  const software = Boolean(debug && /swiftshader|llvmpipe|software/i.test(String(context.getParameter(debug.UNMASKED_RENDERER_WEBGL))));
  const lowQuality = mobile || software;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, software ? .8 : mobile ? 1.25 : 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2("#103c32", .013);
  const camera = new THREE.PerspectiveCamera(58, 1, .1, 230);
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  let frame = 0;
  let disposed = false;
  let observer: ResizeObserver | undefined;
  const geometry = <T extends THREE.BufferGeometry>(value: T) => { geometries.add(value); return value; };
  const material = <T extends THREE.Material>(value: T) => { materials.add(value); return value; };
  // A single soft lateral bend in the middle of the longer tunnel keeps the
  // flight from feeling like a straight rail. Everything is placed through
  // center() so rings, rails, cards and camera stay on the same curve.
  const bend = (d: number) => {
    const u = Math.min(1, Math.max(0, (d - 30) / 100));
    const wave = Math.sin(Math.PI * u);
    return wave * wave;
  };
  const center = (d: number) => new THREE.Vector3(
    Math.sin(d * .035) * 2.2 + 4.2 * bend(d),
    Math.sin(d * .022) * 1.2 + 1.2 * bend(d),
    -d,
  );

  const surface = (width: number, height: number) => {
    const element = document.createElement("canvas");
    element.width = width; element.height = height;
    const context2d = element.getContext("2d");
    const texture = new THREE.CanvasTexture(element);
    texture.colorSpace = THREE.SRGBColorSpace;
    textures.add(texture);
    return { element, context: context2d, texture };
  };
  const rounded = (ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) => {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  };
  const drawWall = (target: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => {
    const { width, height } = target;
    const base = ctx.createLinearGradient(0, 0, 0, height);
    base.addColorStop(0, "#0a241f");
    base.addColorStop(.3, "#124236");
    base.addColorStop(.58, "#1c5746");
    base.addColorStop(.82, "#123c31");
    base.addColorStop(1, "#09231e");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);
    // Wide, seamless mist bands: soft enough to read as memory haze, never dirt.
    for (let band = 0; band < 7; band += 1) {
      const y = height * (band / 7) + Math.sin(band * 1.7) * height * .03;
      const mist = ctx.createLinearGradient(0, y - height * .09, 0, y + height * .09);
      mist.addColorStop(0, "rgba(136,191,160,0)");
      mist.addColorStop(.5, `rgba(136,191,160,${(.035 + (band % 3) * .012).toFixed(3)})`);
      mist.addColorStop(1, "rgba(136,191,160,0)");
      ctx.fillStyle = mist;
      ctx.fillRect(0, y - height * .09, width, height * .18);
    }
    const warm = ctx.createLinearGradient(0, height * .5, 0, height);
    warm.addColorStop(0, "rgba(244,199,109,0)");
    warm.addColorStop(.72, "rgba(244,199,109,.05)");
    warm.addColorStop(1, "rgba(244,199,109,0)");
    ctx.fillStyle = warm;
    ctx.fillRect(0, height * .5, width, height * .5);
    const pixels = ctx.getImageData(0, 0, width, height);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const noise = (Math.random() - .5) * 11;
      pixels.data[index] += noise;
      pixels.data[index + 1] += noise;
      pixels.data[index + 2] += noise;
    }
    ctx.putImageData(pixels, 0, 0);
  };
  const drawDateChip = (target: HTMLCanvasElement, ctx: CanvasRenderingContext2D, date: string) => {
    const { width, height } = target;
    ctx.clearRect(0, 0, width, height);
    rounded(ctx, 6, 8, width - 12, height - 16, (height - 16) / 2);
    ctx.fillStyle = "rgba(16,60,50,.5)";
    ctx.fill();
    ctx.strokeStyle = "rgba(244,199,109,.5)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#ffe8b4";
    ctx.font = `600 ${Math.round(height * .4)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(date.replaceAll("-", "."), width / 2, height / 2 + 1);
  };
  const drawMemoryCard = (target: HTMLCanvasElement, ctx: CanvasRenderingContext2D, date: string, image: HTMLImageElement | null) => {
    const { width, height } = target;
    ctx.clearRect(0, 0, width, height);
    rounded(ctx, 2, 2, width - 4, height - 4, 24);
    ctx.fillStyle = "#fff0cf";
    ctx.fill();
    const ix = 24, iy = 20, iw = width - 48, ih = height - 80;
    rounded(ctx, ix, iy, iw, ih, 12);
    ctx.save();
    ctx.clip();
    if (image && image.width && image.height) {
      const coverScale = Math.max(iw / image.width, ih / image.height);
      const sw = iw / coverScale, sh = ih / coverScale;
      ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, ix, iy, iw, ih);
    } else {
      const fallback = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
      fallback.addColorStop(0, "#3d7a6b");
      fallback.addColorStop(1, "#1e4a3f");
      ctx.fillStyle = fallback;
      ctx.fillRect(ix, iy, iw, ih);
      ctx.fillStyle = "rgba(255,244,216,.72)";
      ctx.font = `600 ${Math.round(height * .09)}px "KaiTi", "STKaiti", serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("牛棚回忆", ix + iw / 2, iy + ih / 2);
    }
    ctx.restore();
    rounded(ctx, 26, height - 54, width - 52, 32, 12);
    ctx.fillStyle = "#193f34";
    ctx.fill();
    ctx.fillStyle = "#ffe8b4";
    ctx.font = `600 ${Math.round(height * .078)}px "PingFang SC", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(date.replaceAll("-", "."), width / 2, height - 38);
    ctx.fillStyle = "#193f34";
    for (let x = 34; x < width - 20; x += 46) {
      ctx.beginPath(); ctx.arc(x, 12, 5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x, height - 12, 5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = "rgba(244,199,109,.85)";
    ctx.lineWidth = 3;
    rounded(ctx, ix, iy, iw, ih, 12);
    ctx.stroke();
  };
  const drawGhostCard = (target: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => {
    const { width, height } = target;
    ctx.clearRect(0, 0, width, height);
    rounded(ctx, 6, 6, width - 12, height - 12, 28);
    ctx.fillStyle = "rgba(136,191,160,.06)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,244,216,.45)";
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 13]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(244,199,109,.22)";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(width * .12, height * .42); ctx.lineTo(width * .62, height * .42); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(width * .12, height * .58); ctx.lineTo(width * .48, height * .58); ctx.stroke();
    ctx.fillStyle = "rgba(244,199,109,.3)";
    ctx.beginPath(); ctx.arc(width * .12, height * .27, 6, 0, Math.PI * 2); ctx.fill();
  };

  const gold = material(new THREE.MeshStandardMaterial({ color: "#f4cc82", emissive: "#bc8132", emissiveIntensity: .65, roughness: .6 }));
  const sage = material(new THREE.MeshStandardMaterial({ color: "#85bba1", emissive: "#347d68", emissiveIntensity: .45, roughness: .8 }));
  const cream = material(new THREE.MeshStandardMaterial({ color: "#fff0cf", roughness: .95 }));
  const ink = material(new THREE.MeshBasicMaterial({ color: "#28574a" }));
  const ring = geometry(new THREE.TorusGeometry(5.4, .07, 6, lowQuality ? 48 : 72));
  const pearl = geometry(new THREE.SphereGeometry(1, 12, 8));
  const rim = geometry(new THREE.TorusGeometry(.47, .055, 6, 24));
  const disc = geometry(new THREE.CircleGeometry(.45, 24));
  const hand = geometry(new THREE.BoxGeometry(.045, .28, .035));
  const glowSurface = surface(128, 128);
  if (glowSurface.context) {
    const glowGradient = glowSurface.context.createRadialGradient(64, 64, 0, 64, 64, 64);
    glowGradient.addColorStop(0, "rgba(255,244,210,.9)");
    glowGradient.addColorStop(.45, "rgba(255,221,151,.35)");
    glowGradient.addColorStop(1, "rgba(255,221,151,0)");
    glowSurface.context.fillStyle = glowGradient;
    glowSurface.context.fillRect(0, 0, 128, 128);
  }
  const glowMap = glowSurface.texture;
  const decorations: THREE.Group[] = [];
  const billboards: { mesh: THREE.Mesh; baseY: number }[] = [];
  const ribbons: THREE.Mesh[] = [];

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    window.cancelAnimationFrame(frame);
    observer?.disconnect();
    canvas.removeEventListener("webglcontextlost", lost);
    geometries.forEach((item) => item.dispose());
    materials.forEach((item) => item.dispose());
    textures.forEach((item) => item.dispose());
    scene.clear();
    renderer.dispose();
    renderer.forceContextLoss();
  };
  const lost = (event: Event) => { event.preventDefault(); cleanup(); onFailure(); };
  canvas.addEventListener("webglcontextlost", lost);

  try {
    scene.add(new THREE.HemisphereLight("#fff1cc", "#245d4d", 2.5));
    const light = new THREE.PointLight("#ffe0a0", 85, 40, 1.4);
    scene.add(light);

    // 1. Inner wall: a soft gradient, misty texture and light grain replace the
    // former pure-color void without reading as metal, panels or a spaceship.
    const wallSurface = surface(lowQuality ? 128 : 256, lowQuality ? 256 : 512);
    if (wallSurface.context) drawWall(wallSurface.element, wallSurface.context);
    wallSurface.texture.wrapS = THREE.RepeatWrapping;
    wallSurface.texture.wrapT = THREE.RepeatWrapping;
    wallSurface.texture.repeat.set(2, 3);
    const wall = new THREE.Mesh(
      geometry(new THREE.CylinderGeometry(14, 14, 230, lowQuality ? 32 : 44, 1, true)),
      material(new THREE.MeshBasicMaterial({ map: wallSurface.texture, side: THREE.BackSide, fog: true })),
    );
    wall.rotation.x = Math.PI / 2;
    wall.position.z = -100;
    scene.add(wall);

    const count = lowQuality ? 24 : 40;
    for (let index = 0; index < count; index += 1) {
      const d = 3 + index * (lowQuality ? 7.5 : 5);
      const mesh = new THREE.Mesh(ring, index % 4 === 0 ? gold : sage);
      mesh.position.copy(center(d));
      mesh.lookAt(center(d + 1));
      mesh.scale.set(1 + .06 * Math.sin(index), 1, 1);
      scene.add(mesh);
    }
    // Longitudinal curved light rails connect the depth rings into a tunnel.
    for (let rail = 0; rail < (lowQuality ? 4 : 6); rail += 1) {
      const points = Array.from({ length: 90 }, (_, index) => {
        const d = index * 2.3;
        const angle = rail / (lowQuality ? 4 : 6) * Math.PI * 2 + d * .018;
        return center(d).add(new THREE.Vector3(Math.cos(angle) * 5.25, Math.sin(angle) * 5.25, 0));
      });
      scene.add(new THREE.Mesh(
        geometry(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 90, rail % 2 ? .022 : .04, 4, false)),
        rail % 2 ? sage : gold,
      ));
    }

    // 2. Flowing light bands: three helical ribbons travel slightly faster than
    // the wall so the corridor keeps a soft sense of forward speed.
    const ribbonSpecs = [
      { radius: 4.5, turns: 3.2, color: "#88BFA0", opacity: .2, thickness: .055, speed: .22 },
      { radius: 5, turns: 2.6, color: "#F4C76D", opacity: .16, thickness: .04, speed: -.16 },
      { radius: 4.1, turns: 3.6, color: "#FFF4D8", opacity: .1, thickness: .03, speed: .12 },
    ];
    ribbonSpecs.forEach((spec) => {
      const points = Array.from({ length: 130 }, (_, index) => {
        const f = index / 129;
        const angle = f * spec.turns * Math.PI * 2;
        return new THREE.Vector3(Math.cos(angle) * spec.radius, Math.sin(angle) * spec.radius, 14 - f * 200);
      });
      const mesh = new THREE.Mesh(
        geometry(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), lowQuality ? 90 : 140, spec.thickness, 4, false)),
        material(new THREE.MeshBasicMaterial({
          color: spec.color, transparent: true, opacity: spec.opacity,
          blending: THREE.AdditiveBlending, depthWrite: false,
        })),
      );
      scene.add(mesh);
      ribbons.push(mesh);
    });

    // 3. Air dust tinted by the warm portal light.
    const particleCount = lowQuality ? 24 : 48;
    const positions = new Float32Array(particleCount * 3);
    for (let index = 0; index < particleCount; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 2.1 + Math.random() * 3.6;
      positions[index * 3] = Math.cos(angle) * radius;
      positions[index * 3 + 1] = Math.sin(angle) * radius * .8;
      positions[index * 3 + 2] = 10 - Math.random() * 190;
    }
    const particleGeometry = geometry(new THREE.BufferGeometry());
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const particles = new THREE.Points(particleGeometry, material(new THREE.PointsMaterial({
      map: glowMap, color: "#ffe6b0", size: .14, transparent: true, opacity: .5,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    })));
    scene.add(particles);

    // 4. Memory shards: a handful of film frames built from the real timeline
    // covers and dates, plus one ghost node frame. They billboard gently at
    // three depths and never sit at the exact center of the flight path.
    const cardWidth = lowQuality ? 384 : 512;
    const cardHeight = Math.round(cardWidth * .625);
    // Kept outside the pilot's screen footprint: beside it in the near field
    // and in the free upper band when it is farther away.
    const cardSpecs = [
      { depth: 45, x: -7, y: .5, scale: 1, opacity: 1 },
      { depth: 85, x: 7, y: 1.4, scale: 1, opacity: .95 },
      { depth: 125, x: -5.6, y: 4.6, scale: 1.05, opacity: .9 },
    ];
    previews.slice(0, 3).forEach((preview, index) => {
      const spec = cardSpecs[index];
      const card = surface(cardWidth, cardHeight);
      if (!card.context) return;
      drawMemoryCard(card.element, card.context, preview.date, null);
      const mesh = new THREE.Mesh(
        geometry(new THREE.PlaneGeometry(3.6, 2.25)),
        material(new THREE.MeshBasicMaterial({ map: card.texture, transparent: true, opacity: spec.opacity, depthWrite: false, side: THREE.DoubleSide })),
      );
      mesh.position.copy(center(spec.depth).add(new THREE.Vector3(spec.x, spec.y, 0)));
      mesh.scale.setScalar(spec.scale);
      scene.add(mesh);
      billboards.push({ mesh, baseY: mesh.position.y });
      if (preview.coverImage) {
        const image = new window.Image();
        image.decoding = "async";
        image.onload = () => {
          if (disposed || !card.context) return;
          drawMemoryCard(card.element, card.context, preview.date, image);
          card.texture.needsUpdate = true;
        };
        image.src = preview.coverImage;
      }
    });
    const ghost = surface(cardWidth, cardHeight);
    if (ghost.context) {
      drawGhostCard(ghost.element, ghost.context);
      const mesh = new THREE.Mesh(
        geometry(new THREE.PlaneGeometry(3.9, 2.44)),
        material(new THREE.MeshBasicMaterial({ map: ghost.texture, transparent: true, opacity: .7, depthWrite: false, side: THREE.DoubleSide })),
      );
      mesh.position.copy(center(105).add(new THREE.Vector3(5.2, 5.2, 0)));
      scene.add(mesh);
      billboards.push({ mesh, baseY: mesh.position.y });
    }

    const shape = new THREE.Shape();
    shape.moveTo(0, .6);
    shape.quadraticCurveTo(.1, .13, .55, 0);
    shape.quadraticCurveTo(.1, -.12, 0, -.6);
    shape.quadraticCurveTo(-.1, -.13, -.55, 0);
    shape.quadraticCurveTo(-.1, .13, 0, .6);
    const star = geometry(new THREE.ExtrudeGeometry(shape, { depth: .08, bevelEnabled: true, bevelSegments: 1, steps: 1, bevelSize: .035, bevelThickness: .035 }));
    for (let index = 0; index < (lowQuality ? 16 : 24); index += 1) {
      const group = new THREE.Group();
      const d = 10 + index * (lowQuality ? 9 : 7.5);
      const angle = index * 2.399;
      group.position.copy(center(d).add(new THREE.Vector3(Math.cos(angle) * 3.8, Math.sin(angle) * 3.5, 0)));
      if (index % 3 === 0) {
        group.add(new THREE.Mesh(star, gold));
      } else if (index % 3 === 1) {
        for (let j = 0; j < 3; j += 1) {
          const cloud = new THREE.Mesh(pearl, cream);
          cloud.scale.setScalar(j === 1 ? .4 : .3);
          cloud.position.set((j - 1) * .35, j === 1 ? .1 : 0, 0);
          group.add(cloud);
        }
      } else {
        group.add(new THREE.Mesh(rim, gold), new THREE.Mesh(disc, cream));
        for (let j = 0; j < 2; j += 1) {
          const needle = new THREE.Mesh(hand, ink);
          needle.position.set(j ? .1 : 0, j ? 0 : .12, .035);
          needle.rotation.z = j ? -Math.PI / 2 : .2;
          group.add(needle);
        }
      }
      group.scale.setScalar(mobile ? .7 : .9);
      scene.add(group);
      decorations.push(group);
    }
    dates.slice(0, 3).forEach((date, index) => {
      const chip = surface(lowQuality ? 384 : 512, lowQuality ? 96 : 128);
      if (chip.context) drawDateChip(chip.element, chip.context, date);
      const sprite = new THREE.Sprite(material(new THREE.SpriteMaterial({ map: chip.texture, depthWrite: false, opacity: .85, transparent: true })));
      sprite.position.copy(center(40 + index * 44).add(new THREE.Vector3(index % 2 ? 4.2 : -4.2, index % 2 ? -2.6 : 2.4, 0)));
      sprite.scale.set(3, .75, 1);
      scene.add(sprite);
    });

    const portal = new THREE.Group();
    portal.position.copy(center(146));
    portal.lookAt(center(147));
    portal.add(new THREE.Mesh(geometry(new THREE.TorusGeometry(3.1, .18, 10, 64)), gold));
    const portalGlow = new THREE.Sprite(material(new THREE.SpriteMaterial({
      map: glowMap, transparent: true, depthWrite: false, color: "#ffe9b8",
      blending: THREE.AdditiveBlending, opacity: .85,
    })));
    portalGlow.scale.set(13, 13, 1);
    portal.add(portalGlow);
    scene.add(portal);
    const gate = new THREE.Sprite(material(new THREE.SpriteMaterial({
      map: glowMap, color: "#ffdf9e", transparent: true, opacity: .5,
      depthWrite: false, blending: THREE.AdditiveBlending,
    })));
    gate.position.copy(center(150));
    gate.scale.set(14, 19, 1);
    scene.add(gate);

    // Soft haze volumes: three additive billboards, no full-screen blur.
    [
      { z: -30, x: 1.6, y: 2.4, size: 26, opacity: .07, color: "#9fd0b6" },
      { z: -70, x: -2.4, y: -2.6, size: 34, opacity: .06, color: "#ffe3ad" },
      { z: -110, x: 1.6, y: 2, size: 42, opacity: .06, color: "#bfe3c6" },
      { z: -150, x: -1.2, y: -1.6, size: 52, opacity: .06, color: "#ffe3ad" },
    ].forEach((item) => {
      const haze = new THREE.Sprite(material(new THREE.SpriteMaterial({
        map: glowMap, color: item.color, transparent: true, opacity: item.opacity,
        depthWrite: false, blending: THREE.AdditiveBlending,
      })));
      haze.position.set(item.x, item.y, item.z);
      haze.scale.set(item.size, item.size, 1);
      scene.add(haze);
    });

    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      renderer.setSize(Math.max(1, width), Math.max(1, height), false);
      camera.aspect = Math.max(1, width) / Math.max(1, height);
      camera.updateProjectionMatrix();
    };
    observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    // Warm every material and shader while the launch screen still covers the
    // scene, so a slow first frame cannot eat into the 6s flight clock.
    try { renderer.compile(scene, camera); } catch { /* Rendering still degrades to fallback. */ }

    let lastRender = -Infinity;
    const draw = (now = 0) => {
      if (disposed) return;
      try {
        if (!document.hidden && now - lastRender >= 1000 / 30) {
          lastRender = now;
          const t = seconds();
          const distance = flightDistanceAt(t);
          camera.position.copy(center(distance));
          camera.position.x += Math.sin(t * 2.2) * .12;
          camera.lookAt(center(distance + 10));
          camera.rotation.z = Math.sin(t * 2) * .025;
          light.position.copy(center(distance + 3));
          wallSurface.texture.offset.y = (t * .04) % 1;
          wallSurface.texture.offset.x = Math.sin(t * .15) * .012;
          ribbons.forEach((ribbon, index) => { ribbon.rotation.z = t * ribbonSpecs[index].speed; });
          particles.rotation.z = t * .03;
          billboards.forEach(({ mesh, baseY }, index) => {
            mesh.quaternion.copy(camera.quaternion);
            mesh.position.y = baseY + Math.sin(t * .9 + index * 1.7) * .07;
          });
          decorations.forEach((item, index) => {
            item.quaternion.copy(camera.quaternion);
            item.rotation.z += Math.sin(t * 1.6 + index) * .12;
          });
          portal.scale.setScalar(1 + Math.max(0, t - (FLIGHT_ARRIVAL_MS / 1000 - .8)) * .55);
          renderer.render(scene, camera);
        }
        frame = window.requestAnimationFrame(draw);
      } catch {
        cleanup();
        onFailure();
      }
    };
    draw();
    return cleanup;
  } catch (error) {
    cleanup();
    throw error;
  }
}
