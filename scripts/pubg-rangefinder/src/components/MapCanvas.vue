<script lang = 'ts'>
import markerSvg from '@/assets/svg/map-marker.svg';
import gridBg from '@/assets/svg/microgrid.svg';
import type { ICoords } from '@/libs/types';
import { calcDistance, getMiddlePoint } from '@/libs/distance';
import { getMapParams } from '@/libs/mapsParams';

import PulseLoader from 'vue-spinner/src/PulseLoader.vue'

declare interface BaseComponentData {
  currentMap: string;
  currentZoom: number;
  wrapper: HTMLDivElement | null;
  canvas: HTMLCanvasElement | null;
  context: CanvasRenderingContext2D | null;
  image: HTMLImageElement | null;
  backgroundImg: HTMLImageElement | null;
  markerImg: HTMLImageElement | null;
  gridImage: HTMLImageElement | null;
  dragging: boolean;
  movingMarker: number | null;
  touchStart: ICoords;
  offset: ICoords;
  currentOffset: ICoords;
  coordsStart: ICoords;
  dots: Array<ICoords>;
  maploading: boolean;
  loadError: boolean;
  disposed: boolean;
  resizeObserver: ResizeObserver | null;
  helpSeen: boolean;
  helpOpen: boolean;
  tipVisible: boolean;
  tipTimer: number | null;
}

const emptyCoords: ICoords = { x: 0, y: 0 };

const [MIN_ZOOM, MAX_ZOOM, ZOOM_STEP] = [0.2, 1.5, 0.1];

// One flag for the whole tool: reading the guide on one map covers all of them.
const HELP_SEEN_KEY = 'rangefinder-help-seen';
const TIP_DURATION_MS = 5000;

const loadImage = (src: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error(`Failed to load image: ${src}`));
  image.src = src;
});

const readHelpSeen = () => {
  try {
    return window.localStorage.getItem(HELP_SEEN_KEY) === 'true';
  } catch {
    // Private mode or blocked storage: treat as a first visit, never fail.
    return false;
  }
};

const writeHelpSeen = () => {
  try {
    window.localStorage.setItem(HELP_SEEN_KEY, 'true');
  } catch {
    // The guide still opens on demand when storage is unavailable.
  }
};

