import rawRosters from "@/content/vct-2026-champions-rosters.json";

const rosterRoles = ["duelist", "controller", "flex", "initiator", "sentinel"] as const;
export const shanghaiRosterRoleLabels = {
  duelist: "决斗",
  controller: "控场",
  flex: "自由位",
  initiator: "先锋",
  sentinel: "哨卫",
} satisfies Record<(typeof rosterRoles)[number], string>;

type Person = { id: string; name: string };
type RawRoster = {
  league: string;
  team: string;
  players: Record<(typeof rosterRoles)[number], Person>;
  headCoach: Person;
  assistantCoach: Person;
  source: string;
};

export type ShanghaiRosterPlayer = Person & { role: (typeof rosterRoles)[number] };
export type ShanghaiTeamProfile = {
  region: string;
  country: { icon: string; label: string };
  seed: number;
  qualification: string;
  roster: ShanghaiRosterPlayer[];
  headCoach: Person;
  assistantCoach: Person;
  source: string;
};

const teamIdByName = {
  TYLOO: "tyl",
  "JD Gaming": "jdg",
  "EDward Gaming": "edg",
  "Xi Lai Gaming": "xlg",
  "Global Esports": "ge",
  "Nongshim RedForce": "ns",
  "Paper Rex": "prx",
  T1: "t1",
  "Karmine Corp": "kc",
  "Team Liquid": "tl",
  "FUT Esports": "fut",
  "Team Vitality": "vit",
  "100 Thieves": "100t",
  LOUD: "loud",
  NRG: "nrg",
  "G2 Esports": "g2",
} as const;

const qualificationProfiles: Record<string, Pick<ShanghaiTeamProfile, "region" | "country" | "seed" | "qualification">> = {
  tyl: { region: "VCT CN", country: { icon: "/images/shanghai-2026/flags/cn.svg", label: "中国" }, seed: 1, qualification: "第二赛段冠军" },
  jdg: { region: "VCT CN", country: { icon: "/images/shanghai-2026/flags/cn.svg", label: "中国" }, seed: 2, qualification: "第二赛段亚军" },
  edg: { region: "VCT CN", country: { icon: "/images/shanghai-2026/flags/cn.svg", label: "中国" }, seed: 3, qualification: "冠军赛积分 · 20" },
  xlg: { region: "VCT CN", country: { icon: "/images/shanghai-2026/flags/cn.svg", label: "中国" }, seed: 4, qualification: "冠军赛积分 · 18" },
  ge: { region: "VCT Pacific", country: { icon: "/images/shanghai-2026/flags/in.svg", label: "印度" }, seed: 1, qualification: "第二赛段冠军" },
  ns: { region: "VCT Pacific", country: { icon: "/images/shanghai-2026/flags/kr.svg", label: "韩国" }, seed: 2, qualification: "第二赛段亚军" },
  prx: { region: "VCT Pacific", country: { icon: "/images/shanghai-2026/flags/sg.svg", label: "新加坡" }, seed: 3, qualification: "冠军赛积分 · 25" },
  t1: { region: "VCT Pacific", country: { icon: "/images/shanghai-2026/flags/kr.svg", label: "韩国" }, seed: 4, qualification: "冠军赛积分 · 18" },
  kc: { region: "VCT EMEA", country: { icon: "/images/shanghai-2026/flags/eu.svg", label: "欧洲" }, seed: 1, qualification: "第二赛段冠军" },
  tl: { region: "VCT EMEA", country: { icon: "/images/shanghai-2026/flags/eu.svg", label: "欧洲" }, seed: 2, qualification: "第二赛段亚军" },
  fut: { region: "VCT EMEA", country: { icon: "/images/shanghai-2026/flags/tr.svg", label: "土耳其" }, seed: 3, qualification: "冠军赛积分 · 18" },
  vit: { region: "VCT EMEA", country: { icon: "/images/shanghai-2026/flags/eu.svg", label: "欧洲" }, seed: 4, qualification: "冠军赛积分 · 14" },
  "100t": { region: "VCT Americas", country: { icon: "/images/shanghai-2026/flags/us.svg", label: "美国" }, seed: 1, qualification: "第二赛段冠军" },
  loud: { region: "VCT Americas", country: { icon: "/images/shanghai-2026/flags/br.svg", label: "巴西" }, seed: 2, qualification: "第二赛段亚军" },
  nrg: { region: "VCT Americas", country: { icon: "/images/shanghai-2026/flags/us.svg", label: "美国" }, seed: 3, qualification: "冠军赛积分 · 21" },
  g2: { region: "VCT Americas", country: { icon: "/images/shanghai-2026/flags/us.svg", label: "美国" }, seed: 4, qualification: "冠军赛积分 · 21" },
};

const rosterByTeamId: Record<string, Omit<ShanghaiTeamProfile, "country" | "seed" | "qualification">> = {};
for (const entry of rawRosters as RawRoster[]) {
  const teamId = teamIdByName[entry.team as keyof typeof teamIdByName];
  if (!teamId) throw new Error(`上海冠军赛阵容包含未知队伍：${entry.team}`);
  if (rosterByTeamId[teamId]) throw new Error(`上海冠军赛阵容重复：${entry.team}`);
  rosterByTeamId[teamId] = {
    region: entry.league,
    roster: rosterRoles.map((role) => ({ role, ...entry.players[role] })),
    headCoach: entry.headCoach,
    assistantCoach: entry.assistantCoach,
    source: entry.source,
  };
}

export const shanghaiTeamProfiles = Object.fromEntries(
  Object.entries(qualificationProfiles).map(([teamId, qualification]) => {
    const personnel = rosterByTeamId[teamId];
    if (!personnel) throw new Error(`上海冠军赛队伍缺少阵容：${teamId}`);
    if (personnel.region !== qualification.region) throw new Error(`上海冠军赛队伍赛区不一致：${teamId}`);
    return [teamId, { ...qualification, ...personnel }];
  }),
) as Record<string, ShanghaiTeamProfile>;
