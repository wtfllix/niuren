import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.ACCOUNT_UI_URL || "http://localhost:3000";
const output = "/tmp/niuren-account-ui";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    const context = await browser.newContext({ viewport, reducedMotion: viewport.width === 320 ? "reduce" : "no-preference" });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let loggedIn = false;
    let merged = false;
    let deleted = false;
    let numberAcknowledged = false;
    let avatarUrl;
    let residentName = "";
    let residentAddress = null;
    let selectedResidentStatusId = null;
    const residentStatuses = [
      { id: "newborn_calf", label: "初生牛犊", unlockDays: 0 },
      { id: "little_calf", label: "小牛崽", unlockDays: 7 },
      { id: "resident_calf", label: "常住牛崽", unlockDays: 30 },
      { id: "cowshed_expert", label: "牛棚达人", unlockDays: 100 },
      { id: "cowshed_old_friend", label: "牛棚老友", unlockDays: 365 },
    ];
    const mockResidentStatus = () => {
      const totalCheckinDays = 43;
      const unlocked = residentStatuses.filter((status) => totalCheckinDays >= status.unlockDays);
      const next = residentStatuses.find((status) => totalCheckinDays < status.unlockDays);
      return { selectedId: selectedResidentStatusId, display: selectedResidentStatusId ? residentStatuses.find((status) => status.id === selectedResidentStatusId) : unlocked.at(-1), unlocked,
        all: residentStatuses.map((status) => ({ ...status, unlocked: totalCheckinDays >= status.unlockDays, remainingDays: Math.max(status.unlockDays - totalCheckinDays, 0) })),
        next: next ? { ...next, remainingDays: next.unlockDays - totalCheckinDays } : null, auto: selectedResidentStatusId === null, totalCheckinDays };
    };
    const ownedHonorIds = ["chat", "predict", "watch", "star", "oracle", "companion", "first_resident", "left_a_mark", "shanghai_pickem_bronze", "anniversary", "event", "regular", "special", "shanghai-champion"];
    const honorDetails = {
      chat: ["热心交流", "CHAT", "medal", "circle"], predict: ["竞猜达人", "PREDICT", "medal", "square"],
      watch: ["追剧达人", "WATCH", "medal", "circle"], star: ["社区之星", "STAR", "medal", "square"],
      oracle: ["神预测", "ORACLE", "medal", "circle"], companion: ["陪伴达人", "COMPANION", "medal", "square"],
      first_resident: ["正式入住", "RESIDENT", "sticker", "square"], left_a_mark: ["留下足迹", "FOOTPRINT", "sticker", "circle"],
      shanghai_pickem_bronze: ["上海冠军赛铜币", "PICK'EMS BRONZE", "medal", "circle"],
      anniversary: ["周年纪念", "ANNIVERSARY", "sticker", "circle"], event: ["活动参与", "EVENT", "sticker", "square"],
      regular: ["牛棚常驻", "REGULAR", "sticker", "circle"], special: ["特别纪念", "SPECIAL", "sticker", "square"],
      "shanghai-champion": ["上海冠军赛", "SHANGHAI", "sticker", "circle"],
    };
    const collection = [
      ...ownedHonorIds.map((id) => {
        const [label, english, type, shape] = honorDetails[id];
        const imageUrl = ["first_resident", "left_a_mark", "shanghai_pickem_bronze"].includes(id) ? `/images/account/honors/${id}.png` : undefined;
        return { id, label, english, type, shape, imageUrl, owned: true, unlockedAt: "2026-09-10T06:00:00.000Z", unlockDescription: "已获得", secret: false, progress: null };
      }),
      { id: "checkin_30", label: "牛棚熟客", english: "FAMILIAR FACE", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_30-web-v1.webp", owned: false, unlockedAt: null, unlockDescription: "累计打卡 30 天", secret: false, progress: { current: 18, target: 30, unit: "天" } },
      { id: "shanghai_pickem_gold", label: "上海冠军赛金币", english: "PICK'EMS GOLD", type: "medal", shape: "circle", imageUrl: "/images/account/honors/shanghai_pickem_gold-web-v1.webp", owned: false, unlockedAt: null, unlockDescription: "上海冠军赛竞猜最终得分达到 18 分", secret: false, progress: null },
      { id: "hidden-honor-16", label: "隐藏荣誉", english: "HIDDEN HONOR", type: "sticker", shape: "circle", owned: false, unlockedAt: null, unlockDescription: "解锁后揭晓", secret: true, progress: null },
    ];
    let displayedHonorIds = ["chat", "predict", "watch", "star"];
    const pending = [{ id: "a".repeat(64), createdAt: "2026-09-06T09:00:00Z", counts: { notes: 2, personRatings: 1, danmuFavorites: 3 } }];
    await page.route("**/api/account**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === "/api/account/check-in") {
        await route.fulfill({ json: { ok: true, checkin: { checkedInToday: false, totalDays: 0, lastCheckinDate: null }, newHonors: [] } });
        return;
      }
      if (url.pathname === "/api/account/avatar") {
        avatarUrl = "/images/say-note-cow.png";
        await route.fulfill({ json: { avatarUrl } });
        return;
      }
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        if (body.action === "update-name") {
          residentName = body.name.replace(/\s+/gu, " ").trim();
          await route.fulfill({ json: { ok: true, name: residentName } });
          return;
        }
        if (body.action === "update-niu-address") {
          residentAddress = body.niuAddress;
          await route.fulfill({ json: { ok: true, niuAddress: residentAddress } });
          return;
        }
        if (body.action === "update-honor-display") {
          displayedHonorIds = [...body.honorIds];
          await route.fulfill({ json: { ok: true, honorIds: displayedHonorIds } });
          return;
        }
        if (body.action === "update-resident-status") {
          selectedResidentStatusId = body.selectedResidentStatusId;
          await route.fulfill({ json: { ok: true, residentStatus: mockResidentStatus() } });
          return;
        }
        if (body.action === "merge") merged = true;
        if (body.action === "delete-content") deleted = true;
        if (body.action === "acknowledge-number") numberAcknowledged = true;
        await route.fulfill({ json: { ok: true } });
      } else if (url.searchParams.has("section")) {
        await route.fulfill({ json: { items: deleted ? [] : [{ id: "1", nickname: "旧昵称", content: "历史便利贴内容保持原样。", createdAt: "2026-09-06T09:00:00Z", status: "pending" }], hasMore: false } });
      } else {
        await route.fulfill({ json: { enabled: true, user: loggedIn ? { id: "b".repeat(64), name: residentName, email: "a.long.email.address.for.mobile.check@example.com", publicNumber: 2600100, joinedAt: "2026-09-10T06:00:00.000Z", avatarUrl, niuAddress: residentAddress, locationProvince: "浙江省", locationCity: "杭州市" } : null, revealNumber: loggedIn && !numberAcknowledged, pending: merged ? [] : pending, honors: loggedIn ? { owned: ownedHonorIds.map((id) => ({ id, unlockedAt: "2026-09-10T06:00:00.000Z", source: "ui-test" })), display: displayedHonorIds, collection } : undefined, residentStatus: loggedIn ? mockResidentStatus() : undefined } });
      }
    });
    await page.route("**/api/auth/**", async (route) => {
      if (route.request().url().includes("sign-in/email-otp")) loggedIn = true;
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(baseURL);
    await expect(page.getByRole("dialog", { name: "邮箱登录" })).toBeVisible();
    await expect(page.getByText("欢迎来到三千牛棚", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "继续游客浏览" }).click();
    await page.reload();
    await expect(page.getByRole("dialog", { name: "邮箱登录" })).toHaveCount(0);
    await page.goto(`${baseURL}/account`);
    await page.getByRole("button", { name: "邮箱登录", exact: true }).last().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const centered = await page.getByRole("dialog").boundingBox();
    expect(Math.abs(centered.x + centered.width / 2 - viewport.width / 2)).toBeLessThan(2);
    await expect(page.getByRole("button", { name: "继续游客浏览" })).toBeVisible();
    await page.getByRole("button", { name: "继续游客浏览" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "邮箱登录", exact: true }).last().click();
    await page.getByLabel("邮箱", { exact: true }).fill("test@example.com");
    await page.getByRole("button", { name: "发送验证码", exact: true }).click();
    await expect(page.getByRole("button", { name: /秒后重新发送/ })).toBeDisabled();
    await page.screenshot({ path: `${output}/login-${viewport.width}.png`, fullPage: true });
    await page.getByLabel("六位验证码", { exact: true }).fill("123456");
    await page.getByRole("button", { name: "验证并登录" }).click();
    await expect(page.getByRole("heading", { name: "保存游客记录" })).toBeVisible();
    await expect(page.getByRole("button", { name: "稍后处理" })).toBeVisible();
    await page.screenshot({ path: `${output}/import-${viewport.width}.png`, fullPage: true });
    if (viewport.width === 1365) {
      await page.getByRole("button", { name: "稍后处理" }).click();
    } else {
      await page.getByRole("button", { name: "保存到账号" }).click();
    }
    await expect(page.getByRole("heading", { name: "欢迎加入牛棚" })).toBeVisible();
    await expect(page.getByText("2600100", { exact: true })).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${output}/number-reveal-${viewport.width}.png`, fullPage: true });
    await page.getByRole("button", { name: "收下通行证" }).click();
    await expect(page.getByText(/NIU ID 2600100/)).toBeVisible();
    const passport = page.getByLabel("三千牛棚社区通行证");
    await expect(passport).toBeVisible();
    if (viewport.width === 1365) {
      const editorBox = await page.locator(".account-permit-editor").boundingBox();
      const stageBox = await passport.locator(".account-passport-stage").boundingBox();
      expect(Math.abs(editorBox.y - stageBox.y)).toBeLessThanOrEqual(16);
    }
    const passportCard = passport.getByRole("button", { name: "查看我的三千牛棚通行证详情" });
    await expect(passportCard).toBeVisible();
    await expect(passport.getByLabel("通行证背面内容页")).toHaveAttribute("aria-hidden", "true");
    const coverTemplate = passport.locator(".account-passport-cover-template");
    await expect(coverTemplate).toBeVisible();
    await coverTemplate.evaluate((image) => image.decode());
    await passportCard.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(180);
    await page.screenshot({ path: `${output}/passport-flip-mid-${viewport.width}.png`, fullPage: true });
    await expect(passport.getByRole("status")).toHaveText("通行证背面已显示");
    await expect(passport.getByText("三千牛棚 · 居住许可", { exact: true })).toBeVisible();
    await expect(passport.getByText("NIU-2600100", { exact: true })).toBeVisible();
    await expect(passport.getByRole("definition").filter({ hasText: "2026.09.10" })).toBeVisible();
    await expect(passport.getByRole("definition").filter({ hasText: /^\d+ 天$/ })).toBeVisible();
    const residentStatusRow = passport.locator(".account-passport-identity dl > div").nth(3).locator("dd");
    await expect(residentStatusRow).toHaveText("常住牛崽");
    const residentEditor = page.locator(".account-permit-resident-status");
    await expect(residentEditor).toContainText("累计签到 43 天");
    const statusTrigger = residentEditor.locator(".account-resident-trigger");
    const statusPopover = residentEditor.getByRole("dialog", { name: "选择居民身份" });
    await expect(statusPopover).not.toBeVisible();
    const saveButton = page.getByRole("button", { name: "保存所有信息" });
    const saveYBefore = await saveButton.evaluate((button) => button.getBoundingClientRect().top + window.scrollY);
    await statusTrigger.click();
    await expect(statusPopover).toBeVisible();
    await expect(statusTrigger).toHaveAttribute("aria-expanded", "true");
    const saveYOpen = await saveButton.evaluate((button) => button.getBoundingClientRect().top + window.scrollY);
    expect(Math.abs(saveYOpen - saveYBefore)).toBeLessThan(1);
    await page.waitForTimeout(220);
    await page.screenshot({ path: `${output}/resident-popover-${viewport.width}.png`, fullPage: true });
    await expect(statusPopover.locator(".account-resident-choice.is-locked")).toHaveCount(2);
    await expect(statusPopover).toContainText("还差 57 天");
    await expect(statusPopover.getByText("还差 57 天")).toHaveCount(1);
    await expect(statusPopover.getByText(/还差 322 天/)).toHaveCount(0);
    await expect(statusPopover.getByRole("switch", { name: "自动使用最新身份" })).toHaveAttribute("aria-checked", "true");
    await statusPopover.getByRole("button", { name: /小牛崽/ }).click();
    await expect(statusPopover).not.toBeVisible();
    await expect(statusTrigger).toBeFocused();
    await expect(residentStatusRow).toHaveText("小牛崽");
    await statusTrigger.click();
    await expect(statusPopover.getByRole("switch", { name: "自动使用最新身份" })).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Escape");
    await expect(statusPopover).not.toBeVisible();
    await expect(statusTrigger).toBeFocused();
    await statusTrigger.click();
    await page.getByRole("heading", { name: "编辑居住许可" }).click();
    await expect(statusPopover).not.toBeVisible();
    await page.getByRole("button", { name: "取消修改" }).click();
    await expect(residentStatusRow).toHaveText("常住牛崽");
    await expect(passport.getByRole("heading", { name: "牛棚荣誉 NIU HONORS" })).toBeVisible();
    await expect(passport.locator(".account-passport-honor-grid > li")).toHaveCount(8);
    await expect(passport.locator(".account-passport-honor-grid > li.is-empty")).toHaveCount(4);
    await expect(passport.getByText("a.long.email.address.for.mobile.check@example.com", { exact: true })).toHaveCount(0);
    const passportBox = await passport.locator(".account-passport").boundingBox();
    expect(Math.abs(passportBox.width / passportBox.height - 90 / 127)).toBeLessThan(.015);
    await expect(passport.getByLabel("通行证背面内容页")).toBeVisible();
    const passportFooterBox = await passport.locator(".account-passport-footer").boundingBox();
    expect(passportFooterBox.y + passportFooterBox.height).toBeLessThanOrEqual(passportBox.y + passportBox.height + 1);
    const addressPool = ["海洋公园", "三哥田螺", "杭州出租屋", "海底捞", "芜湖团播基地", "丫海悬城", "童话小镇"];
    const addressSelect = page.getByLabel("选择牛棚住址");
    const initialAddress = await addressSelect.inputValue();
    expect(addressPool).toContain(initialAddress);
    await expect(passport.getByText(initialAddress, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "随机换一个牛棚住址" }).click();
    const changedAddress = await addressSelect.inputValue();
    expect(addressPool).toContain(changedAddress);
    expect(changedAddress).not.toBe(initialAddress);
    await expect(passport.getByText(changedAddress, { exact: true })).toBeVisible();
    await expect(addressSelect.locator('option[value="浙江省杭州市"]')).toHaveCount(1);
    await addressSelect.selectOption("浙江省杭州市");
    await expect(passport.getByText("浙江省杭州市", { exact: true })).toBeVisible();
    await addressSelect.selectOption(changedAddress);
    const shareButton = page.getByRole("button", { name: "分享我的居住许可", exact: true });
    await shareButton.click();
    const shareDialog = page.getByRole("dialog", { name: "分享我的居住许可" });
    await expect(shareDialog).toBeVisible();
    await expect(shareDialog.getByText("分享图将根据当前预览生成", { exact: true })).toBeVisible();
    const sharePages = shareDialog.locator(".account-share-preview-content .account-passport-page");
    await expect(sharePages).toHaveCount(2);
    await expect(shareDialog.locator(".account-share-preview-content").getByText(changedAddress, { exact: true })).toBeVisible();
    const shareCanvas = shareDialog.locator("[data-share-preview-canvas]");
    await expect(shareCanvas).toHaveCount(1);
    const permitPage = shareCanvas.locator('[data-permit-page="true"]');
    const coverPage = shareCanvas.locator('[data-cover-page="true"]');
    await expect(permitPage).toHaveCount(1);
    await expect(coverPage).toHaveCount(1);
    if (viewport.width === 1365) {
      const frontBox = await sharePages.nth(0).boundingBox();
      const backBox = await sharePages.nth(1).boundingBox();
      expect(frontBox.width).toBeGreaterThan(0);
      expect(Math.abs(frontBox.y - backBox.y)).toBeLessThanOrEqual(2);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const downloadPromise = page.waitForEvent("download");
        await shareDialog.getByRole("button", { name: "下载信息页", exact: true }).click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toContain("信息页");
        await download.saveAs(`${output}/permit-${viewport.width}-${attempt + 1}.png`);
      }
      const downloadPromise = page.waitForEvent("download");
      await shareDialog.getByRole("button", { name: "下载双页分享图", exact: true }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toContain("双页分享图");
      await download.saveAs(`${output}/share-${viewport.width}.png`);
    }
    await shareDialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(shareDialog).toHaveCount(0);
    await saveButton.click();
    await expect(page.locator(".account-permit-saved")).toHaveText("已保存");
    await expect(saveButton).toBeDisabled();
    await page.reload();
    await expect(addressSelect).toHaveValue(changedAddress);
    await passportCard.click();
    await expect(passport.getByRole("status")).toHaveText("通行证背面已显示");
    await expect(passport.getByText(changedAddress, { exact: true })).toBeVisible();
    const manageHonors = page.getByRole("button", { name: /管理荣誉展示/ });
    await manageHonors.click();
    const honorDialog = page.getByRole("dialog", { name: "牛棚荣誉库" });
    await expect(honorDialog).toBeVisible();
    await expect(honorDialog.getByText("已选 4 / 8", { exact: true })).toBeVisible();
    await expect(honorDialog.locator(".account-honor-library-card.is-selected")).toHaveCount(4);
    await expect(honorDialog.locator(".account-honor-library-card.is-locked")).toHaveCount(3);
    const lockedGold = honorDialog.locator(".account-honor-library-card").filter({ hasText: "上海冠军赛金币" });
    const lockedCheckin = honorDialog.locator(".account-honor-library-card").filter({ hasText: "牛棚熟客" });
    await expect(lockedGold).toBeDisabled();
    await expect(lockedGold).toContainText("未解锁");
    await expect(lockedCheckin).toContainText("18 / 30 天");
    await expect(lockedCheckin.locator(".account-honor-library-mark")).toHaveCSS("filter", "grayscale(1) saturate(0)");
    await expect(lockedCheckin.locator(".account-honor-order")).toHaveCount(0);
    await expect(honorDialog.locator(".account-honor-library-card.is-owned").first().locator(".account-honor-library-mark")).toHaveCSS("filter", "none");
    await expect(honorDialog.locator(".account-honor-library-card").filter({ hasText: "隐藏荣誉" })).toBeDisabled();
    await expect(honorDialog.locator(".account-honor-selection li.is-filled")).toHaveCount(4);
    await honorDialog.getByRole("button", { name: "勋章", exact: true }).click();
    await expect(lockedGold).toBeVisible();
    await expect(lockedCheckin).toHaveCount(0);
    await honorDialog.getByRole("button", { name: "全部", exact: true }).click();
    await expect(lockedCheckin).toBeVisible();
    await expect(honorDialog.locator(".account-honor-library-card").filter({ hasText: "竞猜达人" }).locator(".account-honor-order")).toHaveText("2");
    await honorDialog.getByRole("button", { name: "贴纸", exact: true }).click();
    await expect(lockedCheckin).toBeVisible();
    await expect(lockedGold).toHaveCount(0);
    await lockedCheckin.scrollIntoViewIfNeeded();
    const lockedCardBox = await lockedCheckin.boundingBox();
    const dialogBox = await honorDialog.boundingBox();
    expect(lockedCardBox.x).toBeGreaterThanOrEqual(dialogBox.x);
    expect(lockedCardBox.x + lockedCardBox.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width);
    await page.screenshot({ path: `${output}/honor-library-locked-${viewport.width}.png`, fullPage: true });
    for (const label of ["周年纪念", "正式入住", "活动参与", "牛棚常驻"]) {
      await honorDialog.locator(".account-honor-library-card").filter({ hasText: label }).click();
    }
    await expect(honorDialog.getByText("已选 8 / 8", { exact: true })).toBeVisible();
    await honorDialog.locator(".account-honor-library-card").filter({ hasText: "特别纪念" }).click();
    await expect(honorDialog.getByText("最多展示 8 个牛棚荣誉", { exact: true })).toBeVisible();
    await honorDialog.getByRole("button", { name: "移除竞猜达人" }).click();
    await expect(honorDialog.getByText("已选 7 / 8", { exact: true })).toBeVisible();
    await expect(honorDialog.locator(".account-honor-selection li").filter({ hasText: "追剧达人" }).locator(".account-honor-selection-number")).toHaveText("2");
    await honorDialog.getByRole("button", { name: "向前移动周年纪念" }).click();
    await page.screenshot({ path: `${output}/honor-library-${viewport.width}.png`, fullPage: true });
    await honorDialog.getByRole("button", { name: "取消", exact: true }).click();
    await expect(honorDialog).toHaveCount(0);
    await expect(manageHonors).toBeFocused();
    await expect(passport.locator(".account-passport-honor-grid > li.is-filled")).toHaveCount(4);
    await expect(passport.getByText("周年纪念", { exact: true })).toHaveCount(0);

    await manageHonors.click();
    await honorDialog.getByRole("button", { name: "贴纸", exact: true }).click();
    await honorDialog.locator(".account-honor-library-card").filter({ hasText: "周年纪念" }).click();
    await honorDialog.getByRole("button", { name: "向前移动周年纪念" }).click();
    await honorDialog.getByRole("button", { name: "应用到居住许可" }).click();
    await expect(honorDialog).toHaveCount(0);
    await expect(passport.locator(".account-passport-honor-grid > li.is-filled")).toHaveCount(5);
    await expect(passport.getByText("周年纪念", { exact: true })).toBeVisible();
    await expect(passport.locator(".account-passport-honor-grid > li").nth(3)).toContainText("周年纪念");
    await expect(saveButton).toBeEnabled();
    await page.getByRole("button", { name: "取消修改" }).click();
    await expect(passport.locator(".account-passport-honor-grid > li.is-filled")).toHaveCount(4);

    await manageHonors.click();
    await honorDialog.getByRole("button", { name: "贴纸", exact: true }).click();
    await honorDialog.locator(".account-honor-library-card").filter({ hasText: "周年纪念" }).click();
    await honorDialog.getByRole("button", { name: "应用到居住许可" }).click();
    const residentNameInput = page.locator("#account-permit-name");
    await expect(residentNameInput).toHaveValue("小牛崽100");
    await expect(passport.getByText("小牛崽100", { exact: true })).toBeVisible();
    await residentNameInput.fill("  牛人   天天开心  ");
    await expect(passport.getByText("牛人   天天开心", { exact: true })).toBeVisible();
    await statusTrigger.click();
    await statusPopover.getByRole("button", { name: /小牛崽/ }).click();
    await saveButton.click();
    await expect(page.locator(".account-permit-saved")).toHaveText("已保存");
    await expect(residentNameInput).toHaveValue("牛人 天天开心");
    await expect(residentStatusRow).toHaveText("小牛崽");
    await residentNameInput.fill("临时昵称");
    await page.getByRole("button", { name: "取消修改" }).click();
    await expect(residentNameInput).toHaveValue("牛人 天天开心");
    await expect(passport.getByText("牛人 天天开心", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator("#account-permit-name")).toHaveValue("牛人 天天开心");
    await expect(page.locator(".account-passport-identity dl > div").nth(3).locator("dd")).toHaveText("小牛崽");
    await expect(page.locator(".account-passport-honor-grid > li.is-filled")).toHaveCount(5);
    await expect(page.locator(".account-passport-honor-grid > li").nth(4)).toContainText("周年纪念");
    await passportCard.click();
    await expect(passport.getByRole("status")).toHaveText("通行证背面已显示");
    await expect(passport.getByText("牛人 天天开心", { exact: true })).toBeVisible();
    await page.locator(".account-permit-resident-status").getByRole("button", { name: "小牛崽" }).click();
    await page.getByRole("switch", { name: "自动使用最新身份" }).click();
    await expect(page.locator(".account-passport-identity dl > div").nth(3).locator("dd")).toHaveText("常住牛崽");
    await page.getByRole("button", { name: "保存所有信息" }).click();
    await expect(page.locator(".account-permit-saved")).toHaveText("已保存");
    const coverAvatar = passport.getByRole("button", { name: "更换头像" }).first();
    await coverAvatar.hover();
    await expect(coverAvatar.locator(".account-avatar-edit-hint")).toBeVisible();
    await coverAvatar.click();
    const avatarDialog = page.getByRole("dialog", { name: "更换头像" });
    await expect(avatarDialog).toBeVisible();
    await avatarDialog.locator('input[type="file"]').setInputFiles("public/images/say-note-cow.png");
    await expect(avatarDialog.getByLabel("头像裁剪预览")).toBeVisible();
    await page.screenshot({ path: `${output}/avatar-editor-${viewport.width}.png`, fullPage: true });
    await avatarDialog.getByRole("button", { name: "保存头像" }).click();
    await expect(avatarDialog).toHaveCount(0);
    await expect(passport.getByAltText("用户头像")).toHaveCount(2);
    await page.screenshot({ path: `${output}/passport-${viewport.width}.png`, fullPage: true });
    await passport.getByRole("button", { name: "返回三千牛棚通行证封面" }).click();
    await expect(passport.getByRole("status")).toHaveText("通行证封面已显示");
    await expect(passportCard).toBeVisible();
    await expect(passport.getByLabel("通行证背面内容页")).toHaveAttribute("aria-hidden", "true");
    await page.getByRole("button", { name: /我的互动/ }).click();
    if (viewport.width === 1365) await expect(page.getByText("待保存的游客记录", { exact: true })).toBeVisible();
    else await expect(page.getByText("待保存的游客记录", { exact: true })).toHaveCount(0);
    await expect(page.getByText("历史便利贴内容保持原样。", { exact: true })).toBeVisible();
    await page.screenshot({ path: `${output}/account-${viewport.width}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "删除这条内容" }).click();
    await expect(page.getByText("暂无记录", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /账号与安全/ }).click();
    await expect(page.getByRole("heading", { name: "账号与安全" })).toBeVisible();
    await page.getByRole("button", { name: "注销账号", exact: true }).click();
    await expect(page.getByRole("heading", { name: "永久注销账号" })).toBeVisible();
    await page.screenshot({ path: `${output}/delete-${viewport.width}.png`, fullPage: true });
    const bounds = await page.getByRole("dialog").boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    expect(errors).toEqual([]);
    await context.close();
  }
  console.log(`Account UI checks passed at desktop, 390px and 320px. Screenshots: ${output}`);
} finally { await browser.close(); }
