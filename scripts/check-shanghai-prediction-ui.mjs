import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.PREDICTION_UI_URL || "http://localhost:3000";
const output = "/tmp/niuren-shanghai-prediction-ui";
await mkdir(output, { recursive: true });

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
    tournament: { id: "champions-shanghai-2026", slug: "shanghai-2026", name: "2026 无畏契约上海冠军赛", startAt: "2026-09-23T16:00:00.000Z", endAt: "2026-10-18T16:00:00.000Z", predictionLockAt: phase === "open" ? "2099-09-24T04:00:00.000Z" : "2026-09-24T04:00:00.000Z", phase, serverTime: "2026-09-24T02:00:00.000Z" },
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
try {
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    const context = await browser.newContext({ viewport });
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

  const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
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

  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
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
