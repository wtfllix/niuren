import Link from "next/link";
import { ArrowUpRight, CalendarCheck, Coins, MessageSquareText, Radio, Star, StickyNote } from "lucide-react";
import { COMPANION_POINT_SECONDS } from "@/lib/companion/config";
import { FIRST_NOTE_REWARD_TARGET, interactionRewardRule } from "@/lib/interaction-rewards";

const checkinPoints = interactionRewardRule("daily_checkin", "2026-01-01").amount;
const ratingPoints = interactionRewardRule("event_rating", "event").amount;
const commentPoints = interactionRewardRule("event_comment", "event").amount;
const notePoints = interactionRewardRule("niuren_note", FIRST_NOTE_REWARD_TARGET).amount;

const earningMethods = [
  {
    title: "直播陪伴", icon: Radio, points: "+1", frequency: `每 ${COMPANION_POINT_SECONDS} 秒`,
    description: `牛人开播时，登录并保持直播伴侣连接，有效陪伴每累计 ${COMPANION_POINT_SECONDS} 秒获得 1 积分。下播或连接中断期间暂停累计。`,
    href: "/companion", action: "打开直播伴侣",
  },
  {
    title: "每日打卡", icon: CalendarCheck, points: `+${checkinPoints}`, frequency: "每天一次",
    description: "首页打卡、直播助手打卡和进入直播伴侣的自动打卡共用当天奖励。按北京时间每日 0 点更新，同一天通过多个入口打卡只奖励一次。",
    href: "/", action: "去首页打卡",
  },
  {
    title: "活动评分", icon: Star, points: `+${ratingPoints}`, frequency: "每个活动一次",
    description: "登录后，在首页活动详情中首次提交评分即可获得。修改已有评分不重复奖励，给几颗星都不影响积分。",
    href: "/#timeline-title", action: "去看活动",
  },
  {
    title: "活动留言", icon: MessageSquareText, points: `+${commentPoints}`, frequency: "每个活动一次",
    description: "登录后，在活动详情中提交有效留言即可获得。同一活动追加留言或删除后重发，都不重复奖励。",
    href: "/#timeline-title", action: "去活动留言",
  },
  {
    title: "首次便利贴", icon: StickyNote, points: `+${notePoints}`, frequency: "每个账号终身一次",
    description: "登录后发布有效便利贴，尚未领取过此奖励的账号可获得一次积分。追加便利贴、跨天发布或删除后重发，都不重复奖励。",
    href: "/say", action: "去贴便利贴",
  },
];

export function AccountPointsGuide() {
  return <section className="account-band account-points-guide" aria-label="积分获取说明">
    <div className="account-points-intro">
      <Coins size={25} aria-hidden="true" />
      <div><h3>陪伴与互动，都能攒积分</h3><p>登录账号后参与下方活动，积分会自动记入你的账号。可在直播伴侣查看余额，并在公仔商店兑换喜欢的公仔。</p></div>
      <Link href="/companion">查看积分与商店<ArrowUpRight size={16} aria-hidden="true" /></Link>
    </div>
    <ul className="account-points-methods" aria-label="获取积分的方法">
      {earningMethods.map(({ title, icon: Icon, points, frequency, description, href, action }) => <li key={title}>
        <span className="account-points-icon"><Icon size={20} aria-hidden="true" /></span>
        <div className="account-points-method">
          <header><h3>{title}</h3><span>{frequency}</span></header>
          <p>{description}</p>
          <Link href={href}>{action}<ArrowUpRight size={14} aria-hidden="true" /></Link>
        </div>
        <strong className="account-points-amount">{points}<small>积分</small></strong>
      </li>)}
    </ul>
    <aside className="account-points-rules" aria-labelledby="account-points-rules-title">
      <h3 id="account-points-rules-title">领取规则</h3>
      <ul>
        <li>活动评分和活动留言分别计奖，同一活动合计最多获得 {ratingPoints + commentPoints} 积分；不同活动分别计算。</li>
        <li>请先登录再参与。游客互动保存到账号后，不会自动补发积分；历史互动需另行核实后补发。</li>
        <li>人物评分、人物留言、点赞、收藏和赛事竞猜目前不发积分。</li>
      </ul>
    </aside>
  </section>;
}
