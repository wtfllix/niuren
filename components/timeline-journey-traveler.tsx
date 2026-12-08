"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { shouldOccludeTimeMachine } from "@/lib/timeline-traveler-overlap";
import { ROUTE_TRANSITION_PROGRESS_EVENT } from "@/components/route-transition/route-transition-host";

const INTRO_REVEAL_DURATION = 1800;
const PATH_SAMPLES = 240;

type PathGeometry = {
  length: number;
  points: Array<{ x: number; y: number }>;
};

/**
 * 路径几何在滚动过程中是静态的：一次性采样后按弧长线性插值，
 * 避免每帧对 6000px 长的 SVG 路径重复 getTotalLength / getPointAtLength。
 */
function samplePathGeometry(path: SVGPathElement): PathGeometry {
  const length = path.getTotalLength();
  const steps = length > 0 ? PATH_SAMPLES : 1;
  const points: Array<{ x: number; y: number }> = [];
  for (let index = 0; index <= steps; index += 1) {
    const point = path.getPointAtLength((length * index) / steps);
    points.push({ x: point.x, y: point.y });
  }
  return { length, points };
}

function pointAtDistance(geometry: PathGeometry, distance: number) {
  const { length, points } = geometry;
  if (length <= 0 || points.length < 2) return points[0] ?? { x: 0, y: 0 };
  const ratio = Math.min(1, Math.max(0, distance / length));
  const position = ratio * (points.length - 1);
  const index = Math.floor(position);
  const nextIndex = Math.min(points.length - 1, index + 1);
  const fraction = position - index;
  const from = points[index];
  const to = points[nextIndex];
  return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
}