export default {
  props: {
    mapName: {
      type: String,
      required: true,
    }
  },
  data(): BaseComponentData {
    const helpSeen = readHelpSeen();

    return {
      currentMap: this.mapName,
      currentZoom: 0,
      wrapper: null,
      canvas: null,
      context: null,
      image: null,
      backgroundImg: null,
      markerImg: null,
      gridImage: null,
      dragging: false,
      movingMarker: null,
      touchStart: { ...emptyCoords },
      offset: { ...emptyCoords },
      currentOffset: { ...emptyCoords },
      coordsStart: { ...emptyCoords },
      dots: [],
      maploading: true,
      loadError: false,
      disposed: false,
      resizeObserver: null,
      helpSeen,
      helpOpen: !helpSeen,
      tipVisible: false,
      tipTimer: null
    }
  },
  async mounted() {
    const mapParams = getMapParams(this.mapName);
    if (!mapParams) return;

    this.currentZoom = mapParams.defaultZoom;

    this.wrapper = this.$refs.canvaWrapperRef as HTMLDivElement;
    this.canvas = this.$refs.canvaRef as HTMLCanvasElement;
    this.context = this.canvas.getContext('2d');

    this.resizeObserver = new ResizeObserver(() => this.resizeCanvas());
    this.resizeObserver.observe(this.wrapper);

    try {
      const [image, markerImg, backgroundImg, gridImage] = await Promise.all([
        loadImage(mapParams.layout), loadImage(markerSvg), loadImage(gridBg), loadImage(mapParams.grid),
      ]);
      if (this.disposed) return;
      this.image = image;
      this.markerImg = markerImg;
      this.backgroundImg = backgroundImg;
      this.gridImage = gridImage;
      this.maploading = false;
      this.resizeCanvas(true);
      this.startTipTimer();
    } catch {
      if (!this.disposed) this.loadError = true;
    }
  },
  beforeUnmount() {
    this.disposed = true;
    this.resizeObserver?.disconnect();
    if (this.tipTimer !== null) window.clearTimeout(this.tipTimer);
  },
  methods: {
    resizeCanvas(force = false) {
      if (this.disposed || this.maploading || !this.canvas || !this.wrapper || !this.context) return;
      const width = this.wrapper.clientWidth;
      const height = this.wrapper.clientHeight;
      if (!width || !height) return;
      if (!force && this.canvas.width === width && this.canvas.height === height) return;

      this.canvas.width = width;
      this.canvas.height = height;
      this.dragging = false;
      this.movingMarker = null;
      this.offset = { ...this.currentOffset };
      this.setZoom();
      // Markers remain in map coordinates; resizing only changes the viewport.
      this.draw();
    },
    drawBackground() {
      const context = this.canvas?.getContext("2d");
      context!.clearRect(0, 0, this.canvas!.width / this.currentZoom, this.canvas!.height / this.currentZoom);
      context!.drawImage(this.backgroundImg!, 0, 0, this.canvas!.width / this.currentZoom, this.canvas!.height / this.currentZoom);
    },

    setZoom() {
      const context = this.canvas?.getContext("2d");
      context!.setTransform(1, 0, 0, 1, 0, 0);
      context!.scale(this.currentZoom, this.currentZoom);
    },

    draw() {
      if (this.disposed || this.maploading) return;
      this.drawBackground();

      const canvas = this.$refs.canvaRef as HTMLCanvasElement;
      const context = canvas?.getContext("2d");

      const x = (canvas!.width / this.currentZoom - this.image!.width) / 2;
      const y = (canvas!.height / this.currentZoom - this.image!.height) / 2;

      this.coordsStart = {
        x: x - this.currentOffset.x / this.currentZoom,
        y: y - this.currentOffset.y / this.currentZoom,
      };

      context!.drawImage(
        this.image!,
        this.coordsStart.x,
        this.coordsStart.y,
      );

      context!.drawImage(
        this.gridImage!,
        this.coordsStart.x,
        this.coordsStart.y,
      );

      this.drawMarks();
    },

    drawMarks() {
      for (const dot of this.dots) {
        this.context!.drawImage(
          this.markerImg!,
          this.coordsStart.x + dot.x - this.markerImg!.width / this.currentZoom / 2,
          this.coordsStart.y + dot.y - this.markerImg!.height / this.currentZoom,

          this.markerImg!.width / this.currentZoom,
          this.markerImg!.height / this.currentZoom
        );
      }

      if (this.dots.length === 2) {
        const range = calcDistance(this.dots);
        this.drawLine();
        this.drawRangeValue(range);
      }
    },

    drawLine() {
      this.context!.beginPath();
      this.context!.moveTo(this.coordsStart.x + this.dots[0].x, this.coordsStart.y + this.dots[0].y);
      this.context!.lineTo(this.coordsStart.x + this.dots[1].x, this.coordsStart.y + this.dots[1].y);
      this.context!.strokeStyle = "yellow";
      this.context!.lineWidth = 1.5 / this.currentZoom;
      this.context!.stroke();
    },

    drawRangeValue(distance: number) {
      const middlePoint = getMiddlePoint(this.dots);
      if (!middlePoint) return;

      const labelPos: ICoords = {
        x: this.coordsStart.x + middlePoint.x - 30 / this.currentZoom,
        y: this.coordsStart.y + middlePoint.y + 10 / this.currentZoom
      }

      const labelWidth = distance > 999 ? 80 : 65;

      const path = new Path2D();
      path.rect(
        labelPos.x - 5 / this.currentZoom,
        labelPos.y - 25 / this.currentZoom,
        labelWidth / this.currentZoom,
        30 / this.currentZoom
      );

      this.context!.fillStyle = "gray";
      this.context!.shadowBlur = 20;
      this.context!.shadowColor = "black";
      this.context!.fill(path);
      this.context!.shadowBlur = 0;

      const textSize = (28 / this.currentZoom).toFixed(0);

      this.context!.font = `${textSize}px Verdana`;
      this.context!.fillStyle = "yellow";
      this.context!.fillText(distance.toFixed(0), labelPos.x, labelPos.y);
    },

    placeMarks(coords: ICoords) {
      if (this.dots.length < 2) {
        this.dots.push(coords);
        this.drawMarks();
      }
      else {
        this.dots = [coords];
        this.draw();
      }
    },

    moveMarker(index: number, coords: ICoords) {
      // TODO: need optimizations
      this.dots[index] = coords;
      this.draw();
    },

    handleZoom(direction: 'inc' | 'dec') {
      if (this.disposed || this.maploading) return;
      const limit = direction === "inc" ? MAX_ZOOM : MIN_ZOOM;
      if (this.currentZoom === limit) return;

      const delta = direction === "inc" ? ZOOM_STEP : -ZOOM_STEP;
      this.currentZoom = +(this.currentZoom + delta).toFixed(2);

      this.setZoom();
      this.draw();
    },

    incZoom() {
      this.handleZoom('inc');
    },

    decZoom() {
      this.handleZoom('dec');
    },

    startTipTimer() {
      if (this.helpSeen) return;

      this.tipVisible = true;
      if (this.tipTimer !== null) window.clearTimeout(this.tipTimer);
      this.tipTimer = window.setTimeout(() => {
        this.tipVisible = false;
        this.tipTimer = null;
      }, TIP_DURATION_MS);
    },

    hideTip() {
      if (this.tipTimer !== null) {
        window.clearTimeout(this.tipTimer);
        this.tipTimer = null;
      }
      this.tipVisible = false;
    },

    openHelp() {
      this.helpOpen = true;
    },

    dismissHelp() {
      writeHelpSeen();
      this.helpSeen = true;
      this.helpOpen = false;
      this.hideTip();
    },

    getClickCoordsOverCanvas(coords: ICoords) {
      const boundingRect = this.canvas!.getBoundingClientRect();

      const clickCoords: ICoords = {
        x: -this.coordsStart.x + (coords.x - boundingRect.x) / this.currentZoom,
        y: -this.coordsStart.y + (coords.y - boundingRect.y) / this.currentZoom
      }

      return clickCoords;
    },

    getMarkerUnderCursor(coords: ICoords): number | null {

      const clickCoords = this.getClickCoordsOverCanvas(coords);

      for (const [index, dot] of this.dots.entries()) {
        if (
          clickCoords.x >= dot.x - this.markerImg!.width / this.currentZoom / 2
          &&
          clickCoords.x <= dot.x + this.markerImg!.width / this.currentZoom / 2
          &&
          clickCoords.y >= dot.y - this.markerImg!.height / this.currentZoom
          &&
          clickCoords.y <= dot.y

        ) return index;
      }

      return null;
    },


    handleWheel(event: WheelEvent) {
      if (this.dragging) return;
      const { deltaY } = event;
      (deltaY > 0) ? this.decZoom() : this.incZoom();
    },

    handleMouseDown(event: PointerEvent) {
      if (this.disposed || this.maploading) return;
      if (event.button == 0) {

        if (this.dots.length > 0) {

          const markerUnderCursor = this.getMarkerUnderCursor({ x: event.clientX, y: event.clientY });

          if (markerUnderCursor !== null) {
            this.movingMarker = markerUnderCursor;
            return;
          }

        }

        this.touchStart.x = event.clientX;
        this.touchStart.y = event.clientY;
        this.dragging = true;

      }
      else if (event.button == 2) {
        const boundingRect = this.canvas!.getBoundingClientRect();

        const dotCoords: ICoords = {
          x: -this.coordsStart.x + (event.clientX - boundingRect.x) / this.currentZoom,
          y: -this.coordsStart.y + (event.clientY - boundingRect.y) / this.currentZoom
        }

        // The first real measurement retires the first-run hint immediately.
        this.hideTip();

        this.placeMarks(dotCoords);
      }
    },

    handleMouseUp() {
      this.dragging = false;
      this.movingMarker = null;
      this.offset.x = this.currentOffset.x;
      this.offset.y = this.currentOffset.y;
    },

    disableContextMenu(event: MouseEvent) {
      event.preventDefault();
    },

    handleMouseMove(event: PointerEvent) {
      if (this.disposed || this.maploading) return;
      if (this.dragging) {

        const currentOffset: ICoords = {
          x: this.offset.x + (this.touchStart.x - event.clientX) / this.currentZoom,
          y: this.offset.y + (this.touchStart.y - event.clientY) / this.currentZoom
        }

        // Stick image to canvas borders ::

        // const deltaPos = {
        //   x: (this.canvas!.width / this.currentZoom - this.image!.width) / 2 - currentOffset.x / this.currentZoom,
        //   y: (this.canvas!.height / this.currentZoom - this.image!.height) / 2 - currentOffset.y / this.currentZoom
        // }

        // const rightCorner = {
        //   x: (this.image!.width - this.wrapper!.offsetWidth / this.currentZoom),
        //   y: (this.image!.height - this.wrapper!.offsetHeight / this.currentZoom)
        // }

        // if (deltaPos.x > 0 || (rightCorner.x + deltaPos.x) < 0) {
        //   currentOffset.x = this.currentOffset.x;
        // }
        // if (deltaPos.y > 0 || (rightCorner.y + deltaPos.y) < 0) {
        //   currentOffset.y = this.currentOffset.y;
        // }

        // Sticky image end -----------------------

        this.currentOffset = currentOffset;
        this.draw();

      } else if (this.movingMarker !== null) {
        const coordsUnderCursor = this.getClickCoordsOverCanvas({ x: event.clientX, y: event.clientY });
        this.moveMarker(this.movingMarker, coordsUnderCursor);
      }

    },
  },
  components: {
    PulseLoader
  }
}
</script>

