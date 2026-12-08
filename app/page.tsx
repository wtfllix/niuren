import "./home-brand.css";
import { HomeLoginPrompt } from "@/components/account-controls";
import { HomeAccountProvider } from "@/components/home/home-account-context";
import { HomeDynamicsCard, type HomeDynamicItem } from "@/components/home/home-dynamics-card";
import { HomeHonorsCard } from "@/components/home/home-honors-card";
import { HomeJourneyEntry } from "@/components/home/home-journey-entry";
import { HomeQuickLinks } from "@/components/home/home-quick-links";
import { HomeWeeklyPickCard } from "@/components/home/home-weekly-pick-card";
import { HomeWelcomeCard } from "@/components/home/home-welcome-card";
import { HomeCinemaStrip } from "@/components/home-cinema-strip";
import { JsonLd } from "@/components/json-ld";
import { MomentReplay } from "@/components/moment-replay";
import { TimelineTimeMachine } from "@/components/timeline-time-machine";
import { homeMoments } from "@/lib/home-moments";
import { siteConfig } from "@/lib/site";
import { timelineEvents } from "@/lib/timeline-events";
import { timelineVideoTargets } from "@/lib/timeline-time-machine";
import { videos } from "@/lib/videos";
import { pickWeeklyVideo } from "@/lib/weekly-pick";

export const revalidate = 3600;

export default function HomePage() {
  const recentDynamicEvents: HomeDynamicItem[] = [...timelineEvents]
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3)
    .map((event) => ({
      id: event.id,
      title: event.title,
      date: event.date,
      summary: event.summary,
      location: event.location,
    }));

  const weeklyPick = pickWeeklyVideo(videos, new Date());

  return (
    <>
      <HomeLoginPrompt />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: siteConfig.name,
          url: siteConfig.url,
          description: siteConfig.description,
        }}
      />
      <div className="home-journey">
        <HomeAccountProvider>
          <section className="home-dashboard-shell" aria-label="三千牛棚首页看板">
            {/* 扁平 8 模块 DOM 顺序与移动端 V1.0 阅读/Tab 顺序一致，桌面端由 CSS Grid 定位，不使用 CSS order */}
            <div className="home-dashboard-grid">
              <HomeWelcomeCard />
              <div className="home-dash-carousel">
                <MomentReplay {...homeMoments} />
              </div>
              <HomeQuickLinks />
              <div className="home-dash-time-machine">
                <TimelineTimeMachine targets={timelineVideoTargets(timelineEvents)} />
              </div>
              <div className="home-dash-cinema">
                <HomeCinemaStrip />
              </div>
              <HomeDynamicsCard events={recentDynamicEvents} />
              <HomeHonorsCard />
              <HomeWeeklyPickCard initialPick={weeklyPick} />
            </div>
          </section>
          <HomeJourneyEntry />
        </HomeAccountProvider>
      </div>
    </>
  );
}
