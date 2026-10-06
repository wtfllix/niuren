import { chromium, expect } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";

const baseURL = process.env.PREDICTION_UI_URL || "http://localhost:3000";
const output = "/tmp/niuren-shanghai-prediction-ui";
await mkdir(output, { recursive: true });
const playoffPosterPng = await readFile("public/images/shanghai-2026/playoff-share-template-clean.png");

const ids = ["nrg", "g2", "loud", "100t", "vit", "fut", "tl", "kc", "prx", "ns", "ge", "t1", "jdg", "xlg", "tyl", "edg"];
const names = { nrg: "NRG", g2: "G2 Esports", loud: "LOUD", "100t": "100 Thieves", vit: "Team Vitality", fut: "FUT Esports", tl: "Team Liquid", kc: "Karmine Corp", prx: "Paper Rex", ns: "Nongshim RedForce", ge: "Global Esports", t1: "T1", jdg: "JD Gaming", xlg: "Xi Lai Gaming", tyl: "TYLOO", edg: "EDward Gaming" };
const groups = ["A", "B", "C", "D"].map((name, index) => {
  const groupIds = ids.slice(index * 4, index * 4 + 4);
  return {
    id: `champions-shanghai-2026-${name.toLowerCase()}`, name, participantCount: 31 - index,
    teams: groupIds.map((id) => ({ id, name: names[id], shortName: id.toUpperCase(), logo: `/images/shanghai-2026/teams/${id}.png` })),
    standings: groupIds.map((teamId, position) => ({ teamId, position: position + 1 })),
  };
});

function payload(phase, predictions = []) {
  const results = groups.map((group) => ({ groupId: group.id, undefeatedQualifiedTeamId: group.teams[0].id, secondQualifiedTeamId: group.teams[1].id }));
  const scores = predictions.map((prediction) => ({ groupId: prediction.groupId, score: 3, undefeatedHit: "perfect", qualifiedHit: "qualified" }));
  const matches = [
    { id: "match-a1", stage: "A 组首轮", startsAt: "2026-09-23T08:00:00.000Z", status: "completed", teamAScore: 2, teamBScore: 1, bestOf: 3, teamA: groups[0].teams[0], teamB: groups[0].teams[1] },
    { id: "match-b1", stage: "B 组首轮", startsAt: "2026-09-24T11:00:00.000Z", status: "live", teamAScore: 1, teamBScore: 1, bestOf: 3, teamA: groups[1].teams[0], teamB: groups[1].teams[1] },
    { id: "match-tbd", stage: "胜者组", startsAt: null, status: "scheduled", teamAScore: null, teamBScore: null, bestOf: 3, teamA: null, teamB: null },
  ];
  return {
    tournament: { id: "champions-shanghai-2026", slug: "shanghai-2026", name: "2026 无畏契约上海冠军赛", startAt: "2026-09-23T16:00:00.000Z", endAt: "2026-10-18T16:00:00.000Z", predictionLockAt: phase === "open" ? "2026-09-25T04:00:00.000Z" : "2026-09-24T04:00:00.000Z", phase, serverTime: "2026-09-24T02:00:00.000Z" },
    groups,
    predictionStats: groups.map((group) => ({
      groupId: group.id,
      participantCount: 10,
      teams: group.teams.map((team, index) => ({ teamId: team.id, undefeatedCount: 4 - index, qualifiedCount: index + 1 })),
    })),
    matches, participantCount: 128, authenticated: true, myPredictions: predictions,
    results: phase === "completed" ? results : [], score: phase === "completed" ? { total: scores.length * 3, maximum: 12, groups: scores } : null,
  };
}

