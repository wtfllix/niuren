import Link from "next/link";
import { MapPin } from "lucide-react";

export type HomeDynamicItem = {
  id: string;
  title: string;
  date: string;
  summary: string;
  location?: string;
};

export function HomeDynamicsCard({ events }: { events: HomeDynamicItem[] }) {
  return (
    <section className="home-dash-card home-dash-dynamics" aria-labelledby="home-dynamics-title">
      <header className="home-dash-section-head">
        <div>
          <h2 id="home-dynamics-title">牛棚动态</h2>
          <p className="home-dash-section-sub">最近户外行程 · 点击直达路线图</p>
        </div>
      </header>

      {events.length > 0 ? (
        <ul className="home-dynamics-list">
          {events.map((event) => (
            <li key={event.id}>
              <Link
                href={`/journey?event=${encodeURIComponent(event.id)}`}
                className="home-dynamics-item"
                data-dynamic-event-id={event.id}
              >
                <span className="home-dynamics-meta">
                  <time dateTime={event.date}>{event.date.replaceAll("-", ".")}</time>
                  {event.location ? (
                    <span className="home-dynamics-loc">
                      <MapPin size={11} aria-hidden="true" />
                      <span>{event.location}</span>
                    </span>
                  ) : null}
                </span>
                <strong className="home-dynamics-title">{event.title}</strong>
                <span className="home-dynamics-summary">{event.summary}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="home-dash-empty">暂时还没有记录户外动态。</p>
      )}
    </section>
  );
}
