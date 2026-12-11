import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { accountDisplayName } from "@/lib/account-profile-validation";

const component = readFileSync("components/account-controls.tsx", "utf8");
const passport = readFileSync("components/account-passport.tsx", "utf8");
const avatarEditor = readFileSync("components/account-avatar-editor.tsx", "utf8");
const honorDialog = readFileSync("components/account-honor-library-dialog.tsx", "utf8");
const honorData = readFileSync("lib/account-honors.ts", "utf8");
const honorArt = readFileSync("components/account-honor-art.tsx", "utf8");
const honorServer = readFileSync("lib/account-honor-server.ts", "utf8");
const accountRoute = readFileSync("app/api/account/route.ts", "utf8");
const honorMigration = readFileSync("deploy/postgres/021-account-honors.sql", "utf8");
const residenceData = readFileSync("lib/account-residences.ts", "utf8");
const css = readFileSync("app/account.css", "utf8");

describe("account workspace", () => {
  it("keeps account modules in an extensible sidebar configuration", () => {
    expect(component).toMatch(/const accountViews = \[[^]*我的通行证[^]*我的互动[^]*账号与安全/);
    expect(component).toContain('useState<AccountView>("passport")');
    expect(component).not.toMatch(/accountViews = \[[^]*待合并记录/);
    expect(component).toContain('aria-label="账号页面"');
    expect(component).toContain('aria-current={view === item.id ? "page" : undefined}');
  });

  it("uses a two-column desktop layout and a compact mobile module switcher", () => {
    expect(css).toMatch(/\.account-workspace\s*\{[^}]*grid-template-columns:/);
    expect(css).toMatch(/@media\s*\(max-width: 760px\)[^]*\.account-nav\s*\{[^}]*grid-template-columns:\s*repeat\(4,/);
  });

  it("flips a single passport sheet between its cover and detail side", () => {
    expect(component).toContain('id: "passport", label: "我的通行证"');
    expect(component).toContain('view !== "passport" && <header className="account-view-header">');
    expect(component).toContain('className="account-band account-passport-band"');
    expect(component).toContain("<AccountPassport");
    expect(passport).toContain('useState<PassportState>("front")');
    expect(passport).toContain('type PassportState = "front" | "flipping" | "back" | "returning"');
    expect(passport).toContain('className="passport-card account-passport-stage"');
    expect(passport).toContain('className="passport-card-inner account-passport account-passport-sheet"');
    expect(passport).toContain('className="passport-front account-passport-page account-passport-face account-passport-cover"');
    expect(passport).toContain('className="passport-back account-passport-page account-passport-face account-passport-details"');
    expect(passport).toContain('"查看我的三千牛棚通行证详情"');
    expect(passport).toContain('"返回三千牛棚通行证封面"');
    expect(passport).toContain('aria-label="通行证背面内容页"');
    expect(passport).toContain('/images/account/passport-cover-4-web-v1.webp');
    expect(passport).toContain('className="account-passport-cover-avatar"');
    expect(passport).toContain('aria-label="用户头像占位"');
    expect(passport).toContain('avatarUrl?: string');
    expect(css).toMatch(/\.account-passport-cover-avatar\s*\{[^}]*width:\s*47\.06%[^}]*aspect-ratio:\s*1\s*\/\s*1/);
    expect(css).toMatch(/\.account-passport-cover-avatar img, \.account-passport-avatar img\s*\{[^}]*object-fit:\s*cover[^}]*object-position:\s*center/);
    expect(css).toContain(".account-passport");
    expect(css).toMatch(/\.account-passport\s*\{[^}]*aspect-ratio:\s*90\s*\/\s*127/);
    expect(css).toMatch(/\.account-passport-page\s*\{[^}]*aspect-ratio:\s*90\s*\/\s*127/);
    expect(css).toMatch(/\.account-passport-stage\s*\{[^}]*perspective:\s*1600px/);
    expect(css).toMatch(/\.account-passport\s*\{[^}]*transform-style:\s*preserve-3d/);
    expect(css).toMatch(/\.account-passport-face\s*\{[^}]*backface-visibility:\s*hidden/);
    expect(css.match(/transform 680ms cubic-bezier\(\.22,\.61,\.36,1\)/g)).toHaveLength(2);
    expect(css).toMatch(/\.account-passport-stage:hover\s*\{[^}]*translateY\(-3px\) scale\(1\.01\)/);
    expect(css).toContain("rotateY(180deg)");
    expect(css).toMatch(/\.account-passport-face\s*\{[^}]*opacity:\s*1[^}]*backface-visibility:\s*hidden/);
    expect(css).not.toContain("account-passport-back-reveal");
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[^]*\.account-passport\s*\{[^}]*animation:\s*none\s*!important[^}]*transform:\s*none\s*!important/);
    expect(css).toMatch(/@media\s*\(max-width:\s*760px\)[^]*\.account-passport-stage\s*\{[^}]*width:\s*min\(calc\(100vw\s*-\s*32px\),\s*420px\)/);
  });

  it("edits the persisted account name with a local live preview and fallback", () => {
    expect(component).toContain("name: string");
    expect(accountDisplayName("  ", 123456)).toBe("小牛崽456");
    expect(accountDisplayName("  牛崽昵称  ", 123456)).toBe("牛崽昵称");
    expect(component).toContain('action: "update-name"');
    expect(component).toContain('value={permitName.draftName}');
    expect(component).toContain('memberName={permitName.draftName}');
    expect(component).toContain('savedName, draftName: savedName');
    expect(component).toContain('draftName: permitName.savedName');
    expect(passport).toContain("memberName: string");
    expect(passport).toContain('value: memberName');
    expect(passport).not.toContain("String(publicNumber).slice(-3)");
  });

  it("previews the selected resident identity without changing nickname or stay duration", () => {
    expect(component).toContain("savedResidentStatusId");
    expect(component).toContain("draftResidentStatusId");
    expect(component).toContain('action: "update-resident-status"');
    expect(component).toContain("draftResidentStatusId: permitName.savedResidentStatusId");
    expect(component).toContain("residentStatusLabel={draftResidentStatusLabel");
    expect(passport).toContain('value: residentStatusLabel');
    expect(passport).not.toContain("<dd>小牛崽</dd>");
    expect(passport).toContain("const daysInNiu123 = daysSinceJoining(joinedAt)");
    expect(accountDisplayName(null, 100027)).toBe("小牛崽027");
  });

  it("keeps honor-library edits isolated until apply and previews ordered slots", () => {
    expect(component).toContain("<AccountHonorLibraryDialog");
    expect(component).toContain("selectedHonors={permitName.draftHonors}");
    expect(component).toContain("draftHonors: honors");
    expect(component).toContain("draftHonors: [...permitName.savedHonors]");
    expect(component).toContain("管理荣誉展示");
    expect(passport).toContain("honors: Honor[]");
    expect(passport).toContain("honors[index] ?? null");
    expect(honorDialog).toContain("workingSelection");
    expect(honorDialog).toContain("最多展示 ${maxSelections} 个牛棚荣誉");
    expect(honorDialog).toContain("moveHonor(index, -1)");
    expect(honorDialog).toContain("moveHonor(index, 1)");
    expect(honorDialog).toContain("<dialog");
    expect(honorDialog).toContain("account-honor-requirements");
    expect(honorDialog).toContain('onCancel={(event) =>');
    expect(honorData.match(/type: "medal"/g)).toHaveLength(10);
    expect(honorData.match(/type: "sticker"/g)).toHaveLength(36);
    expect(honorData).toContain("Honor IDs are persistent database identifiers");
    expect(honorData).not.toContain("lucide-react");
    expect(honorArt).toContain("lucide-react");
    expect(component).toContain("availableHonors={availableHonors}");
    expect(component).not.toContain("defaultAccountHonors");
    expect(component).toContain('action: "update-honor-display"');
    expect(accountRoute).toContain("getUserHonors(session.user.id)");
    expect(accountRoute).toContain("getUserHonorDisplay(session.user.id)");
    expect(honorServer).toContain("DELETE FROM user_honor_display WHERE user_id=$1");
    expect(honorServer).toContain("WITH ORDINALITY");
    expect(honorServer).toContain("eventProgress");
    expect(honorMigration).toContain("FOREIGN KEY (user_id, honor_id)");
    expect(honorMigration).toContain("REFERENCES user_honors(user_id, honor_id)");
    expect(css).toContain(".account-honor-requirements");
    expect(css).toMatch(/@media\s*\(max-width:\s*640px\)[^]*\.account-honor-library-grid\s*\{[^}]*repeat\(2/);
  });

  it("top-aligns the permit editor and preview while preserving the unified save action", () => {
    expect(component).toContain("保存所有信息");
    expect(component).not.toContain("保存居住许可");
    expect(css).toMatch(/\.account-passport-band\s*\{[^}]*align-items:\s*start/);
    expect(css).toMatch(/\.account-permit-editor\s*\{[^}]*align-self:\s*start[^}]*margin:\s*0/);
    expect(css).toMatch(/\.account-passport-experience\s*\{[^}]*align-self:\s*start/);
  });

  it("keeps the NIU address in the permit draft and saves it with the account", () => {
    for (const residence of ["海洋公园", "三哥田螺", "杭州出租屋", "海底捞", "芜湖团播基地", "丫海悬城", "童话小镇"]) expect(residenceData).toContain(`"${residence}"`);
    expect(residenceData).toContain("residence !== current");
    expect(residenceData).toContain("mapResidenceAddress");
    expect(residenceData).toContain("isValidNiuAddress");
    expect(component).toContain("savedNiuAddress");
    expect(component).toContain("draftNiuAddress");
    expect(component).toContain("randomNiuResidence(permitName.draftNiuAddress)");
    expect(component).toContain("mapResidenceAddress(state?.user?.locationProvince, state?.user?.locationCity)");
    expect(component).toContain("可使用地图页填写的地址");
    expect(component).not.toContain("使用地图地址 ·");
    expect(component).toContain("选择牛棚住址");
    expect(component).toContain("draftNiuAddress: permitName.savedNiuAddress");
    expect(component).toContain('action: "update-niu-address"');
    expect(accountRoute).toContain("niuAddress: z.string().trim()");
    expect(accountRoute).not.toContain("z.enum(NIU_RESIDENCES)");
    expect(passport).toContain("niuAddress: string");
    expect(passport).toContain('{ label: "牛棚住址", labelEn: "NIU ADDRESS", icon: House');
    expect(passport).toContain('{ label: "居民昵称", labelEn: "NICKNAME", icon: UserRound');
    expect(passport).toContain('{ label: "居民身份", labelEn: "RESIDENT STATUS", icon: Badge');
    expect(passport).toContain('value: niuAddress');
  });

  it("shares the current permit draft through the existing passport renderer", () => {
    const shareDialog = readFileSync("components/account-share-dialog.tsx", "utf8");
    expect(component).toContain('className="account-permit-share account-secondary"');
    expect(component).toContain("setShareDialogOpen(true)");
    expect(component).toContain("memberName={permitName.draftName}");
    expect(component).toContain("niuAddress={permitName.draftNiuAddress}");
    expect(component).toContain("honors={permitName.draftHonors}");
    expect(component).toContain("residentStatusLabel={draftResidentStatusLabel");
    expect(shareDialog).toContain("<dialog");
    expect(shareDialog).toContain("staticPages");
    expect(shareDialog).toContain('exportImage("double")');
    expect(shareDialog).toContain('exportImage("front")');
    expect(shareDialog).toContain('exportImage("back")');
    expect(shareDialog).toContain("toPng(target");
    expect(shareDialog).toContain('pixelRatio: kind === "double" ? 2 : 3');
    expect(shareDialog).toContain("sharePreviewRef");
    expect(shareDialog).toContain("permitPageRef");
    expect(shareDialog).toContain("coverPageRef");
    expect(shareDialog).toContain("includeQueryParams: true");
    expect(shareDialog).not.toContain("width:");
    expect(shareDialog).not.toContain("height:");
    expect(css).toContain(".account-share-preview-canvas");
    expect(css).not.toContain("account-share-export");
    expect(css).not.toMatch(/\.account-passport-experience\.is-static-page(?:[ .{])/);
    expect(css).toContain("grid-template-columns: repeat(2, 380px)");
  });

  it("connects every account avatar to the persistent crop-and-upload flow", () => {
    expect(component).toContain("<AccountAvatarEditor");
    expect(component).toContain("niuren:account-avatar-changed");
    expect(component).toContain('aria-label="更换头像"');
    expect(passport.match(/aria-label="更换头像"/g)).toHaveLength(1);
    expect(avatarEditor).toContain('fetch("/api/account/avatar"');
    expect(avatarEditor).toContain('type="range"');
    expect(avatarEditor).toContain("canvas.toBlob");
    expect(css).toContain(".account-avatar-edit-hint");
  });

  it("keeps skipped imports available from the activity view", () => {
    expect(component).toContain("待保存的游客记录");
    expect(component).toContain("稍后处理");
    expect(component).not.toContain('{ action: "dismiss-imports" }');
  });

  it("reveals and permanently displays the account public number", () => {
    expect(component).toContain("欢迎加入牛棚");
    expect(component).toContain("收下通行证");
    expect(component).toContain("NIU ID");
    expect(component).toContain('{ action: "acknowledge-number" }');
    expect(component).toContain("account-number-inline");
    expect(css).toContain(".account-public-number");
    expect(css).toMatch(/\.account-public-number\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  });
});