const browser = await chromium.launch({ headless: true });
async function fixtureContext(viewport) {
  const context = await browser.newContext({ viewport });
  await context.route("**/api/v1/visitors", (route) => route.fulfill({ json: { enabled: true, count: 128 } }));
  return context;
}
try {
  const groupHeroMetrics = new Map();
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    const context = await fixtureContext(viewport);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let predictions = [];
    await page.route("**/api/account**", (route) => route.fulfill({ json: { enabled: true, user: { id: "a".repeat(64), email: "ui@example.com", publicNumber: 2600100 } } }));
    await page.route("**/api/v1/tournaments/shanghai-2026/score/me", (route) => route.fulfill({ json: {
      groupScore: 0, quarterfinalScore: 0, semifinalScore: 0, finalScore: 0, totalScore: 0, coinTier: "bronze", breakdowns: [],
    } }));
    await page.route("**/api/v1/tournaments/shanghai-2026/predictions", async (route) => {
      const body = route.request().postDataJSON();
      predictions = [...predictions.filter((item) => item.groupId !== body.groupId), { ...body, updatedAt: new Date().toISOString() }];
      await route.fulfill({ json: { prediction: predictions.at(-1), message: "A 组预测已保存" } });
    });
    await page.route("**/api/v1/tournaments/shanghai-2026", (route) => route.fulfill({ json: payload("open", predictions) }));
    await page.goto(`${baseURL}/games/shanghai-2026-group`);
    groupHeroMetrics.set(viewport.width, await page.locator(".sh-event-panel").evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return { width: rect.width, height: rect.height, paddingLeft: style.paddingLeft, paddingRight: style.paddingRight, borderRadius: style.borderRadius };
    }));
    await expect(page.getByRole("heading", { name: "2026 上海冠军赛" })).toBeVisible();
    await expect(page.locator(".sh-countdown strong")).toContainText(/\d+ 秒/);
    await expect(page.locator(".sh-progress, .sh-event-note")).toHaveCount(0);
    if (viewport.width >= 1200) {
      const coinPlacement = await page.evaluate(() => {
        const countdown = document.querySelector(".sh-countdown")?.getBoundingClientRect();
        const coin = document.querySelector(".sh-achievement-coin")?.getBoundingClientRect();
        const panel = document.querySelector(".sh-event-panel")?.getBoundingClientRect();
        return {
          rightOfCountdown: (coin?.left ?? 0) > (countdown?.right ?? Number.POSITIVE_INFINITY),
          insidePanel: (coin?.right ?? Number.POSITIVE_INFINITY) < (panel?.right ?? 0),
        };
      });
      expect(coinPlacement).toEqual({ rightOfCountdown: true, insidePanel: true });
    } else {
      await expect(page.locator(".sh-achievement-coin")).toBeHidden();
    }
    await expect(page.getByText("目前得分")).toBeVisible();
    await expect(page.getByText("0 / 30 分")).toBeVisible();
    if (viewport.width >= 1200) {
      const coinGuide = page.getByLabel("竞猜硬币分数说明");
      await expect(coinGuide).toBeVisible();
      await expect(coinGuide).toContainText("铜币参与");
      await expect(coinGuide).toContainText("银币10 分");
      await expect(coinGuide).toContainText("金币18 分");
      await expect(coinGuide).toContainText("钻石27 分");
      const stageScores = page.getByLabel("各阶段得分");
      await expect(stageScores).toBeVisible();
      await expect(stageScores).toContainText("小组赛0/ 12");
      await expect(stageScores).toContainText("八强0/ 8");
      await expect(stageScores).toContainText("半决赛0/ 6");
      await expect(stageScores).toContainText("决赛0/ 4");
    }
    else await expect(page.getByLabel("竞猜硬币分数说明")).toBeHidden();
    await expect(page.getByText("128 人")).toBeVisible();
    await expect(page.getByRole("heading", { name: "小组赛赛程" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "小组赛竞猜" })).toBeVisible();
    await expect(page.getByText("实时排名").first()).toBeVisible();
    await expect(page.locator(".sh-live-ranking").first()).toContainText("2-0");
    await expect(page.locator(".sh-live-ranking").first()).toContainText("0-2");
    if (viewport.width <= 760) {
      const mobileRanking = await page.locator(".sh-live-ranking").first().evaluate((node) => {
        const list = node.querySelector("ol");
        const last = list?.lastElementChild;
        const listRect = list?.getBoundingClientRect();
        const lastRect = last?.getBoundingClientRect();
        return {
          columns: list ? getComputedStyle(list).gridTemplateColumns.split(" ").length : 0,
          fullyVisible: Boolean(listRect && lastRect && lastRect.right <= listRect.right + 1),
          noOverflow: Boolean(list && list.scrollWidth <= list.clientWidth),
        };
      });
      expect(mobileRanking).toEqual({ columns: 4, fullyVisible: true, noOverflow: true });
    }
    const rules = page.locator(".sh-wizard-progress small");
    await expect(rules).toContainText("每组选 1 支 2-0 队伍与 1 支其他晋级队伍");
    await expect(rules).toContainText("2-0 命中得 2 分；未 2-0 但晋级得 1 分；另一支晋级命中得 1 分");
    expect(await rules.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(11);
    expect(await page.locator(".sh-wizard-progress > strong").evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(24);
    await expect(page.locator(".sh-match-card")).toHaveCount(3);
    if (viewport.width <= 760) {
      await expect.poll(() => page.locator(".sh-schedule-track").evaluate((node) => node.scrollLeft)).toBeGreaterThan(100);
      const todayOffset = await page.locator(".sh-schedule-track").evaluate((track) => {
        const todayMatch = track.children.item(1);
        return todayMatch ? Math.abs(todayMatch.getBoundingClientRect().left - track.getBoundingClientRect().left) : Number.POSITIVE_INFINITY;
      });
      expect(todayOffset).toBeLessThanOrEqual(12);
    }
    const completedMatch = page.locator(".sh-match-card").filter({ hasText: "A 组首轮" });
    await expect(completedMatch).toHaveClass(/is-completed/);
    await expect(completedMatch.locator(".sh-match-clock.is-score")).toHaveText("2 : 1");
    await expect(completedMatch.locator("time.sh-match-clock")).toHaveCount(0);
    expect(await completedMatch.evaluate((node) => getComputedStyle(node, "::after").backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    const liveMatch = page.locator(".sh-match-card").filter({ hasText: "B 组首轮" });
    await expect(liveMatch).toContainText("进行中");
    await expect(liveMatch.locator(".sh-match-clock.is-score")).toHaveText("1 : 1");
    await expect(page.locator(".sh-match-card").filter({ hasText: "胜者组" })).toContainText("日期待定");
    const scheduledMatch = page.locator(".sh-match-card").filter({ hasText: "胜者组" });
    await expect(scheduledMatch.locator("time.sh-match-clock")).toHaveText("时间待定");
    await expect(scheduledMatch.locator(".sh-match-clock.is-score")).toHaveCount(0);
    await expect(page.locator(".sh-pick-guide, .sh-current-picks")).toHaveCount(0);
    const pickLayout = await page.locator(".sh-pick-table").evaluate((node) => {
      const style = getComputedStyle(node);
      return { display: style.display, columns: style.gridTemplateColumns === "none" ? 0 : style.gridTemplateColumns.split(" ").length };
    });
    expect(pickLayout).toEqual(viewport.width >= 1200 ? { display: "grid", columns: 4 } : viewport.width >= 761 ? { display: "grid", columns: 2 } : { display: "block", columns: 0 });
    if (viewport.width >= 761) {
      await expect(page.locator("#group-A .sh-team-roster")).toHaveCount(4);
      await expect(page.locator("#group-A .sh-team-roster").first()).toContainText("mada");
      const standee = await page.locator("#group-A .sh-pick-row:not(.is-header)").first().evaluate((card) => {
        const logo = card.querySelector(".sh-team-mark")?.getBoundingClientRect();
        const identity = card.querySelector(".sh-team-identity")?.getBoundingClientRect();
        const roster = card.querySelector(".sh-team-roster")?.getBoundingClientRect();
        return {
          logoWidth: logo?.width ?? 0,
          detailsBesideLogo: (identity?.left ?? 0) >= (logo?.right ?? 0) + 8,
          rosterUnderLogo: (roster?.left ?? 0) <= (logo?.left ?? 0) && (roster?.right ?? 0) < (identity?.left ?? 0),
          seedLabel: card.querySelector(".sh-team-seed")?.textContent === "3 号种子",
        };
      });
      expect(standee).toEqual({ logoWidth: 104, detailsBesideLogo: true, rosterUnderLogo: true, seedLabel: true });
      const overflowingTeamNames = await page.locator("#group-A .sh-team-short-name").evaluateAll((nodes) => nodes
        .filter((node) => node.scrollWidth > node.clientWidth)
        .map((node) => ({ name: node.textContent, clientWidth: node.clientWidth, scrollWidth: node.scrollWidth })));
      expect(overflowingTeamNames).toEqual([]);
      await expect(page.locator("#group-A .sh-seed-watermark")).toHaveCount(0);
      await expect(page.locator("#group-A .sh-team-profile i")).toHaveCount(0);
    } else {
      await expect(page.locator("#group-A .sh-team-roster").first()).toBeHidden();
    }
    if (viewport.width >= 1200) {
      const alignment = await page.evaluate(() => {
        const hero = document.querySelector(".sh-event-panel")?.getBoundingClientRect();
        const heroStyle = document.querySelector(".sh-event-panel") ? getComputedStyle(document.querySelector(".sh-event-panel")) : null;
        const schedule = document.querySelector(".sh-schedule")?.getBoundingClientRect();
        const workspace = document.querySelector(".sh-workspace")?.getBoundingClientRect();
        const scheduleHeading = document.querySelector(".sh-schedule > header")?.getBoundingClientRect();
        const predictionHeading = document.querySelector(".sh-workspace > header")?.getBoundingClientRect();
        const firstMatch = document.querySelector(".sh-match-card")?.getBoundingClientRect();
        const wizard = document.querySelector(".sh-wizard")?.getBoundingClientRect();
        return {
          heading: Math.abs((scheduleHeading?.top ?? -100) - (predictionHeading?.top ?? 100)),
          panel: Math.abs((firstMatch?.top ?? -100) - (wizard?.top ?? 100)),
          leftInset: Math.abs((schedule?.left ?? -100) - ((hero?.left ?? 100) + Number.parseFloat(heroStyle?.paddingLeft ?? "0"))),
          rightInset: Math.abs((workspace?.right ?? -100) - ((hero?.right ?? 100) - Number.parseFloat(heroStyle?.paddingRight ?? "0"))),
        };
      });
      expect(alignment.heading).toBeLessThanOrEqual(1);
      expect(alignment.panel).toBeLessThanOrEqual(1);
      expect(alignment.leftInset).toBeLessThanOrEqual(1);
      expect(alignment.rightInset).toBeLessThanOrEqual(1);
      await page.getByRole("button", { name: "D组", exact: true }).click();
      const longPlayerId = page.getByText("crownfisher", { exact: true });
      await expect(longPlayerId).toBeVisible();
      expect(await longPlayerId.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      await page.getByRole("button", { name: "A组", exact: true }).click();
    }
    const aGroup = page.locator("#group-A");
    await expect(aGroup.getByRole("img", { name: "美国" })).toHaveCount(3);
    await expect(aGroup.getByRole("img", { name: "巴西" })).toHaveCount(1);
    const selectedCard = aGroup.locator(".sh-pick-row:not(.is-header)").first();
    const restingTop = await selectedCard.evaluate((node) => node.getBoundingClientRect().top);
    const undefeatedChoice = aGroup.getByRole("radio", { name: "NRG 2-0 全胜晋级" });
    await undefeatedChoice.check({ force: true });
    await expect(selectedCard).toHaveClass(/is-selected/);
    const stampColor = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--stamp)";
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    await expect(selectedCard.locator("input:checked + .sh-pick-choice")).toHaveCSS("background-color", stampColor);
    await expect(selectedCard.locator("input:checked + .sh-pick-choice svg")).toBeVisible();
    if (viewport.width >= 761) {
      await expect.poll(() => selectedCard.evaluate((node) => node.getBoundingClientRect().top)).toBeLessThan(restingTop - 5);
    }
    const disabledChoice = aGroup.getByRole("radio", { name: "NRG 另一支晋级" });
    await expect(disabledChoice).toBeDisabled();
    await expect(disabledChoice.locator("..")).toHaveClass(/is-disabled/);
    await aGroup.getByRole("radio", { name: "G2 另一支晋级" }).check({ force: true });
    await aGroup.getByRole("button", { name: "保存 A 组并继续" }).click();
    await expect(page.getByText("A 组预测已保存", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "B 组" })).toBeVisible();
    if (viewport.width <= 760) {
      const sticky = await page.locator(".sh-wizard-top").evaluate((node) => getComputedStyle(node).position);
      expect(sticky).toBe("sticky");
    }
    const musicOverlapsAction = await page.evaluate(() => {
      const player = document.querySelector(".music-player")?.getBoundingClientRect();
      if (!player) return false;
      return [...document.querySelectorAll(".sh-wizard button")].some((button) => {
        const action = button.getBoundingClientRect();
        if (action.bottom < 0 || action.top > innerHeight) return false;
        return player.left < action.right && player.right > action.left && player.top < action.bottom && player.bottom > action.top;
      });
    });
    expect(musicOverlapsAction).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${output}/open-${viewport.width}.png`, fullPage: true });
    expect(errors).toEqual([]);
    await context.close();
  }

  const playoffTeams = groups.flatMap((group) => group.teams.slice(0, 2));
  const playoffSeeds = playoffTeams.map((team, index) => ({ slotKey: `T${index + 1}`, team }));
  const playoffMatchKeys = ["WB1", "WB2", "WB3", "WB4", "LB1", "LB2", "WB5", "WB6", "LB3", "LB4", "WB7", "LB5", "LB6", "GF"];
  let completePlayoffPicks = {};
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    const playoffContext = await fixtureContext(viewport);
    const playoffPage = await playoffContext.newPage();
    const errors = [];
    let savedPicks = {};
    let statsRequests = 0;
    let statsFail = viewport.width === 320;
    playoffPage.on("pageerror", (error) => errors.push(error.message));
    const playoffPayload = () => ({
      tournament: { id: "champions-shanghai-2026", slug: "shanghai-2026", name: "2026 无畏契约上海冠军赛", status: "published", startAt: "2026-09-23T16:00:00.000Z", endAt: "2026-10-18T16:00:00.000Z" },
      serverTime: new Date().toISOString(),
      predictionWindow: { openAt: new Date(Date.now() - 60_000).toISOString(), lockAt: new Date(Date.now() + 86_400_000).toISOString(), status: "open", canModify: true },
      seedStatus: { ready: true, count: 8 }, seeds: playoffSeeds, qualifiedTeams: playoffTeams,
      matches: playoffMatchKeys.map((matchKey) => ({ matchKey, teamA: null, teamB: null, myPrediction: savedPicks[matchKey] ? playoffTeams.find((team) => team.id === savedPicks[matchKey]) : null, actualTeamA: null, actualTeamB: null, actualWinner: null })),
      myPredictionComplete: Object.keys(savedPicks).length === 14, myPredictionUpdatedAt: Object.keys(savedPicks).length === 14 ? new Date().toISOString() : null,
      participantCount: 29, authenticated: true,
      score: { groupScore: 8, quarterfinalScore: 0, semifinalScore: 0, finalScore: 0, totalScore: 8, coinTier: "bronze" },
      scoringStatus: { finalFourReady: false, grandFinalistsReady: false, championReady: false },
    });
    await playoffPage.route("**/api/v1/tournaments/shanghai-2026/predictions/playoffs", async (route) => {
      savedPicks = route.request().postDataJSON().picks;
      await route.fulfill({ json: { saved: true, matchCount: 14 } });
    });
    await playoffPage.route("**/api/v1/tournaments/shanghai-2026", (route) => route.fulfill({ json: payload("open") }));
    await playoffPage.route("**/api/v1/tournaments/shanghai-2026/playoffs/stats", (route) => {
      statsRequests += 1;
      if (statsFail) return route.fulfill({ status: 503, json: { error: "统计服务暂不可用" } });
      const stage = (votes) => playoffTeams.map((team) => ({ teamId: team.id, count: votes[team.id] ?? 0 }))
        .sort((a, b) => b.count - a.count || (a.teamId < b.teamId ? -1 : a.teamId > b.teamId ? 1 : 0));
      return route.fulfill({ json: {
        participantCount: 2,
        champion: stage({ nrg: 2 }),
        grandFinalists: stage({ nrg: 2, g2: 2 }),
        finalFour: stage({ nrg: 2, g2: 2, vit: 2, fut: 2 }),
      } });
    });
    await playoffPage.route("**/api/v1/tournaments/shanghai-2026/playoffs", (route) => route.fulfill({ json: playoffPayload() }));
    await playoffPage.route("**/api/v1/tournaments/shanghai-2026/playoffs/share-poster?*", (route) => Object.keys(savedPicks).length === 14
      ? route.fulfill({ contentType: "image/png", body: playoffPosterPng })
      : route.fulfill({ status: 404, json: { error: "淘汰赛预测不存在。" } }));
    await playoffPage.goto(`${baseURL}/games/shanghai-2026-playoffs`);
    const playoffHeroMetrics = await playoffPage.locator(".sh-event-panel").evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return { width: rect.width, height: rect.height, paddingLeft: style.paddingLeft, paddingRight: style.paddingRight, borderRadius: style.borderRadius };
    });
    const groupHero = groupHeroMetrics.get(viewport.width);
    expect({ ...playoffHeroMetrics, width: groupHero.width }).toEqual(groupHero);
    if (viewport.width >= 1200) expect(playoffHeroMetrics.width).toBeGreaterThanOrEqual(groupHero.width);
    await expect(playoffPage.getByRole("heading", { name: "2026 上海冠军赛" })).toBeVisible();
    await expect(playoffPage.getByRole("heading", { name: "淘汰赛预测", exact: true })).toBeVisible();
    await expect(playoffPage.getByText("0 / 14", { exact: true })).toBeVisible();
    await expect(playoffPage.locator(".sh-schedule .sh-match-card")).toHaveCount(1);
    expect(statsRequests).toBe(0);
    await expect(playoffPage.locator('.sh-playoff-toolbar nav button')).toHaveCount(2);
    await expect(playoffPage.locator('.sh-playoff-summary')).toHaveCount(0);
    const bracketGeometry = await playoffPage.evaluate(() => {
      const nodes = [...document.querySelectorAll(".sh-playoff-match")];
      const buttons = [...document.querySelectorAll(".sh-playoff-team-node")];
      const orbs = [...document.querySelectorAll(".sh-playoff-team-orb")];
      const viewport = document.querySelector(".sh-playoff-bracket-viewport");
      const top = (key) => document.querySelector(`[data-match-key="${key}"]`)?.getBoundingClientRect().top;
      return {
        nodeSizes: [...new Set(nodes.map((node) => `${node.getBoundingClientRect().width}x${node.getBoundingClientRect().height}`))],
        buttonSizes: [...new Set(buttons.map((button) => `${button.getBoundingClientRect().width}x${button.getBoundingClientRect().height}`))],
        orbDiameters: [...new Set(orbs.map((orb) => Math.round(orb.getBoundingClientRect().width)))],
        locallyScrollable: viewport ? viewport.scrollWidth > viewport.clientWidth : true,
        wb7Top: top("WB7"), gfTop: top("GF"), lb6Top: top("LB6"), championTop: document.querySelector(".sh-playoff-champion")?.getBoundingClientRect().top,
      };
    });
    expect(bracketGeometry.nodeSizes).toEqual([viewport.width >= 1200 ? "148x160" : `${viewport.width - 28}x134`]);
    expect(bracketGeometry.buttonSizes).toEqual([viewport.width >= 1200 ? "88x64" : "88x82"]);
    expect(bracketGeometry.orbDiameters).toEqual([46]);
    if (viewport.width >= 1200) expect(bracketGeometry.locallyScrollable).toBe(true);
    if (viewport.width >= 1200) {
      expect(bracketGeometry.gfTop).toBe(bracketGeometry.wb7Top);
      expect(bracketGeometry.championTop).toBe(bracketGeometry.gfTop);
      expect(bracketGeometry.lb6Top).toBeGreaterThan(bracketGeometry.gfTop);
    }
    if (viewport.width >= 1200) {
      const layout = await playoffPage.evaluate(() => {
        const schedule = document.querySelector(".sh-schedule").getBoundingClientRect();
        const workspace = document.querySelector(".sh-workspace").getBoundingClientRect();
        const bracket = document.querySelector(".sh-playoff-bracket-grid").getBoundingClientRect();
        return { scheduleWidth: schedule.width, gap: workspace.left - schedule.right, bracketWidth: bracket.width };
      });
      expect(layout.scheduleWidth).toBe(340);
      expect(layout.gap).toBe(24);
      expect(layout.bracketWidth).toBe(1242);
    }
    await expect(playoffPage.locator(".sh-playoff-source")).toHaveCount(6);
    await expect(playoffPage.locator('[data-match-key="LB1"] .sh-playoff-source')).toContainText("WB1 败者 vs WB2 败者");
    await expect(playoffPage.locator('[data-match-key="LB3"] .sh-playoff-source')).toContainText("LB1 胜者 vs WB6 败者");
    await expect(playoffPage.locator('[data-match-key="LB6"] .sh-playoff-source')).toContainText("LB5 胜者 vs WB7 败者");
    await expect(playoffPage.locator(".sh-playoff-connectors path.is-loser, .sh-playoff-match-lines path.is-incoming-loser")).toHaveCount(0);
    await expect(playoffPage.locator(".sh-playoff-champion.is-tbd")).toContainText("TBD");
    await expect(playoffPage.locator('.sh-playoff-connectors path[data-from="GF"][data-to="champion"]')).toHaveCount(1);
    const matchNode = (key) => playoffPage.locator(`[data-match-key="${key}"]`);
    await expect(matchNode("WB1").locator("button").first()).toHaveClass(/is-default/);
    await expect(matchNode("WB5").locator("button").first()).toHaveClass(/is-tbd/);
    await expect(matchNode("WB5").locator("button").first()).toBeDisabled();
    await matchNode("WB1").locator("button").first().focus();
    await playoffPage.keyboard.press("Enter");
    await matchNode("WB2").locator("button").first().click();
    await expect(matchNode("WB1").locator("button").first()).toHaveAttribute("aria-pressed", "true");
    await expect(matchNode("WB1").locator("button").first()).toHaveClass(/is-predicted/);
    await expect(matchNode("WB1").locator(".sh-playoff-team-pick")).toHaveCount(1);
    await expect(matchNode("WB1").locator(".sh-playoff-team-check")).toHaveCount(0);
    await expect(playoffPage.locator(".sh-playoff-connectors path[data-from=WB1][data-to=WB5]")).toHaveClass(/is-predicted/);
    await expect(matchNode("WB5")).toContainText("NRG");
    await expect(matchNode("LB1")).toContainText("G2");
    await expect(matchNode("WB5").locator("button").first()).toBeEnabled();
    await playoffPage.getByRole("button", { name: "汇总", exact: true }).click();
    await expect(playoffPage.getByText("还差 12 场预测").first()).toBeVisible();
    await expect(playoffPage.locator(".sh-playoff-bracket-grid, .sh-schedule")).toHaveCount(0);
    await expect(playoffPage.locator("[data-poster-preview]")).toHaveCount(1);
    if (statsFail) {
      await expect(playoffPage.getByText("预测统计暂时无法读取")).toBeVisible();
      statsFail = false;
      await playoffPage.getByRole("button", { name: "重试" }).click();
    }
    await expect(playoffPage.locator(".sh-playoff-stats-count")).toHaveText("2 份完整预测");
    expect(statsRequests).toBe(viewport.width === 320 ? 2 : 1);
    await playoffPage.getByRole("button", { name: "返回对阵预测" }).click();
    await expect(matchNode("WB1").locator("button").first()).toHaveAttribute("aria-pressed", "true");
    for (let index = 0; index < 12; index += 1) {
      const nextMatch = playoffPage.locator(".sh-playoff-match:not(.is-picked)").filter({ has: playoffPage.locator("button:not([disabled])") }).first();
      await expect(nextMatch).toBeVisible();
      await nextMatch.locator("button:not([disabled])").first().click();
    }
    await expect(playoffPage.getByText("14 / 14", { exact: true })).toBeVisible();
    await expect(playoffPage.locator(".sh-playoff-champion.is-predicted strong")).toHaveText(await matchNode("GF").locator("button.is-predicted strong").textContent());
    const saveButton = playoffPage.getByRole("button", { name: "保存淘汰赛预测" });
    await expect(saveButton).toBeEnabled();
    await matchNode("WB1").locator("button").nth(1).click();
    await expect(playoffPage.getByText("14 / 14", { exact: true })).toHaveCount(0);
    for (let index = 0; index < 14; index += 1) {
      if (await playoffPage.getByText("14 / 14", { exact: true }).count()) break;
      const nextMatch = playoffPage.locator(".sh-playoff-match:not(.is-picked)").filter({ has: playoffPage.locator("button:not([disabled])") }).first();
      await nextMatch.locator("button:not([disabled])").first().click();
    }
    await playoffPage.getByRole("button", { name: "保存淘汰赛预测" }).click();
    await expect(playoffPage.getByText("淘汰赛完整预测已保存", { exact: true })).toBeVisible();
    expect(Object.keys(savedPicks)).toHaveLength(14);
    completePlayoffPicks = { ...savedPicks };
    await playoffPage.reload();
    await expect(playoffPage.getByText("14 / 14", { exact: true })).toBeVisible();
    await expect(playoffPage.locator(".sh-playoff-match.is-picked")).toHaveCount(14);
    await expect(playoffPage.getByText(/最后保存：/)).toBeVisible();
    await playoffPage.getByRole("button", { name: "汇总", exact: true }).click();
    await expect(playoffPage.locator(".sh-playoff-bracket-grid, .sh-schedule")).toHaveCount(0);
    await expect(playoffPage.locator(".sh-playoff-stats-count")).toHaveText("2 份完整预测");
    await expect(playoffPage.locator(".sh-playoff-stats-stage h4")).toHaveText(["冠军预测", "总决赛入选率", "最终四强入选率"]);
    await expect(playoffPage.locator(".sh-playoff-stats-stage li")).toHaveCount(24);
    await expect(playoffPage.locator(".sh-playoff-stats-stage li .sh-team-mark img")).toHaveCount(24);
    await expect(playoffPage.locator(".sh-playoff-stats-stage li").first()).toContainText("100%");
    const posterImage = playoffPage.getByRole("img", { name: "我的上海冠军赛淘汰赛预测分享海报" });
    await expect(posterImage).toBeVisible();
    await expect.poll(() => posterImage.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
    const summaryLayout = await playoffPage.locator(".sh-playoff-summary-layout").evaluate((layout) => {
      const [resultCard, posterCard] = [...layout.children].map((child) => child.getBoundingClientRect());
      const sections = [...layout.querySelectorAll(".sh-playoff-stats-stage")].map((section) => section.getBoundingClientRect());
      return { resultWidth: resultCard.width, posterWidth: posterCard.width, resultHeight: resultCard.height, posterHeight: posterCard.height, topAligned: resultCard.top === posterCard.top, verticalSections: sections.every((section, index) => index === 0 || section.top >= sections[index - 1].bottom) };
    });
    expect(summaryLayout.verticalSections).toBe(true);
    if (viewport.width >= 1200) {
      expect(summaryLayout.resultWidth / (summaryLayout.resultWidth + summaryLayout.posterWidth)).toBeCloseTo(0.42, 2);
      expect(summaryLayout.resultHeight).toBe(summaryLayout.posterHeight);
      expect(summaryLayout.topAligned).toBe(true);
    }
    const posterGeometry = await posterImage.evaluate((poster) => {
      const { width, height } = poster.getBoundingClientRect();
      return { ratio: width / height, naturalWidth: poster.naturalWidth, naturalHeight: poster.naturalHeight };
    });
    expect(posterGeometry.ratio).toBeCloseTo(9 / 16, 2);
    expect(posterGeometry.naturalWidth).toBe(941);
    expect(posterGeometry.naturalHeight).toBe(1672);
    await playoffPage.screenshot({ path: `${output}/playoffs-summary-${viewport.width}.png`, fullPage: true });
    if (viewport.width === 1365) {
      const downloadPromise = playoffPage.waitForEvent("download");
      await playoffPage.getByRole("button", { name: "保存分享海报" }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toContain("淘汰赛预测.png");
    }
    expect(await playoffPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await playoffPage.getByRole("button", { name: "对阵预测", exact: true }).click();
    await expect(playoffPage.locator(".sh-playoff-match.is-picked")).toHaveCount(14);
    if (viewport.width >= 1200) {
      await playoffPage.locator(".sh-playoff-bracket-viewport").evaluate((node) => { node.scrollLeft = node.scrollWidth; });
      await playoffPage.screenshot({ path: `${output}/playoffs-right-${viewport.width}.png`, fullPage: true });
    }
    if (viewport.width <= 760) {
      expect(await playoffPage.locator(".sh-playoff-lane").first().evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      expect(await playoffPage.locator(".sh-playoff-match > button").evaluateAll((buttons) => buttons.every((button) => button.getBoundingClientRect().height >= 44))).toBe(true);
      expect(await playoffPage.locator(".sh-playoff-lane").evaluateAll((lanes) => lanes.map((lane) => lane.querySelector("h3")?.textContent))).toEqual(["胜者组", "败者组", "总决赛"]);
    }
    await playoffPage.screenshot({ path: `${output}/playoffs-${viewport.width}.png`, fullPage: true });
    expect(errors).toEqual([]);
    await playoffContext.close();
  }

  const waitingContext = await fixtureContext({ width: 390, height: 844 });
  const waitingPage = await waitingContext.newPage();
  await waitingPage.route("**/api/v1/tournaments/shanghai-2026/playoffs", (route) => route.fulfill({ json: {
    tournament: { id: "champions-shanghai-2026", slug: "shanghai-2026", name: "2026 无畏契约上海冠军赛", status: "published", startAt: "2026-09-23T16:00:00.000Z", endAt: "2026-10-18T16:00:00.000Z" },
    serverTime: new Date().toISOString(), predictionWindow: { openAt: null, lockAt: null, status: "upcoming", canModify: false },
    seedStatus: { ready: false, count: 0 }, seeds: [], qualifiedTeams: playoffTeams.slice(0, 2), matches: [], myPredictionComplete: false, myPredictionUpdatedAt: null,
    participantCount: 0, authenticated: false, score: null, scoringStatus: { finalFourReady: false, grandFinalistsReady: false, championReady: false },
  } }));
  await waitingPage.goto(`${baseURL}/games/shanghai-2026-playoffs`);
  await expect(waitingPage.getByRole("heading", { name: "已有 2 / 8 支战队晋级" })).toBeVisible();
  await expect(waitingPage.getByText("当前晋级情况：2 / 8")).toBeVisible();
  expect(await waitingPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await waitingPage.screenshot({ path: `${output}/playoffs-waiting-390.png`, fullPage: true });
  await waitingContext.close();

  const stateContext = await fixtureContext({ width: 1365, height: 900 });
  const statePage = await stateContext.newPage();
  let visualState = "A";
  const stateDefinitions = {
    A: { qualified: 0, seedsReady: false, status: "upcoming", picks: {}, saved: false },
    B: { qualified: 4, seedsReady: false, status: "upcoming", picks: {}, saved: false },
    C: { qualified: 8, seedsReady: false, status: "upcoming", picks: {}, saved: false },
    D: { qualified: 8, seedsReady: true, status: "upcoming", picks: {}, saved: false },
    E: { qualified: 8, seedsReady: true, status: "open", picks: {}, saved: false },
    F: { qualified: 8, seedsReady: true, status: "open", picks: Object.fromEntries(playoffMatchKeys.slice(0, 6).map((key) => [key, completePlayoffPicks[key]])), saved: false },
    G: { qualified: 8, seedsReady: true, status: "open", picks: completePlayoffPicks, saved: false },
    H: { qualified: 8, seedsReady: true, status: "open", picks: completePlayoffPicks, saved: true },
    I: { qualified: 8, seedsReady: true, status: "locked", picks: completePlayoffPicks, saved: true },
    J: { qualified: 8, seedsReady: true, status: "locked", picks: completePlayoffPicks, saved: true, actual: "partial" },
    K: { qualified: 8, seedsReady: true, status: "locked", picks: completePlayoffPicks, saved: true, actual: "partial", finalFour: true },
    L: { qualified: 8, seedsReady: true, status: "locked", picks: completePlayoffPicks, saved: true, actual: "partial", finalFour: true, grandFinalists: true },
    M: { qualified: 8, seedsReady: true, status: "locked", picks: completePlayoffPicks, saved: true, actual: "complete", finalFour: true, grandFinalists: true, champion: true },
    N: { qualified: 8, seedsReady: true, status: "locked", picks: completePlayoffPicks, saved: true, actual: "complete", finalFour: true, grandFinalists: true, champion: true, championMiss: true },
  };
  const statePayload = () => {
    const state = stateDefinitions[visualState];
    const open = state.status === "open";
    const upcoming = state.status === "upcoming";
    const myPick = (matchKey) => state.picks[matchKey] ? playoffTeams.find((team) => team.id === state.picks[matchKey]) : null;
    return {
      tournament: { id: "champions-shanghai-2026", slug: "shanghai-2026", name: "2026 无畏契约上海冠军赛", status: "published", startAt: "2026-09-23T16:00:00.000Z", endAt: "2026-10-18T16:00:00.000Z" },
      serverTime: new Date().toISOString(),
      predictionWindow: {
        openAt: !state.seedsReady ? null : upcoming ? new Date(Date.now() + 86_400_000).toISOString() : new Date(Date.now() - 120_000).toISOString(),
        lockAt: !state.seedsReady ? null : open || upcoming ? new Date(Date.now() + 172_800_000).toISOString() : new Date(Date.now() - 60_000).toISOString(),
        status: state.status,
        canModify: open,
      },
      seedStatus: { ready: state.seedsReady, count: state.seedsReady ? 8 : 0 },
      seeds: state.seedsReady ? playoffSeeds : [],
      qualifiedTeams: playoffTeams.slice(0, state.qualified),
      matches: playoffMatchKeys.map((matchKey, index) => {
        const predicted = myPick(matchKey);
        const firstRoundPair = index < 4 ? playoffTeams.slice(index * 2, index * 2 + 2) : [];
        const different = firstRoundPair.find((team) => team.id !== predicted?.id) ?? playoffTeams.find((team) => team.id !== predicted?.id) ?? null;
        const actualTeamA = firstRoundPair[0] ?? predicted;
        const actualTeamB = firstRoundPair[1] ?? different;
        const hasActual = state.actual === "complete" || state.actual === "partial" && index < 2;
        const pending = state.actual === "partial" && index === 2;
        return {
          matchKey,
          teamA: null,
          teamB: null,
          myPrediction: predicted,
          actualTeamA: hasActual || pending ? actualTeamA : null,
          actualTeamB: hasActual || pending ? actualTeamB : null,
          actualWinner: hasActual ? state.championMiss && matchKey === "GF" ? different : state.actual === "complete" || index === 0 ? predicted : different : null,
        };
      }),
      myPredictionComplete: state.saved,
      myPredictionUpdatedAt: state.saved ? "2026-09-30T04:30:00.000Z" : null,
      participantCount: state.saved ? 31 : 29,
      authenticated: true,
      score: {
        groupScore: 8,
        quarterfinalScore: state.finalFour ? 8 : 0,
        semifinalScore: state.grandFinalists ? 6 : 0,
        finalScore: state.champion ? 4 : 0,
        totalScore: 8 + (state.finalFour ? 8 : 0) + (state.grandFinalists ? 6 : 0) + (state.champion ? 4 : 0),
        coinTier: state.champion ? "diamond" : state.finalFour ? "silver" : "bronze",
      },
      scoringStatus: { finalFourReady: Boolean(state.finalFour), grandFinalistsReady: Boolean(state.grandFinalists), championReady: Boolean(state.champion) },
    };
  };
  await statePage.route("**/api/v1/tournaments/shanghai-2026/playoffs", (route) => route.fulfill({ json: statePayload() }));
  for (const state of Object.keys(stateDefinitions)) {
    visualState = state;
    await statePage.goto(`${baseURL}/games/shanghai-2026-playoffs`);
    expect(await statePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (state === "A") await expect(statePage.getByRole("heading", { name: "淘汰赛对阵尚未确定" })).toBeVisible();
    if (state === "B") await expect(statePage.getByRole("heading", { name: "已有 4 / 8 支战队晋级" })).toBeVisible();
    if (state === "C") await expect(statePage.getByRole("heading", { name: "8 支晋级战队已确定" })).toBeVisible();
    if (state === "D") await expect(statePage.getByText(/预测将于.*开放/)).toBeVisible();
    if (state === "E") {
      await expect(statePage.getByText("0 / 14", { exact: true })).toBeVisible();
      await expect(statePage.getByRole("button", { name: "保存淘汰赛预测" })).toBeDisabled();
    }
    if (state === "F") await expect(statePage.getByText("6 / 14", { exact: true })).toBeVisible();
    if (state === "G") {
      await expect(statePage.getByText("14 / 14", { exact: true })).toBeVisible();
      await expect(statePage.getByRole("button", { name: "保存淘汰赛预测" })).toBeEnabled();
    }
    if (state === "H") await expect(statePage.getByRole("button", { name: "保存全部修改" })).toBeVisible();
    if (state === "I") await expect(statePage.getByText("预测已锁定 · 等待赛果")).toBeVisible();
    if (state === "J") {
      await expect(statePage.getByLabel("预测正确").first()).toBeVisible();
      await expect(statePage.getByLabel("预测不同").first()).toBeVisible();
      await expect(statePage.getByLabel("实际赛果待确认").first()).toBeVisible();
      await expect(statePage.locator('[data-match-key="WB1"] .sh-playoff-team-node.is-actual-winner-predicted')).toHaveCount(1);
      await expect(statePage.locator('[data-match-key="WB2"] .sh-playoff-team-node.is-actual-loser-predicted')).toHaveCount(1);
      await expect(statePage.locator('.sh-playoff-connectors path[data-from="WB1"][data-to="WB5"]')).toHaveClass(/is-actual/);
      await expect(statePage.locator('.sh-playoff-connectors path[data-from="WB2"][data-to="WB5"]')).toHaveClass(/is-predicted-missed/);
    }
    if (state === "K") await expect(statePage.getByLabel("各阶段得分")).toContainText("八强8/ 8");
    if (state === "L") await expect(statePage.getByLabel("各阶段得分")).toContainText("半决赛6/ 6");
    if (state === "M") {
      await expect(statePage.getByText(/全部结束/)).toBeVisible();
      await expect(statePage.getByLabel("各阶段得分")).toContainText("决赛4/ 4");
      await expect(statePage.locator(".sh-playoff-match.has-result")).toHaveCount(14);
      await expect(statePage.locator(".sh-playoff-team-node.is-actual-winner-predicted")).toHaveCount(14);
      await expect(statePage.locator(".sh-playoff-champion.is-actual")).toContainText(playoffTeams.find((team) => team.id === completePlayoffPicks.GF)?.shortName ?? "");
    }
    if (state === "N") {
      await expect(statePage.locator(".sh-playoff-champion.is-actual")).toContainText("你预测");
      await expect(statePage.locator(".sh-playoff-champion-missed-pick")).toContainText(playoffTeams.find((team) => team.id === completePlayoffPicks.GF)?.shortName ?? "");
    }
    if (state === "M" || state === "N") {
      const bracketViewport = statePage.locator(".sh-playoff-bracket-viewport");
      await bracketViewport.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
      await statePage.locator(".sh-playoff-champion").scrollIntoViewIfNeeded();
      await expect(statePage.locator(".sh-playoff-champion")).toBeInViewport();
      await bracketViewport.screenshot({ path: `${output}/playoffs-champion-${state}-1365.png` });
    }
    await statePage.screenshot({ path: `${output}/playoffs-state-${state}-1365.png`, fullPage: true });
  }
  await stateContext.close();

  const adminContext = await fixtureContext({ width: 1365, height: 900 });
  const adminPage = await adminContext.newPage();
  const adminResults = {};
  const seedTeam = (slot) => playoffSeeds.find((seed) => seed.slotKey === slot)?.team ?? null;
  const firstRoundSides = {
    WB1: [seedTeam("T1"), seedTeam("T2")], WB2: [seedTeam("T3"), seedTeam("T4")],
    WB3: [seedTeam("T5"), seedTeam("T6")], WB4: [seedTeam("T7"), seedTeam("T8")],
  };
  const loserOf = (matchKey) => firstRoundSides[matchKey]?.find((team) => team?.id !== adminResults[matchKey]?.id) ?? null;
  const adminMatches = () => playoffMatchKeys.map((matchKey) => {
    let sides = firstRoundSides[matchKey] ?? [null, null];
    if (matchKey === "WB5" && adminResults.WB1 && adminResults.WB2) sides = [adminResults.WB1, adminResults.WB2];
    if (matchKey === "LB1" && adminResults.WB1 && adminResults.WB2) sides = [loserOf("WB1"), loserOf("WB2")];
    return { matchKey, actualTeamA: sides[0], actualTeamB: sides[1], actualWinner: adminResults[matchKey] ?? null };
  });
  const adminPayload = () => ({
    tournament: { status: "published", phase: "locked", predictionLockAt: "2026-09-24T04:00:00.000Z", updatedBy: "ui@example.com" },
    groups, matches: [], availableTeams: groups.flatMap((group) => group.teams), results: [], participantCount: 128,
    playoffs: {
      predictionWindow: { openAt: "2026-09-30T04:00:00.000Z", lockAt: "2026-10-01T04:00:00.000Z", status: "locked" },
      seedStatus: { ready: true, count: 8 }, seeds: playoffSeeds, qualifiedTeams: playoffTeams, matches: adminMatches(),
    },
  });
  await adminPage.route("**/api/manage/tournaments/shanghai-2026", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: adminPayload() });
    const body = route.request().postDataJSON();
    if (body.action === "playoff-match-result") {
      const current = adminResults[body.matchKey];
      if (body.matchKey === "WB1" && current && current.id !== body.winnerTeamId && adminResults.WB5) {
        return route.fulfill({ status: 409, json: { code: "PLAYOFF_RESULT_ALREADY_CONSUMED", error: "该比赛结果已经影响后续比赛，不能直接修改。" } });
      }
      adminResults[body.matchKey] = playoffTeams.find((team) => team.id === body.winnerTeamId);
      return route.fulfill({ json: { saved: true, unchanged: current?.id === body.winnerTeamId } });
    }
    return route.fulfill({ json: { saved: true } });
  });
  await adminPage.goto(`${baseURL}/manage/shanghai-2026`);
  const adminSection = adminPage.locator(".sh-playoff-manager");
  await expect(adminSection.getByRole("heading", { name: "淘汰赛", exact: true })).toBeVisible();
  await adminSection.scrollIntoViewIfNeeded();
  await adminSection.getByRole("button", { name: "确认淘汰赛对阵" }).click();
  await expect(adminSection.getByText("淘汰赛首轮对阵已确认")).toBeVisible();
  await adminSection.getByRole("button", { name: "保存预测窗口" }).click();
  await expect(adminSection.getByText("淘汰赛预测窗口已保存")).toBeVisible();
  await expect(adminSection.locator(".sh-playoff-manager-results article.is-ready")).toHaveCount(4);
  await expect(adminSection.locator(".sh-playoff-manager-results article.is-waiting")).toHaveCount(10);
  const adminMatch = (label) => adminSection.locator(".sh-playoff-manager-results article").filter({ hasText: label });
  await adminMatch("胜者组第一轮 · 1").locator("button").first().click();
  await expect(adminMatch("胜者组第一轮 · 1")).toHaveClass(/is-complete/);
  await adminMatch("胜者组第一轮 · 2").locator("button").first().click();
  await expect(adminMatch("胜者组半决赛 · 1")).toHaveClass(/is-ready/);
  await expect(adminMatch("败者组第一轮 · 1")).toHaveClass(/is-ready/);
  await adminMatch("胜者组半决赛 · 1").locator("button").first().click();
  await adminMatch("胜者组第一轮 · 1").locator("button").nth(1).click();
  await expect(adminSection.getByRole("alert")).toContainText("该比赛结果已经影响后续比赛，不能直接修改。");
  await adminMatch("胜者组半决赛 · 1").locator("button.is-selected").click();
  await expect(adminSection.getByText("WB5 实际胜者已保存")).toBeVisible();
  expect(await adminPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await adminSection.screenshot({ path: `${output}/playoffs-admin-1365.png` });
  await adminContext.close();

  const context = await fixtureContext({ width: 1365, height: 900 });
  const page = await context.newPage();
  const predictions = groups.map((group) => ({ groupId: group.id, undefeatedTeamId: group.teams[0].id, qualifiedTeamId: group.teams[1].id, updatedAt: "2026-09-08T08:00:00.000Z" }));
  await page.route("**/api/account**", (route) => route.fulfill({ json: { enabled: true, user: { id: "a".repeat(64), email: "ui@example.com", publicNumber: 2600100 } } }));
  await page.route("**/api/v1/tournaments/shanghai-2026", (route) => route.fulfill({ json: payload("completed", predictions) }));
  await page.goto(`${baseURL}/games/shanghai-2026-group`);
  await expect(page.getByText("12 / 12 分")).toBeVisible();
  const poster = page.locator(".sh-summary-poster canvas");
  await expect(poster).toHaveAttribute("data-ready", "true");
  await expect(poster).toHaveAttribute("width", "1086");
  await expect(poster).toHaveAttribute("height", "1448");
  expect((await poster.boundingBox())?.width).toBeLessThanOrEqual(400);
  const analysis = page.getByLabel("预测数据分析");
  await expect(analysis).toBeVisible();
  const aChart = page.getByRole("group", { name: "A 组预测选择率" });
  await expect(aChart).toBeVisible();
  await expect(aChart.getByLabel("NRG 40%，4 票")).toBeVisible();
  await expect(aChart.locator(".sh-analysis-bar")).toHaveCount(2);
  await page.getByRole("button", { name: "B 组数据" }).click();
  const bChart = page.getByRole("group", { name: "B 组预测选择率" });
  await expect(bChart.getByLabel("VIT 40%，4 票")).toBeVisible();
  expect(await bChart.locator(".sh-analysis-bar").first().evaluate((bar) => [...bar.children].map((segment) => getComputedStyle(segment).flexGrow))).toEqual(["4", "3", "2", "1"]);
  await expect(page.getByRole("button", { name: "保存汇总图" })).toBeEnabled();
  const posterDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "保存汇总图" }).click();
  expect((await posterDownload).suggestedFilename()).toBe("champions-shanghai-2026-group-picks.png");
  await expect(page.getByRole("status").filter({ hasText: "汇总图已生成" })).toBeVisible();
  const filledLogoPixel = await poster.evaluate((canvas) => {
    const context = canvas.getContext("2d");
    const [red, green, blue, alpha] = context.getImageData(58, 759, 1, 1).data;
    return { red, green, blue, alpha };
  });
  expect(filledLogoPixel.alpha).toBe(255);
  expect(filledLogoPixel.red + filledLogoPixel.green + filledLogoPixel.blue).toBeGreaterThan(600);
  await page.screenshot({ path: `${output}/summary-1365.png`, fullPage: true });
  await page.getByRole("button", { name: "A组", exact: true }).click();
  await expect(page.getByText("完全命中").first()).toBeVisible();
  await expect(page.getByText("预测已锁定").first()).toBeVisible();
  await page.screenshot({ path: `${output}/completed-1365.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "总结", exact: true }).click();
  const recapImage = page.getByRole("img", { name: "三千牛棚小组赛竞猜总结图" });
  await expect(recapImage).toBeVisible();
  expect(await recapImage.getAttribute("src")).toContain("summarygroup.png");
  expect((await recapImage.boundingBox())?.width).toBeLessThanOrEqual(310);
  await recapImage.click();
  const recapDialog = page.getByRole("dialog", { name: "小组赛总结原图" });
  await expect(recapDialog).toBeVisible();
  await expect(recapDialog.getByRole("img", { name: "三千牛棚小组赛竞猜总结原图" })).toBeVisible();
  await recapDialog.getByRole("button", { name: "关闭原图" }).click();
  await expect(recapDialog).toBeHidden();
  await page.getByRole("button", { name: "汇总", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".sh-summary-poster canvas")).toHaveAttribute("data-ready", "true");
  await expect(page.getByLabel("预测数据分析")).toBeHidden();
  await expect(page.getByRole("button", { name: "保存汇总图" })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", { configurable: true, value: ({ files }) => files?.[0]?.type === "image/png" });
    Object.defineProperty(navigator, "share", { configurable: true, value: async ({ files }) => { window.__sharedPosterName = files?.[0]?.name; } });
  });
  await page.getByRole("button", { name: "保存汇总图" }).click();
  await expect.poll(() => page.evaluate(() => window.__sharedPosterName)).toBe("champions-shanghai-2026-group-picks.png");
  await expect(page.getByRole("status").filter({ hasText: "已打开系统保存菜单" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: `${output}/summary-390.png`, fullPage: true });
  await context.close();

  const guestContext = await fixtureContext({ width: 390, height: 844 });
  const guestPage = await guestContext.newPage();
  await guestPage.route("**/api/account**", (route) => route.fulfill({ json: { enabled: true, user: null } }));
  await guestPage.route("**/api/v1/tournaments/shanghai-2026", (route) => route.fulfill({ json: { ...payload("open"), authenticated: false } }));
  await guestPage.goto(`${baseURL}/games/shanghai-2026-group`);
  const guestGroup = guestPage.locator("#group-A");
  await guestGroup.getByRole("radio", { name: "NRG 2-0 全胜晋级" }).check({ force: true });
  await guestGroup.getByRole("radio", { name: "G2 另一支晋级" }).check({ force: true });
  await guestGroup.getByRole("button", { name: "保存 A 组并继续" }).click();
  await expect(guestPage.getByRole("dialog", { name: "邮箱登录" })).toBeVisible();
  await guestPage.screenshot({ path: `${output}/guest-login-390.png`, fullPage: true });
  await guestContext.close();
  console.log(`Shanghai prediction UI checks passed. Screenshots: ${output}`);
} finally { await browser.close(); }
