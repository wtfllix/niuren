# 牛棚文明须知

文明须知以“欢迎文明友好发言、记录美好观看记忆”为主旨，明确不欢迎人身攻击、带节奏、网络暴力，并提醒用户提防网络诈骗。正文由 `deploy/community/civility-content.js` 统一维护，首次确认弹窗和完整页面共用同一份摘要与分节内容。

## 用户触点

- 首次进入：完成社区资料设置后显示文明须知确认弹窗。用户必须勾选“我已阅读并愿意遵守”后才能确认；弹窗不会在资料设置完成前抢占焦点。
- 独立页面：`/civility` 展示完整正文、版本日期和按账号保存的确认状态。页面不依赖登录即可阅读，登录用户可在页面内完成确认。
- 发布提醒：发布笔记表单底部显示简短提醒，并链接到完整文明须知。
- 永久入口：顶部“更多”菜单和关于页提供入口，不使用悬浮按钮。

## 版本与存储

`bridge.cjs` 的当前须知版本为 `1`，`bridge.sql` 创建 `niuren_civility_ack`。确认状态按社区账号保存，不写主站资料，也不使用浏览器本地状态替代服务端记录。更新须知版本时递增 `currentCivilityVersion`，所有账号会在下一次进入时重新看到确认弹窗；客户端提交的版本号不会被采用。

读取或确认接口不可用时不会阻断公开浏览；发布提醒和独立页面仍可访问。已确认用户可在跨设备、重新登录后保持当前版本的已读状态。

## 接口

- `GET /api/niuren/civility`：返回当前版本、账号已确认版本、确认时间和是否仍需确认。
- `POST /api/niuren/civility`：按服务端当前版本幂等写入确认状态，忽略客户端提供的版本。
- 两个接口均要求当前社区会话有效，并验证账号仍存在主站映射。

## 维护与验证

维护入口：`deploy/community/civility-content.js`、`CivilityNotice.vue`、`CivilitySetup.vue`、`apply-civility.mjs`。`scripts/prepare-community.mjs` 会把它们注入固定上游源码；不要只改 `.local/community/source/`。

回归：`npm test -- tests/community-bridge.test.mjs`，以及安装社区前端依赖后执行 `node scripts/check-community-civility-ui.mjs`。线上 `smoke.py` 同时检查确认前状态、确认写入和另一社区会话读取一致。
