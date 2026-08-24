"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";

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

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;

    const draw = () => {
      frame = 0;
      const journeyRect = journey.getBoundingClientRect();
      const introPath = journey.querySelector<SVGPathElement>("[data-journey-order='0']");
      const timelinePath = journey.querySelector<SVGPathElement>("[data-journey-order='2']");
      const introMatrix = introPath?.getScreenCTM();
      const timelineMatrix = timelinePath?.getScreenCTM();
      if (!introPath || !timelinePath || !introMatrix || !timelineMatrix) return;

      const introLength = introPath.getTotalLength();
      const introEnd = introPath.getPointAtLength(introLength);
      const introBeforeEnd = introPath.getPointAtLength(Math.max(0, introLength - 8));
      const introEndScreen = new DOMPoint(introEnd.x, introEnd.y).matrixTransform(introMatrix);
      const introBeforeScreen = new DOMPoint(introBeforeEnd.x, introBeforeEnd.y).matrixTransform(introMatrix);
      const timelineStart = timelinePath.getPointAtLength(0);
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

      connector.setAttribute("viewBox", `0 0 ${journeyRect.width} ${journeyRect.height}`);
      connectorPath.setAttribute(
        "d",
        `M ${startX} ${startY} C ${startX + tangentX / tangentLength * firstHandle} ${startY + tangentY / tangentLength * firstHandle}, ${endX} ${endY - finalHandle}, ${endX} ${endY}`,
      );

      const paths = Array.from(journey.querySelectorAll<SVGPathElement>("[data-journey-segment]"))
        .filter((path) => path.getScreenCTM())
        .sort((a, b) => Number(a.dataset.journeyOrder) - Number(b.dataset.journeyOrder));
      if (!paths.length) return;

      const lengths = paths.map((path) => path.getTotalLength());
      const totalLength = lengths.reduce((total, length) => total + length, 0);
      const journeyTop = window.scrollY + journeyRect.top;
      const startScroll = Math.max(0, journeyTop - 110);
      const endScroll = Math.max(startScroll + 1, journeyTop + journeyRect.height - window.innerHeight * .68);
      const progress = reduceMotion
        ? 0
        : Math.min(1, Math.max(0, (window.scrollY - startScroll) / (endScroll - startScroll)));
      let remaining = progress * totalLength;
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
      const point = activePath.getPointAtLength(activeDistance);
      const screenPoint = new DOMPoint(point.x, point.y).matrixTransform(matrix);
      traveler.style.left = `${screenPoint.x - journeyRect.left}px`;
      traveler.style.top = `${screenPoint.y - journeyRect.top}px`;
      traveler.style.opacity = "1";
    };

    const requestDraw = () => {
      if (!frame) frame = window.requestAnimationFrame(draw);
    };
    draw();
    window.addEventListener("scroll", requestDraw, { passive: true });
    window.addEventListener("resize", requestDraw);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", requestDraw);
      window.removeEventListener("resize", requestDraw);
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
        <span>
          <Image src="/images/timeline-traveler.png" alt="" width={58} height={58} sizes="58px" />
        </span>
      </span>
    </>
  );
}
