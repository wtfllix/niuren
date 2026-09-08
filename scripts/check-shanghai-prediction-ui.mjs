import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.PREDICTION_UI_URL || "http://localhost:3000";
const output = "/tmp/niuren-shanghai-prediction-ui";
await mkdir(output, { recursive: true });

const ids = ["nrg", "g2", "loud", "100t", "vit", "fut", "tl", "kc", "prx", "ns", "ge", "t1", "jdg", "xlg", "tyl", "edg"];
const names = { nrg: "NRG", g2: "G2 Esports", loud: "LOUD", "100t": "100 Thieves", vit: "Team Vitality", fut: "FUT Esports", tl: "Team Liquid", kc: "Karmine Corp", prx: "Paper Rex", ns: "Nongshim RedForce", ge: "Global Esports", t1: "T1", jdg: "JD Gaming", xlg: "Xi Lai Gaming", tyl: "TYLOO", edg: "EDward Gaming" };
const groups = ["A", "B", "C", "D"].map((name, index) => ({
  id: `champions-shanghai-2026-${name.toLowerCase()}`, name, participantCount: 31 - index,
  teams: ids.slice(index * 4, index * 4 + 4).map((id) => ({ id, name: names[id], shortName: id.toUpperCase(), logo: `/images/shanghai-2026/teams/${id}.png` })),
}));

function payload(phase, predictions = []) {
  const results = groups.map((group) => ({ groupId: group.id, undefeatedQualifiedTeamId: group.teams[0].id, secondQualifiedTeamId: group.teams[1].id }));
  const scores = predictions.map((prediction) => ({ groupId: prediction.groupId, score: 3, undefeatedHit: "perfect", qualifiedHit: "qualified" }));
  const matches = [
    { id: "match-a1", stage: "A 组首轮", startsAt: "2026-09-24T08:00:00.000Z", bestOf: 3, teamA: groups[0].teams[0], teamB: groups[0].teams[1] },
    { id: "match-b1", stage: "B 组首轮", startsAt: "2026-09-24T11:00:00.000Z", bestOf: 3, teamA: groups[1].teams[0], teamB: groups[1].teams[1] },
    { id: "match-tbd", stage: "胜者组", startsAt: "2026-09-26T08:00:00.000Z", bestOf: 3, teamA: null, teamB: null },
  ];
  return {
    tournament: { id: "champions-shanghai-2026", slug: "shanghai-2026", name: "2026 无畏契约上海冠军赛", startAt: "2026-09-23T16:00:00.000Z", endAt: "2026-10-18T16:00:00.000Z", predictionLockAt: phase === "open" ? "2099-09-24T04:00:00.000Z" : "2026-09-24T04:00:00.000Z", phase, serverTime: "2026-09-08T08:00:00.000Z" },
    groups, matches, participantCount: 128, authenticated: true, myPredictions: predictions,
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
    await page.route("**/api/v1/tournaments/shanghai-2026/predictions", async (route) => {
      const body = route.request().postDataJSON();
      predictions = [...predictions.filter((item) => item.groupId !== body.groupId), { ...body, updatedAt: new Date().toISOString() }];
      await route.fulfill({ json: { prediction: predictions.at(-1), message: "A 组预测已保存" } });
    });
    await page.route("**/api/v1/tournaments/shanghai-2026", (route) => route.fulfill({ json: payload("open", predictions) }));
    await page.goto(`${baseURL}/games/shanghai-2026`);
    await expect(page.getByRole("heading", { name: "2026 上海冠军赛" })).toBeVisible();
    await expect(page.getByText("128 人")).toBeVisible();
    await expect(page.getByRole("heading", { name: "小组赛赛程" })).toBeVisible();
    await expect(page.locator(".sh-match-card")).toHaveCount(3);
    const aGroup = page.locator("#group-A");
    await aGroup.getByRole("radio", { name: "NRG 2-0 全胜晋级" }).check({ force: true });
    await expect(aGroup.getByRole("radio", { name: "NRG 另一支晋级" })).toBeDisabled();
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
  await page.goto(`${baseURL}/games/shanghai-2026`);
  await expect(page.getByText("12 / 12 分")).toBeVisible();
  await page.getByRole("button", { name: "A", exact: true }).click();
  await expect(page.getByText("完全命中").first()).toBeVisible();
  await expect(page.getByText("预测已锁定").first()).toBeVisible();
  await page.screenshot({ path: `${output}/completed-1365.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await context.close();

  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guestPage = await guestContext.newPage();
  await guestPage.route("**/api/account**", (route) => route.fulfill({ json: { enabled: true, user: null } }));
  await guestPage.route("**/api/v1/tournaments/shanghai-2026", (route) => route.fulfill({ json: { ...payload("open"), authenticated: false } }));
  await guestPage.goto(`${baseURL}/games/shanghai-2026`);
  const guestGroup = guestPage.locator("#group-A");
  await guestGroup.getByRole("radio", { name: "NRG 2-0 全胜晋级" }).check({ force: true });
  await guestGroup.getByRole("radio", { name: "G2 另一支晋级" }).check({ force: true });
  await guestGroup.getByRole("button", { name: "保存 A 组并继续" }).click();
  await expect(guestPage.getByRole("dialog", { name: "邮箱登录" })).toBeVisible();
  await guestPage.screenshot({ path: `${output}/guest-login-390.png`, fullPage: true });
  await guestContext.close();
  console.log(`Shanghai prediction UI checks passed. Screenshots: ${output}`);
} finally { await browser.close(); }