<template>
<div class="map__wrapper">
  <div class="map__loader" v-if="maploading">
    <p v-if="loadError" role="alert">地图加载失败，请刷新重试</p>
    <pulse-loader v-else :loading="maploading"></pulse-loader>
  </div>
  <div class="map__canvas" ref = "canvaWrapperRef" >
    <canvas
      @contextmenu="disableContextMenu"
      @pointerdown="handleMouseDown"
      @pointerup="handleMouseUp"
      @pointermove="handleMouseMove"
      @wheel="handleWheel"
      ref = "canvaRef"
    ></canvas>

    <!-- Overlays: absolutely positioned, so the canvas never changes size. -->
    <aside v-if="helpOpen" class="map-help" aria-label="测距工具使用方法">
      <h2 class="map-help__title">测距工具使用方法</h2>
      <ul class="map-help__list">
        <li><span class="map-help__key">右键点击地图</span><span class="map-help__desc">放置测距点</span></li>
        <li><span class="map-help__key">再次右键</span><span class="map-help__desc">放置第二个点并计算距离</span></li>
        <li><span class="map-help__key">按住左键拖动</span><span class="map-help__desc">移动地图</span></li>
        <li><span class="map-help__key">滚动鼠标滚轮</span><span class="map-help__desc">缩放地图</span></li>
        <li><span class="map-help__key">拖动标记</span><span class="map-help__desc">调整测量位置</span></li>
      </ul>
      <p class="map-help__note">
        读数为<strong>水平距离</strong>，未含高度差修正。目标高于你时实际所需刻度要调大，低于你时要调小；高度差越大偏差越明显。
      </p>
      <button type="button" class="map-help__ok" @click="dismissHelp">知道了</button>
    </aside>
    <button v-else type="button" class="map-help-toggle" aria-label="打开使用帮助" @click="openHelp">
      <span class="map-help-toggle__mark" aria-hidden="true">？</span>使用帮助
    </button>

    <div class="map_buttons" role="group" aria-label="缩放地图">
      <button type="button" @click="incZoom" :disabled="maploading" class="map_bttn" aria-label="放大地图">+</button>
      <button type="button" @click="decZoom" :disabled="maploading" class="map_bttn" aria-label="缩小地图">−</button>
    </div>

    <!-- Persistent accuracy declaration: stays visible after the guide is dismissed. -->
    <p class="map-note">读数为水平距离，未含高度差修正</p>

    <transition name="map-tip">
      <p v-if="tipVisible && !maploading" class="map-tip" role="status">右键地图放置测距点</p>
    </transition>
  </div>
