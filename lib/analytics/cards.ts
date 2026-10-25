import type { AnalyticsSnapshot } from "./queries";
import type {
  AnalyticsCard,
  AnalyticsGroup,
  AnalyticsKpi,
  AnalyticsPayload,
  AnalyticsSeries,
  AnalyticsSeriesPoint,
  CompanionSection,
} from "./types";

function points(rows: AnalyticsSeriesPoint[], dates: string[]): AnalyticsSeriesPoint[] {
  const map = new Map(rows.map((row) => [row.date, row.value]));
  return dates.map((date) => ({ date, value: map.get(date) ?? 0 }));
}

function sumSeries(...series: AnalyticsSeriesPoint[][]) {
  const result = new Map<string, number>();
  for (const row of series.flat()) result.set(row.date, (result.get(row.date) ?? 0) + row.value);
  return Array.from(result, ([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
}

function line(key: string, label: string, unit: string, values: AnalyticsSeriesPoint[]): AnalyticsSeries {
  return { key, label, unit, points: values };
}

function companionStatus(companion: CompanionSection) {
  return companion.authority.status === "unknown" ? "partial" as const : "ok" as const;
}

function companionNote(companion: CompanionSection) {
  if (companion.authority.status === "unknown") {
    return "直播权威状态未知：当前积分资格无法确认，仅展示会话在线与最近入账。";
  }
  if (companion.authority.status === "offline") {
    return "直播已结束：会话可能仍在线，但当前积分资格为 0；不要将会话在线当作积分活跃。";
  }
  return "四个口径分开：会话在线 / 当前场次 / 积分资格 / 实际入账。资格为 0 时不一定代表页面已关闭。";
}

function companionCard(companion: CompanionSection): AnalyticsCard {
  const { current, today, range, authority } = companion;
  return {
    key: "companion",
    title: "直播伴侣",
    eyebrow: "COMPANION",
    status: companionStatus(companion),
    primary: {
      label: authority.status === "unknown" ? "积分资格（未知）" : "当前积分资格",
      value: current.eligibleUsers,
      unit: "人",
    },
    secondary: [
      { label: "会话在线", value: current.activeUsers, unit: "人" },
      { label: "有效 Session", value: current.activeSessions, unit: "个" },
      { label: "当前场次", value: current.liveSessionUsers ?? "未知", unit: current.liveSessionUsers === null ? undefined : "人" },
      { label: "最近 2 分钟入账", value: current.issuedUsers, unit: "人" },
    ],
    details: [
      { label: "权威直播状态", value: authority.status === "live" ? "直播中" : authority.status === "offline" ? "已下播" : "未知" },
      { label: "暂停（offline）", value: current.pausedUsers, unit: "人" },
      { label: "未满足（unknown）", value: current.unknownUsers, unit: "人" },
      { label: "最近 2 分钟入账积分", value: current.issuedPoints, unit: "分" },
      { label: "今日有效用户", value: today.activeUsers, unit: "人" },
      { label: "今日打开用户", value: today.openedUsers, unit: "人" },
      { label: "今日新建 Session", value: today.sessions, unit: "个" },
      { label: "今日有效陪伴", value: today.seconds, unit: "秒" },
      { label: "今日陪伴积分（业务日）", value: today.points, unit: "分" },
      { label: "今日实际入账积分", value: today.issuedPoints, unit: "分" },
      { label: "今日人均有效陪伴", value: today.averageSeconds ?? "暂无", unit: today.averageSeconds === null ? undefined : "秒" },
      ...current.themes.map((theme) => ({ label: `主题 · ${theme.name}`, value: theme.users, unit: "人" })),
      { label: "今日达到积分上限", value: "暂不支持", note: "当前代码没有每日积分上限规则，不能统计此项。" },
      { label: "区间有效用户", value: range.users, unit: "人" },
      { label: "今日人均积分", value: today.activeUsers > 0 ? Math.round((today.points / today.activeUsers) * 100) / 100 : 0, unit: "分/人" },
    ],
    series: [
      line("users", "有效用户", "人", companion.series.users),
      line("seconds", "有效陪伴", "秒", companion.series.seconds),
      line("points", "陪伴积分（业务日）", "分", companion.series.points),
      line("issuedPoints", "实际入账积分", "分", companion.series.issuedPoints),
      line("sessions", "新建 Session", "个", companion.series.sessions),
    ],
    note: companionNote(companion),
  };
}

export function buildAnalyticsPayload(snapshot: AnalyticsSnapshot): AnalyticsPayload {
  const { range, users, traffic, map, companion, checkin, ratings, comments, notes, predictions, voice, store, announcements, danmu, operations } = snapshot;
  const dates = range.dates;
  const warnings: string[] = [];

  if (companion.authority.status === "unknown") warnings.push("直播权威状态未知，伴侣“当前积分资格”显示为未知。");
  if (companion.authority.status === "offline") warnings.push("直播已结束，伴侣“当前积分资格”为 0；会话在线数仍可能大于 0。");
  if (!danmu.available) warnings.push("弹幕监听器统计暂不可用，弹幕卡片不展示估算值。");
  if (map.unavailable) warnings.push("地图地区分布读取失败，仅展示登记总数。");
  if (!voice.enabled) warnings.push("牛棚语音当前未启用（VOICE_ENABLED 非 true），历史会话数据仍可查看。");
  if ((predictions.staleScores ?? 0) > 0) warnings.push("存在竞猜分数可能未重算的账号，请到赛事预测后台核对。");
  if (traffic.counter !== null && traffic.counter !== traffic.totalDevices) warnings.push("访客累计计数与访客明细不一致，页面以明细为准。");

  const interactionActions =
    checkin.todayActions + ratings.todayActions + comments.todayActions + notes.todayNotes + notes.todayLikes + predictions.todayActions;
  const rangeInteractionActions =
    checkin.rangeActions + ratings.rangeActions + comments.rangeActions + notes.rangeNotes + notes.rangeLikes + predictions.rangeActions;
  const interactionSeries = sumSeries(
    checkin.series.actions,
    ratings.series.actions,
    comments.series.actions,
    notes.series.notes,
    notes.series.likes,
    predictions.series,
  );

  // Historical metrics follow the selected range; current state and lifetime totals stay explicit.
  const period = range.key === "today" ? "今日" : range.label;
  const selectedValue = <T,>(todayValue: T, rangeValue: T): T => range.key === "today" ? todayValue : rangeValue;
  const registrations = users.series.reduce((sum, row) => sum + row.value, 0);

  const kpis: AnalyticsKpi[] = [
    {
      key: "new-users",
      label: `${period}新增注册用户`,
      value: selectedValue(users.today, registrations),
      unit: "人",
      note: "按 auth_users.createdAt 的北京时间所选自然日区间统计；删号会使历史回算减少。",
      status: "ok",
    },
    {
      key: "companion-eligible",
      label: "当前直播伴侣积分资格",
      value: companion.current.eligibleUsers,
      unit: "人",
      note: "直播权威状态为 live、心跳游标 75 秒内且场次匹配；未知时不为 0。",
      status: companion.authority.status === "unknown" ? "partial" : "ok",
    },
    {
      key: "checkin-users",
      label: `${period}签到人数`,
      value: selectedValue(checkin.todayUsers, checkin.rangeUsers),
      unit: "人",
      note: "user_checkins 去重账号；包含伴侣自动打卡。",
      status: "ok",
    },
    {
      key: "interaction-actions",
      label: `${period}功能互动次数`,
      value: selectedValue(interactionActions, rangeInteractionActions),
      unit: "次",
      note: "仅合计已覆盖功能：签到、事件评分、事件留言、便利贴发布/点赞、竞猜保存。不代表全站独立用户数。",
      status: "ok",
    },
  ];

  const audienceCards: AnalyticsCard[] = [
    {
      key: "users",
      title: "用户",
      eyebrow: "ACCOUNTS",
      status: "ok",
      primary: { label: `${period}新增注册`, value: selectedValue(users.today, registrations), unit: "人" },
      secondary: [
        { label: "注册总量", value: users.total, unit: "人" },
        { label: "昨日新增", value: users.yesterday, unit: "人" },
        { label: `${period}登录会话`, value: selectedValue(users.logins.todaySessions, users.logins.rangeSessions), unit: "个" },
      ],
      details: [
        { label: `${period}登录用户`, value: selectedValue(users.logins.todayUsers, users.logins.rangeUsers), unit: "人" },
        { label: "区间登录会话", value: users.logins.rangeSessions, unit: "个" },
        { label: "区间登录用户", value: users.logins.rangeUsers, unit: "人" },
        { label: "全站 DAU / 当前在线", value: "暂不支持", note: "没有页面访问、登录续期或在线心跳记录；不能用注册数或 30 天会话代替。" },
      ],
      series: [line("registrations", "新增注册", "人", points(users.series, dates)), line("logins", "登录会话", "个", points(users.logins.series, dates))],
      note: "注册总量含封禁账号；删号会使历史回算减少。登录数来自 auth_sessions.createdAt，登出/封禁会删除会话，只作参考，不能称为 DAU。",
    },
    {
      key: "traffic",
      title: "流量",
      eyebrow: "TRAFFIC",
      status: "partial",
      primary: { label: `${period}新访客设备`, value: selectedValue(traffic.todayNew, traffic.rangeNew), unit: "个" },
      secondary: [
        { label: "累计访客设备", value: traffic.totalDevices, unit: "个" },
        { label: "区间新设备", value: traffic.rangeNew, unit: "个" },
      ],
      details: [
        { label: "页面访问量（PV）", value: "暂不支持", note: "没有页面访问记录；Cloudflare 数据也不在应用内可按账号查询。" },
        { label: "独立访客（UV）", value: "暂不支持", note: "site_visitors 只记录浏览器首次访问，不能还原区间 UV。" },
        { label: "来源/设备/停留/路由", value: "暂不支持", note: "未接入相关事件采集；Nginx 请求数不是 UV。" },
      ],
      series: [line("new-devices", "新增访客设备", "个", points(traffic.series, dates))],
      note: "“访客设备”按浏览器 Cookie 哈希去重，不等于自然人，也不区分注册/游客。",
    },
    {
      key: "map",
      title: "牛崽地图",
      eyebrow: "NIUZAI MAP",
      status: map.unavailable ? "partial" : "ok",
      primary: { label: "已登记地区用户", value: map.locatedUsers, unit: "人" },
      secondary: [
        { label: `${period}更新`, value: selectedValue(map.todayUpdated, map.rangeUpdated), unit: "人" },
        { label: "区间更新", value: map.rangeUpdated, unit: "人" },
        { label: "海外登记", value: map.overseas, unit: "人" },
      ],
      details: [
        ...map.provinces.slice(0, 8).map((row) => ({ label: row.province, value: row.count, unit: "人" })),
        ...(map.cities.length ? [{ label: "可见城市（≥3 人）", value: map.cities.length, unit: "个" }] : []),
        { label: "精确位置", value: "不采集", note: "仅省市白名单；不展示个人精确位置。" },
      ],
      series: [line("updates", "地区资料更新", "人", points(map.series, dates))],
      note: "locationUpdatedAt 包含修改，不等于首次登记；地区分布复用现有 /api/v1/map/stats 口径。",
    },
  ];

  const companionGroupCards: AnalyticsCard[] = [
    companionCard(companion),
    {
      key: "store",
      title: "直播伴侣商城",
      eyebrow: "COMPANION STORE",
      status: "ok",
      primary: { label: `${period}购买次数`, value: selectedValue(store.todayPurchases, store.rangePurchases), unit: "次" },
      secondary: [
        { label: `${period}购买人数`, value: selectedValue(store.todayBuyers, store.rangeBuyers), unit: "人" },
        { label: `${period}积分消费`, value: selectedValue(store.todaySpend, store.rangeSpend), unit: "分" },
        { label: "累计持有", value: store.holdings, unit: "件" },
      ],
      details: [
        { label: "累计购买人数", value: store.buyers, unit: "人" },
        { label: "累计购买次数", value: store.purchases, unit: "次" },
        { label: "持有用户", value: store.holders, unit: "人" },
        { label: "区间购买次数", value: store.rangePurchases, unit: "次" },
        { label: "区间消费", value: store.rangeSpend, unit: "分" },
        ...store.topHoldings.map((row) => ({ label: `持有 · ${row.name}`, value: row.holders, unit: "人" })),
        { label: "免费获取", value: "不计流水", note: "默认赠送/免费商品没有积分流水，不能混入消费。" },
      ],
      series: [line("purchases", "购买次数", "次", store.series.purchases), line("spend", "积分消费", "分", store.series.spend)],
      note: "仅 acquisition_type='purchase' 计入购买；每人每个公仔限购一次，因此购买次数不等于复购次数。",
    },
  ];

  const interactionCards: AnalyticsCard[] = [
    {
      key: "checkin",
      title: "签到",
      eyebrow: "DAILY CHECK-IN",
      status: "ok",
      primary: { label: `${period}签到人数`, value: selectedValue(checkin.todayUsers, checkin.rangeUsers), unit: "人" },
      secondary: [
        { label: `${period}签到次数`, value: selectedValue(checkin.todayActions, checkin.rangeActions), unit: "次" },
        { label: "区间人数", value: checkin.rangeUsers, unit: "人" },
        { label: "区间次数", value: checkin.rangeActions, unit: "次" },
      ],
      details: [
        { label: "区间 live 来源", value: checkin.liveActions, unit: "次" },
        { label: "区间 manual 来源", value: checkin.manualActions, unit: "次" },
        { label: "伴侣自动打卡", value: "计入 manual", note: "伴侣进入后的网页打卡调用同一接口，当前无法单独区分。" },
      ],
      series: [line("users", "签到人数", "人", checkin.series.users), line("actions", "签到次数", "次", checkin.series.actions)],
      note: "每人每日最多一条 user_checkins，用户数与次数在正常情况下相同；自动打卡会使“主动签到”偏高。",
    },
    {
      key: "danmu",
      title: "弹幕",
      eyebrow: "DANMU",
      status: danmu.available ? "partial" : "unsupported",
      primary: { label: `${period}消息量`, value: selectedValue(danmu.todayMessages, danmu.rangeMessages), unit: "条" },
      secondary: [
        { label: "区间消息量", value: danmu.rangeMessages, unit: "条" },
        { label: "去重发送者", value: "暂不支持", unit: "" },
      ],
      details: [
        { label: "数据来源", value: "监听器现有统计接口", note: danmu.note },
        { label: "本地精选数据", value: "仅 Top 内容", note: "danmu_hot_* 是精选榜快照，不能当全量消息或互动人数。" },
      ],
      series: danmu.available ? [line("messages", "消息量", "条", danmu.series)] : [],
      note: danmu.note,
    },
    {
      key: "event-ratings",
      title: "事件评分",
      eyebrow: "EVENT RATINGS",
      status: "ok",
      primary: { label: `${period}评分人数`, value: selectedValue(ratings.todayUsers, ratings.rangeUsers), unit: "人" },
      secondary: [
        { label: `${period}评分记录`, value: selectedValue(ratings.todayActions, ratings.rangeActions), unit: "条" },
        { label: "区间人数", value: ratings.rangeUsers, unit: "人" },
        { label: "区间提交记录", value: ratings.submissions, unit: "条" },
      ],
      details: [
        { label: "账号身份", value: ratings.accountUsers, unit: "人" },
        { label: "游客/未验证", value: ratings.anonymousUsers, unit: "人" },
        { label: "重复修改", value: "不单独计数", note: "event_ratings 每个身份/对象只保留一行，updated_at 只能统计当日是否活跃。" },
      ],
      series: [line("users", "评分人数", "人", ratings.series.users), line("actions", "评分记录", "条", ratings.series.actions)],
      note: "评分人数按设备/账号身份哈希去重；提交级记录仅自 038 起且需登录功能开启。",
    },
    {
      key: "event-comments",
      title: "事件留言",
      eyebrow: "EVENT COMMENTS",
      status: "ok",
      primary: { label: `${period}留言人数`, value: selectedValue(comments.todayUsers, comments.rangeUsers), unit: "人" },
      secondary: [
        { label: `${period}留言条数`, value: selectedValue(comments.todayActions, comments.rangeActions), unit: "条" },
        { label: "区间人数", value: comments.rangeUsers, unit: "人" },
        { label: "区间条数", value: comments.rangeActions, unit: "条" },
      ],
      details: [
        { label: "账号身份", value: comments.accountUsers, unit: "人" },
        { label: "游客/未验证", value: comments.anonymousUsers, unit: "人" },
        { label: "区间审核通过", value: comments.approved, unit: "条" },
        { label: "区间待审核", value: comments.pending, unit: "条" },
      ],
      series: [line("users", "留言人数", "人", comments.series.users), line("actions", "留言条数", "条", comments.series.actions)],
      note: "按 device_id_hash / 账号合并后的身份哈希去重；匿名与账号分开统计。",
    },
    {
      key: "notes",
      title: "便利贴",
      eyebrow: "NOTES",
      status: "ok",
      primary: { label: `${period}发布`, value: selectedValue(notes.todayNotes, notes.rangeNotes), unit: "条" },
      secondary: [
        { label: `${period}发布人数`, value: selectedValue(notes.todayUsers, notes.rangeUsers), unit: "人" },
        { label: `${period}点赞`, value: selectedValue(notes.todayLikes, notes.rangeLikes), unit: "次" },
        { label: "区间发布", value: notes.rangeNotes, unit: "条" },
      ],
      details: [
        { label: "账号身份", value: notes.accountUsers, unit: "人" },
        { label: "游客/未验证", value: notes.anonymousUsers, unit: "人" },
        { label: "区间审核通过", value: notes.approved, unit: "条" },
        { label: "区间点赞", value: notes.rangeLikes, unit: "次" },
      ],
      series: [line("notes", "发布", "条", notes.series.notes), line("likes", "点赞", "次", notes.series.likes)],
      note: "发布人数按身份哈希去重；点赞次数按 niuren_note_likes 记录数统计，同一用户可点赞多条。",
    },
    {
      key: "predictions",
      title: "竞猜",
      eyebrow: "PREDICTIONS",
      status: "partial",
      primary: { label: "累计参与人数", value: predictions.participants, unit: "人" },
      secondary: [
        { label: "当前保存预测", value: predictions.savedPredictions, unit: "条" },
        { label: "已结算用户", value: predictions.scoredUsers, unit: "人" },
        { label: `${period}活跃`, value: selectedValue(predictions.todayUsers, predictions.rangeUsers), unit: "人" },
      ],
      details: [
        { label: "小组赛预测", value: predictions.groupRows, unit: "条" },
        { label: "淘汰赛预测", value: predictions.knockoutRows, unit: "条" },
        { label: "淘汰赛对阵预测", value: predictions.playoffRows, unit: "条" },
        ...predictions.coinTiers.map((row) => ({ label: `币级 · ${row.tier}`, value: row.users, unit: "人" })),
        { label: "可能未重算分数", value: predictions.staleScores ?? "未知", unit: "人", note: "赛果更新时间晚于分数计算时间。" },
        { label: "提交次数", value: "不精确", note: "预测表每个用户/目标只保留最后一行，修改会覆盖，无法还原每次提交。" },
      ],
      series: [line("users", "当日活跃用户", "人", predictions.series)],
      note: "赛事已过预测截止，当前数据以历史参与和结算为主；参与人数为三张预测表的账号去重并集。",
    },
  ];

  const operationsCards: AnalyticsCard[] = [
    {
      key: "voice",
      title: "牛棚语音",
      eyebrow: "VOICE",
      status: "partial",
      primary: { label: "当前活跃频道", value: voice.activeSessions, unit: "个" },
      secondary: [
        { label: "当前成员", value: voice.activeMembers, unit: "人" },
        { label: `${period}新建`, value: selectedValue(voice.todaySessions, voice.rangeSessions), unit: "个" },
        { label: "区间新建", value: voice.rangeSessions, unit: "个" },
      ],
      details: [
        ...voice.typeRows.map((row) => ({ label: `类型 · ${row.type}`, value: row.sessions, unit: "个", note: `${row.members} 人` })),
        ...voice.ownerRows.map((row) => ({ label: row.kind === "registered" ? "登录用户房主" : "匿名房主", value: row.sessions, unit: "个" })),
        { label: "独立使用用户", value: "暂不支持", note: "voice_sessions 只有 member_count，没有成员身份或进出事件。" },
        { label: "功能开关", value: voice.enabled ? "已启用" : "未启用", note: "生产默认关闭；历史数据仍展示。" },
      ],
      series: [line("sessions", "新建频道", "个", voice.series)],
      note: "活跃频道/成员来自 voice_sessions 当前状态；不能去重到个人，游客与登录用户只能按房主区分。",
    },
    {
      key: "announcements",
      title: "公告",
      eyebrow: "ANNOUNCEMENTS",
      status: "ok",
      primary: { label: "当前生效公告", value: announcements.active, unit: "个" },
      secondary: [
        { label: `${period}确认人数`, value: selectedValue(announcements.todayUsers, announcements.rangeUsers), unit: "人" },
        { label: `${period}确认次数`, value: selectedValue(announcements.todayActions, announcements.rangeActions), unit: "次" },
        { label: "区间确认", value: announcements.rangeActions, unit: "次" },
      ],
      details: [
        ...announcements.top.map((row) => ({ label: row.title, value: row.users, unit: "人", note: `v${row.version} · ${row.audience}` })),
        { label: "弹窗曝光", value: "暂不支持", note: "只记录确认，不记录展示/点击。" },
      ],
      series: [line("acks", "确认次数", "次", announcements.series)],
      note: "公告确认仅登录用户可写；确认率的分母涉及触达范围，V1 不计算。",
    },
    {
      key: "feature-usage",
      title: "功能使用",
      eyebrow: "FEATURE USAGE",
      status: "ok",
      primary: { label: `${period}互动次数`, value: selectedValue(interactionActions, rangeInteractionActions), unit: "次" },
      secondary: [
        { label: "覆盖功能", value: 6, unit: "个" },
        { label: "区间互动次数", value: rangeInteractionActions, unit: "次" },
      ],
      details: [
        { label: "签到", value: `${selectedValue(checkin.todayUsers, checkin.rangeUsers)} 人 / ${selectedValue(checkin.todayActions, checkin.rangeActions)} 次` },
        { label: "事件评分", value: `${selectedValue(ratings.todayUsers, ratings.rangeUsers)} 人 / ${selectedValue(ratings.todayActions, ratings.rangeActions)} 条` },
        { label: "事件留言", value: `${selectedValue(comments.todayUsers, comments.rangeUsers)} 人 / ${selectedValue(comments.todayActions, comments.rangeActions)} 条` },
        { label: "便利贴发布", value: `${selectedValue(notes.todayUsers, notes.rangeUsers)} 人 / ${selectedValue(notes.todayNotes, notes.rangeNotes)} 条` },
        { label: "便利贴点赞", value: `${selectedValue(notes.todayLikes, notes.rangeLikes)} 次` },
        { label: "竞猜", value: `${selectedValue(predictions.todayUsers, predictions.rangeUsers)} 人 / ${selectedValue(predictions.todayActions, predictions.rangeActions)} 条` },
        { label: "全站独立互动用户", value: "不做汇总", note: "不同功能的去重键不同，简单相加会重复计数；V1 不提供该数字。" },
      ],
      series: [line("actions", "互动次数", "次", interactionSeries)],
      note: "只汇总已覆盖的六类业务互动；伴侣、商城、公告、语音不计入，避免与各自模块重复。",
    },
    {
      key: "operations",
      title: "运营",
      eyebrow: "OPERATIONS",
      status: "partial",
      primary: { label: "系统状态", value: operations.health === "ok" ? "正常" : "需检查", unit: "" },
      secondary: [
        { label: "连接池", value: `${operations.pool.total}/${operations.pool.max}`, unit: "" },
        { label: "过期伴侣 Session", value: operations.staleSessions, unit: "个" },
        { label: "配置错误", value: operations.configurationErrors, unit: "项" },
      ],
      details: [
        { label: "连接池空闲/等待", value: `${operations.pool.idle} / ${operations.pool.waiting}` },
        { label: "API 错误率", value: "暂不支持", note: "没有集中错误计数或日志聚合；少量 console.error 不足以计算失败率。" },
        { label: "积分结算失败", value: "暂不支持", note: "心跳结算失败会整体回滚，没有失败事件记录。" },
        { label: "定时任务", value: "无", note: "当前没有 cron 或定时聚合任务，因此没有可监控的任务失败。" },
        { label: "竞猜结算异常", value: predictions.staleScores ?? "未知", unit: "人", note: "仅能根据赛果/分数时间戳提示，不是失败日志。" },
      ],
      series: [],
      note: "V1 只展示可验证的当前状态；错误率、结算失败和任务失败需要后续轻量事件记录。",
    },
  ];

  const groups: AnalyticsGroup[] = [
    { key: "audience", title: "用户与流量", description: "注册、访客设备与地图登记。流量只到浏览器设备，不代表自然人。", cards: audienceCards },
    { key: "companion", title: "直播伴侣", description: "实时资格、会话、有效陪伴与积分；商城消费独立成卡。", cards: companionGroupCards },
    { key: "interaction", title: "用户互动", description: "已落库的签到、弹幕、评分、留言、便利贴与竞猜。", cards: interactionCards },
    { key: "operations", title: "运营分析", description: "语音、公告、互动汇总与当前可验证的系统状态。", cards: operationsCards },
  ];

  return {
    generatedAt: new Date().toISOString(),
    timezone: "Asia/Shanghai",
    range,
    kpis,
    groups,
    warnings,
  };
}
