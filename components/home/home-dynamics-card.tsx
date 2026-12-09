"use client";

import { useCallback, useState } from "react";
import { ChevronRight, MapPin } from "lucide-react";
import { TimelineEventModal } from "@/components/timeline-event-modal";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";
import styles from "./home-dynamics-card.module.css";

function parseDynamicDate(date: string): { day: string; yearMonth: string } {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(date.trim());
  if (match) {
    const [, year, month, day] = match;
    return {
      day: day.padStart(2, "0"),
      yearMonth: `${year}.${month.padStart(2, "0")}`,
    };
  }
  const normalized = date.replaceAll("-", ".");
  return { day: normalized, yearMonth: "" };
}

export function HomeDynamicsCard({ events }: { events: ResolvedTimelineEvent[] }) {
  const [selectedEvent, setSelectedEvent] = useState<ResolvedTimelineEvent | null>(null);
  const closeEventModal = useCallback(() => setSelectedEvent(null), []);

  return (
    <section
      className={`home-dash-card home-dash-dynamics ${styles.frame}`}
      aria-labelledby="home-dynamics-title"
    >
      <header className="home-dash-section-head">
        <div>
          <h2 id="home-dynamics-title">牛棚动态</h2>
          <p className="home-dash-section-sub">最近户外行程 · 点击查看详情</p>
        </div>
      </header>

      {events.length > 0 ? (
        <ul className="home-dynamics-list">
          {events.map((event) => {
            const { day, yearMonth } = parseDynamicDate(event.date);
            return (
              <li key={event.id} className="home-dynamics-entry">
                <button
                  type="button"
                  className="home-dynamics-item"
                  data-dynamic-event-id={event.id}
                  aria-haspopup="dialog"
                  onClick={() => setSelectedEvent(event)}
                >
                  <time className="home-dynamics-date" dateTime={event.date}>
                    <span className="home-dynamics-day">{day}</span>
                    {yearMonth ? <span className="home-dynamics-ym">{yearMonth}</span> : null}
                  </time>
                  <span className="home-dynamics-body">
                    {event.location ? (
                      <span className="home-dynamics-loc">
                        <MapPin size={11} strokeWidth={1.75} aria-hidden="true" />
                        <span>{event.location}</span>
                      </span>
                    ) : null}
                    <strong className="home-dynamics-title">{event.title}</strong>
                    <span className="home-dynamics-summary">{event.summary}</span>
                  </span>
                  <ChevronRight
                    className="home-dynamics-arrow"
                    size={15}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="home-dash-empty">暂时还没有记录户外动态。</p>
      )}

      {selectedEvent ? (
        <TimelineEventModal event={selectedEvent} onClose={closeEventModal} />
      ) : null}
    </section>
  );
}