</div>
</template>

<style scoped>
.map__loader{
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  width: 100%;
  position: absolute;
  z-index: 2;
  background: #eae7df;
}
.map__canvas{
  height: 100%;
  width: 100%;
  flex: 1 0 auto;
  min-height: 0;
}
.map__wrapper {
  flex: 1 0 auto;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  overflow: hidden;
}

/* Help entry and zoom share one floating-tool surface language. */
.map_buttons{
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--rf-surface);
  border: 1px solid var(--rf-border);
  border-radius: var(--rf-radius);
  box-shadow: var(--rf-shadow);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.map_bttn{
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  padding: 0;
  color: #fffaf0;
  background: none;
  border: 0;
  font: inherit;
  font-size: 22px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
}
.map_bttn + .map_bttn { border-top: 1px solid var(--rf-border); }
.map_bttn:hover { background: rgb(255 255 255 / 10%); }
.map_bttn:disabled { opacity: .45; cursor: wait; }

.map-help-toggle{
  position: absolute;
  top: 16px;
  left: 16px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 42px;
  padding: 0 14px;
  color: #fffaf0;
  background: var(--rf-surface);
  border: 1px solid var(--rf-border);
  border-radius: var(--rf-radius);
  box-shadow: var(--rf-shadow);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.map-help-toggle:hover { background: var(--rf-surface-hover); }
.map-help-toggle__mark { color: #f4d978; font-size: 15px; }

.map-help{
  position: absolute;
  top: 16px;
  left: 16px;
  z-index: 3;
  width: min(320px, calc(100% - 32px));
  padding: 14px 16px 14px;
  color: #fffaf0;
  background: var(--rf-surface);
  border: 1px solid var(--rf-border);
  border-radius: var(--rf-radius);
  box-shadow: var(--rf-shadow);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.map-help__title{
  margin: 0;
  font-size: 13px;
  font-weight: 800;
}
.map-help__list{
  display: grid;
  gap: 7px;
  margin: 11px 0 0;
  padding: 0;
  list-style: none;
}
.map-help__list li{
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.map-help__key{
  flex: none;
  min-width: 84px;
  color: #f4d978;
  font-size: 12px;
  font-weight: 700;
}
.map-help__desc{
  color: #c8d7d9;
  font-size: 12px;
  line-height: 1.5;
}
.map-help__note{
  margin: 12px 0 0;
  padding: 10px 0 0;
  color: #c8d7d9;
  border-top: 1px solid var(--rf-border);
  font-size: 12px;
  line-height: 1.6;
}
.map-help__note strong{ color: #f4d978; font-weight: 700; }
.map-help__ok{
  width: 100%;
  min-height: 34px;
  margin-top: 13px;
  color: #20363d;
  background: #f4d978;
  border: 1px solid #f4d978;
  border-radius: 7px;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.map-help__ok:hover { background: #ffe89a; }

/* Sits below the first-run tip so the two never overlap on narrow screens. */
.map-note{
  position: absolute;
  bottom: 18px;
  left: 50%;
  z-index: 3;
  margin: 0;
  padding: 6px 12px;
  color: #c8d7d9;
  background: rgb(20 20 20 / 62%);
  border: 1px solid var(--rf-border);
  border-radius: 999px;
  font-size: 11px;
  line-height: 1.4;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}

.map-tip{
  position: absolute;
  bottom: 56px;
  left: 50%;
  z-index: 3;
  margin: 0;
  padding: 8px 14px;
  color: #fffaf0;
  background: var(--rf-surface);
  border: 1px solid var(--rf-border);
  border-radius: 999px;
  box-shadow: var(--rf-shadow);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.map-tip-enter-active,
.map-tip-leave-active { transition: opacity 400ms ease; }
.map-tip-enter-from,
.map-tip-leave-to { opacity: 0; }

.map_bttn:focus-visible,
.map-help-toggle:focus-visible,
.map-help__ok:focus-visible{
  outline: 2px solid #f4d978;
  outline-offset: -2px;
}
</style>
