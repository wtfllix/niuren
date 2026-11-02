"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { shouldOccludeTimeMachine } from "@/lib/timeline-traveler-overlap";

const INTRO_REVEAL_DURATION = 1800;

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
    const machineButton = journey.querySelector<HTMLButtonElement>(".time-machine-button");
    let machineHidden = false;
    let previousPosition: { x: number; y: number } | null = null;
    const setMachineHidden = (hidden: boolean) => {
      if (!machineButton || machineHidden === hidden) return;
      machineHidden = hidden;
      if (hidden) {
        if (machineButton.contains(document.activeElement)) {
          const heading = journey.querySelector<HTMLElement>("#home-title");
          if (heading) {
            const previousTabIndex = heading.getAttribute("tabindex");
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
            if (previousTabIndex === null) heading.removeAttribute("tabindex");
            else heading.setAttribute("tabindex", previousTabIndex);
          } else machineButton.blur();
        }
        machineButton.dataset.travelerOccluded = "true";
        machineButton.inert = true;
        machineButton.setAttribute("aria-hidden", "true");
      } else {
        delete machineButton.dataset.travelerOccluded;
        machineButton.inert = false;
        machineButton.removeAttribute("aria-hidden");
      }
    };
    let scrollFrame = 0;
    let introFrame = 0;
    let introStartedAt: number | null = null;
    let introReveal = reduceMotion ? 1 : 0;

    const draw = () => {
      const journeyRect = journey.getBoundingClientRect();
      const introPath = journey.querySelector<SVGPathElement>("[data-journey-order='0']");
      const timelinePath = journey.querySelector<SVGPathElement>("[data-journey-order='2']");
      const introMatrix = introPath?.getScreenCTM();
      const timelineMatrix = timelinePath?.getScreenCTM();
      if (!introPath || !timelinePath || !introMatrix || !timelineMatrix) {
        setMachineHidden(false);
        return;
      }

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
      const connectorData = `M ${startX} ${startY} C ${startX + tangentX / tangentLength * firstHandle} ${startY + tangentY / tangentLength * firstHandle}, ${endX} ${endY - finalHandle}, ${endX} ${endY}`;
      connectorPath.setAttribute("d", connectorData);

      const paths = Array.from(journey.querySelectorAll<SVGPathElement>("[data-journey-segment]"))
        .filter((path) => path.getScreenCTM())
        .sort((a, b) => Number(a.dataset.journeyOrder) - Number(b.dataset.journeyOrder));
      if (!paths.length) return;

      const lengths = paths.map((path) => path.getTotalLength());
      const totalLength = lengths.reduce((total, length) => total + length, 0);
      const journeyTop = window.scrollY + journeyRect.top;
      const startScroll = Math.max(0, journeyTop - 110);
      const endScroll = Math.max(startScroll + 1, journeyTop + journeyRect.height - window.innerHeight * .68);
      const progress = Math.min(1, Math.max(0, (window.scrollY - startScroll) / (endScroll - startScroll)));
      const introSegmentLength = lengths[0] ?? 0;
      const revealedIntroDistance = introReveal * introSegmentLength;
      const routeDistance = revealedIntroDistance + progress * (totalLength - revealedIntroDistance);
      let completedLength = 0;
      paths.forEach((path, index) => {
        const segmentProgress = Math.min(1, Math.max(0, (routeDistance - completedLength) / lengths[index]));
        path.style.strokeDashoffset = String(1 - segmentProgress);
        path.style.opacity = segmentProgress > 0 ? "1" : "0";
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
      const point = activePath.getPointAtLength(activeDistance);
      const screenPoint = new DOMPoint(point.x, point.y).matrixTransform(matrix);
      traveler.style.left = `${screenPoint.x - journeyRect.left}px`;
      traveler.style.top = `${screenPoint.y - journeyRect.top}px`;
      traveler.style.opacity = "1";
      const position = { x: screenPoint.x - journeyRect.left, y: screenPoint.y - journeyRect.top };
      const moved = previousPosition !== null
        && Math.hypot(position.x - previousPosition.x, position.y - previousPosition.y) > .5;
      previousPosition = position;
      // Intro motion and its parked endpoint never hide the entry. Detect
      // actual passage only after the car leaves the Hero for the timeline.
      if (reduceMotion || mobileQuery.matches || activePath === introPath || !machineButton) {
        setMachineHidden(false);
      } else if (moved || machineHidden) {
        setMachineHidden(shouldOccludeTimeMachine(
          traveler.getBoundingClientRect(), machineButton.getBoundingClientRect(), machineHidden,
        ));
      }
    };

    const requestDraw = () => {
      if (!scrollFrame) {
        scrollFrame = window.requestAnimationFrame(() => {
          scrollFrame = 0;
          draw();
        });
      }
    };

    const revealIntro = (timestamp: number) => {
      if (introStartedAt === null) introStartedAt = timestamp;
      const elapsed = Math.min(1, (timestamp - introStartedAt) / INTRO_REVEAL_DURATION);
      introReveal = 1 - Math.pow(1 - elapsed, 3);
      draw();
      if (elapsed < 1) introFrame = window.requestAnimationFrame(revealIntro);
    };

    draw();
    if (!reduceMotion) introFrame = window.requestAnimationFrame(revealIntro);
    window.addEventListener("scroll", requestDraw, { passive: true });
    window.addEventListener("resize", requestDraw);
    const handlePreferences = () => {
      reduceMotion = motionQuery.matches;
      if (reduceMotion || mobileQuery.matches) setMachineHidden(false);
      if (reduceMotion) {
        window.cancelAnimationFrame(introFrame);
        introReveal = 1;
      }
      requestDraw();
    };
    motionQuery.addEventListener("change", handlePreferences);
    mobileQuery.addEventListener("change", handlePreferences);
    return () => {
      if (scrollFrame) window.cancelAnimationFrame(scrollFrame);
      if (introFrame) window.cancelAnimationFrame(introFrame);
      window.removeEventListener("scroll", requestDraw);
      window.removeEventListener("resize", requestDraw);
      motionQuery.removeEventListener("change", handlePreferences);
      mobileQuery.removeEventListener("change", handlePreferences);
      setMachineHidden(false);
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