export function TimelineJourneyTraveler() {
  const travelerRef = useRef<HTMLSpanElement>(null);
  const connectorRef = useRef<SVGSVGElement>(null);
  const connectorPathRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    const traveler = travelerRef.current;
    const journey = traveler?.closest<HTMLElement>("[data-timeline-journey]");
    const connector = connectorRef.current;
    const connectorPath = connectorPathRef.current;
    if (!traveler || !journey || !connector || !connectorPath) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mobileQuery = window.matchMedia("(max-width: 820px)");
    let reduceMotion = motionQuery.matches;
    const occludeTargets = Array.from(
      journey.querySelectorAll<HTMLElement>(".time-machine-button, [data-traveler-occlude-target]"),
    ).map((element) => ({
      element,
      hidden: false,
      docBox: null as { left: number; top: number; width: number; height: number } | null,
    }));
    let previousPosition: { x: number; y: number } | null = null;
    const setTargetHidden = (target: (typeof occludeTargets)[number], hidden: boolean) => {
      if (target.hidden === hidden) return;
      target.hidden = hidden;
      const { element } = target;
      if (hidden) {
        if (element.contains(document.activeElement)) {
          const heading = journey.querySelector<HTMLElement>("#home-title");
          if (heading) {
            const previousTabIndex = heading.getAttribute("tabindex");
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
            if (previousTabIndex === null) heading.removeAttribute("tabindex");
            else heading.setAttribute("tabindex", previousTabIndex);
          } else element.blur();
        }
        element.dataset.travelerOccluded = "true";
        element.inert = true;
        element.setAttribute("aria-hidden", "true");
      } else {
        delete element.dataset.travelerOccluded;
        element.inert = false;
        element.removeAttribute("aria-hidden");
      }
    };
    const setAllTargetsVisible = () => {
      for (const target of occludeTargets) setTargetHidden(target, false);
    };
    const geometryCache = new Map<SVGPathElement, PathGeometry>();
    const geometryFor = (path: SVGPathElement) => {
      let geometry = geometryCache.get(path);
      if (!geometry) {
        geometry = samplePathGeometry(path);
        geometryCache.set(path, geometry);
      }
      return geometry;
    };
    // 写入去重：只有目标值真正变化时才碰 DOM，避免每帧重复写同样的 opacity / 终点状态。
    const pathState = new Map<SVGPathElement, { offset: string; opacity: string }>();
    const travelerState = { x: Number.NaN, y: Number.NaN, opacity: "" };
    let disposed = false;
    let travelerBox = { width: 0, height: 0, offsetX: 0, offsetY: 0 };

    // 只在挂载 / resize / 字体就绪时读取布局，避免每帧在写入样式后读 DOM 造成强制同步布局。
    const measureLayout = () => {
      if (disposed) return;
      const rect = traveler.getBoundingClientRect();
      const matrix = new DOMMatrixReadOnly(getComputedStyle(traveler).transform);
      travelerBox = { width: rect.width, height: rect.height, offsetX: matrix.m41, offsetY: matrix.m42 };
      for (const target of occludeTargets) {
        const targetRect = target.element.getBoundingClientRect();
        target.docBox = {
          left: targetRect.left + window.scrollX,
          top: targetRect.top + window.scrollY,
          width: targetRect.width,
          height: targetRect.height,
        };
      }
    };
    let connectorSignature = "";
    const resetWriteCache = () => {
      pathState.clear();
      travelerState.x = Number.NaN;
      travelerState.y = Number.NaN;
      travelerState.opacity = "";
      connectorSignature = "";
    };
    const POSITION_EPSILON = 0.2;
    let pageHidden = document.visibilityState !== "visible";
    let scrollFrame = 0;
    let introFrame = 0;
    const rtHost = journey.closest<HTMLElement>("[data-rt-host]");
    let transitionDriven = rtHost?.dataset.rtMode === "active";
    let introStartedAt: number | null = null;
    let introReveal = reduceMotion ? 1 : transitionDriven ? 0 : 0;

    const draw = () => {
      if (pageHidden) return;
      const journeyRect = journey.getBoundingClientRect();
      const introPath = journey.querySelector<SVGPathElement>("[data-journey-order='0']");
      const timelinePath = journey.querySelector<SVGPathElement>("[data-journey-order='2']");
      const introMatrix = introPath?.getScreenCTM();
      const timelineMatrix = timelinePath?.getScreenCTM();
      if (!introPath || !timelinePath || !introMatrix || !timelineMatrix) {
        setAllTargetsVisible();
        return;
      }

      const introGeometry = geometryFor(introPath);
      const introLength = introGeometry.length;
      const introEnd = pointAtDistance(introGeometry, introLength);
      const introBeforeEnd = pointAtDistance(introGeometry, Math.max(0, introLength - 8));
      const introEndScreen = new DOMPoint(introEnd.x, introEnd.y).matrixTransform(introMatrix);
      const introBeforeScreen = new DOMPoint(introBeforeEnd.x, introBeforeEnd.y).matrixTransform(introMatrix);
      const timelineStart = pointAtDistance(geometryFor(timelinePath), 0);
      const timelineStartScreen = new DOMPoint(timelineStart.x, timelineStart.y).matrixTransform(timelineMatrix);
      const startX = introEndScreen.x - journeyRect.left;
      const startY = introEndScreen.y - journeyRect.top;
      const endX = timelineStartScreen.x - journeyRect.left;
      const endY = timelineStartScreen.y - journeyRect.top;
      const tangentX = introEndScreen.x - introBeforeScreen.x;
      const tangentY = introEndScreen.y - introBeforeScreen.y;
      const tangentLength = Math.max(1, Math.hypot(tangentX, tangentY));
      const gap = Math.max(80, endY - startY);
      const firstHandle = Math.min(90, gap * .32);
      const finalHandle = Math.min(120, gap * .35);

      const viewBox = `0 0 ${journeyRect.width} ${journeyRect.height}`;
      const connectorData = `M ${startX} ${startY} C ${startX + tangentX / tangentLength * firstHandle} ${startY + tangentY / tangentLength * firstHandle}, ${endX} ${endY - finalHandle}, ${endX} ${endY}`;
      const signature = `${viewBox}|${connectorData}`;
      if (signature !== connectorSignature) {
        connector.setAttribute("viewBox", viewBox);
        connectorPath.setAttribute("d", connectorData);
        connectorSignature = signature;
      }

      const paths = Array.from(journey.querySelectorAll<SVGPathElement>("[data-journey-segment]"))
        .filter((path) => path.getScreenCTM())
        .sort((a, b) => Number(a.dataset.journeyOrder) - Number(b.dataset.journeyOrder));
      if (!paths.length) return;

      const lengths = paths.map((path) => geometryFor(path).length);
      const totalLength = lengths.reduce((total, length) => total + length, 0);
      const journeyTop = window.scrollY + journeyRect.top;
      const startScroll = Math.max(0, journeyTop - 110);
      const endScroll = Math.max(startScroll + 1, journeyTop + journeyRect.height - window.innerHeight * .68);
      const progress = Math.min(1, Math.max(0, (window.scrollY - startScroll) / (endScroll - startScroll)));

      // 完全离开视口且已到稳定终点（顶部=0、底部=1）时不再计算与写入；
      // 反向滚动进入时 rect 会重新进入视口，draw 立即恢复。
      const fullyBelowViewport = journeyRect.top > window.innerHeight;
      const fullyAboveViewport = journeyRect.bottom < 0;
      if ((fullyBelowViewport && progress <= 0) || (fullyAboveViewport && progress >= 1)) return;
      const introSegmentLength = lengths[0] ?? 0;
      const revealedIntroDistance = introReveal * introSegmentLength;
      const routeDistance = revealedIntroDistance + progress * (totalLength - revealedIntroDistance);
      let completedLength = 0;
      paths.forEach((path, index) => {
        const segmentProgress = Math.min(1, Math.max(0, (routeDistance - completedLength) / lengths[index]));
        const offset = (1 - segmentProgress).toFixed(5);
        const opacity = segmentProgress > 0 ? "1" : "0";
        const previous = pathState.get(path);
        if (!previous || previous.offset !== offset) path.style.strokeDashoffset = offset;
        if (!previous || previous.opacity !== opacity) path.style.opacity = opacity;
        if (!previous || previous.offset !== offset || previous.opacity !== opacity) {
          pathState.set(path, { offset, opacity });
        }
        completedLength += lengths[index];
      });

      let remaining = routeDistance;
      let activePath = paths[paths.length - 1];
      let activeDistance = lengths[lengths.length - 1];

      for (let index = 0; index < paths.length; index += 1) {
        if (remaining <= lengths[index]) {
          activePath = paths[index];
          activeDistance = remaining;
          break;
        }
        remaining -= lengths[index];
      }

      const matrix = activePath.getScreenCTM();
      if (!matrix) return;
      const point = pointAtDistance(geometryFor(activePath), activeDistance);
      const screenPoint = new DOMPoint(point.x, point.y).matrixTransform(matrix);
      const nextLeft = screenPoint.x - journeyRect.left;
      const nextTop = screenPoint.y - journeyRect.top;
      // 位移只走合成（translate 属性参与 transform 矩阵），不写 left/top 触发布局。
      if (!(Math.abs(nextLeft - travelerState.x) < POSITION_EPSILON) || !(Math.abs(nextTop - travelerState.y) < POSITION_EPSILON)) {
        traveler.style.translate = `${nextLeft}px ${nextTop}px`;
        travelerState.x = nextLeft;
        travelerState.y = nextTop;
      }
      if (travelerState.opacity !== "1") {
        traveler.style.opacity = "1";
        travelerState.opacity = "1";
      }
      const position = { x: nextLeft, y: nextTop };
      const moved = previousPosition !== null
        && Math.hypot(position.x - previousPosition.x, position.y - previousPosition.y) > .5;
      previousPosition = position;
      // Intro motion and its parked endpoint never hide the entries. Detect
      // actual passage only after the car leaves the Hero for the timeline.
      if (reduceMotion || mobileQuery.matches || activePath === introPath || !occludeTargets.length) {
        setAllTargetsVisible();
      } else {
        const carLeft = journeyRect.left + nextLeft + travelerBox.offsetX;
        const carTop = journeyRect.top + nextTop + travelerBox.offsetY;
        const carBounds = {
          left: carLeft,
          top: carTop,
          width: travelerBox.width,
          height: travelerBox.height,
          right: carLeft + travelerBox.width,
          bottom: carTop + travelerBox.height,
        };
        for (const target of occludeTargets) {
          if (!target.docBox) continue;
          if (!moved && !target.hidden) continue;
          const targetBounds = {
            left: target.docBox.left - window.scrollX,
            top: target.docBox.top - window.scrollY,
            width: target.docBox.width,
            height: target.docBox.height,
            right: target.docBox.left - window.scrollX + target.docBox.width,
            bottom: target.docBox.top - window.scrollY + target.docBox.height,
          };
          setTargetHidden(target, shouldOccludeTimeMachine(carBounds, targetBounds, target.hidden));
        }
      }
    };

    const invalidateGeometry = () => {
      geometryCache.clear();
      resetWriteCache();
      measureLayout();
    };

    const requestDraw = () => {
      if (pageHidden) return;
      if (!scrollFrame) {
        scrollFrame = window.requestAnimationFrame(() => {
          scrollFrame = 0;
          draw();
        });
      }
    };

    const handleVisibility = () => {
      const hidden = document.visibilityState !== "visible";
      if (hidden === pageHidden) return;
      pageHidden = hidden;
      if (hidden) {
        if (scrollFrame) {
          window.cancelAnimationFrame(scrollFrame);
          scrollFrame = 0;
        }
        return;
      }
      // 回到可见：清空写入缓存并按当前滚动位置重新同步，避免使用隐藏期间的旧值。
      resetWriteCache();
      requestDraw();
    };

    const revealIntro = (timestamp: number) => {
      if (introStartedAt === null) introStartedAt = timestamp;
      const elapsed = Math.min(1, (timestamp - introStartedAt) / INTRO_REVEAL_DURATION);
      introReveal = 1 - Math.pow(1 - elapsed, 3);
      draw();
      if (elapsed < 1) introFrame = window.requestAnimationFrame(revealIntro);
    };

    const handleRouteTransition = (event: Event) => {
      const detail = (
        event as CustomEvent<{ active: boolean; reveal: number; phase: string }>
      ).detail;
      if (!detail) return;
      if (detail.active) {
        transitionDriven = true;
        if (introFrame) {
          window.cancelAnimationFrame(introFrame);
          introFrame = 0;
        }
        introReveal = Math.min(1, Math.max(0, detail.reveal));
        requestDraw();
      } else if (transitionDriven) {
        transitionDriven = false;
        introReveal = 1;
        invalidateGeometry();
        requestDraw();
      }
    };

    measureLayout();
    draw();
    if (!reduceMotion && !transitionDriven) introFrame = window.requestAnimationFrame(revealIntro);
    // 字体加载会改变按钮位置：就绪后重新测量一次。
    void document.fonts?.ready.then(() => { if (disposed) return; measureLayout(); requestDraw(); }).catch(() => {});
    const handleResize = () => {
      invalidateGeometry();
      requestDraw();
    };
    window.addEventListener("scroll", requestDraw, { passive: true });
    window.addEventListener("resize", handleResize);
    window.addEventListener(ROUTE_TRANSITION_PROGRESS_EVENT, handleRouteTransition);
    document.addEventListener("visibilitychange", handleVisibility);
    const handlePreferences = () => {
      reduceMotion = motionQuery.matches;
      if (reduceMotion || mobileQuery.matches) setAllTargetsVisible();
      if (reduceMotion) {
        window.cancelAnimationFrame(introFrame);
        introReveal = 1;
      }
      invalidateGeometry();
      requestDraw();
    };
    motionQuery.addEventListener("change", handlePreferences);
    mobileQuery.addEventListener("change", handlePreferences);
    return () => {
      disposed = true;
      if (scrollFrame) window.cancelAnimationFrame(scrollFrame);
      if (introFrame) window.cancelAnimationFrame(introFrame);
      window.removeEventListener("scroll", requestDraw);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener(ROUTE_TRANSITION_PROGRESS_EVENT, handleRouteTransition);
      document.removeEventListener("visibilitychange", handleVisibility);
      motionQuery.removeEventListener("change", handlePreferences);
      mobileQuery.removeEventListener("change", handlePreferences);
      setAllTargetsVisible();
    };
  }, []);

  return (
    <>
      <svg ref={connectorRef} className="journey-connector" preserveAspectRatio="none" aria-hidden="true">
        <path
          ref={connectorPathRef}
          data-journey-segment
          data-journey-order="1"
          className="journey-connector-line"
          pathLength="1"
        />
      </svg>
      <span ref={travelerRef} className="timeline-traveler" aria-hidden="true">
        <Image src="/images/timeline-traveler-car.png" alt="" width={96} height={96} sizes="96px" />
      </span>
    </>
  );
}
