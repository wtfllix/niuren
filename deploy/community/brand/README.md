# 小牛书 · 三千牛棚社区

分享生活日常、赛事讨论、直播趣事与每一份牛棚回忆。

本社区基于 [XiaoShiLiu](https://github.com/ZTMYO/XiaoShiLiu) 二次开发，原作者 **@ZTMYO**。完整原始说明见 UPSTREAM_README.md，修改和版权说明见 NOTICE.md，许可证见 LICENSE（AGPL-3.0）。

## 结构与构建

- vue3-project：Vue3 + Vite + Pinia 前端；`npm ci && npm run build`。
- express-project：Express + MySQL 后端；`npm ci && node --check app.js`；使用 `npm start` 启动，无单独编译步骤。
- doc：与本版本一致的中文文档；upstream-doc 保留原始文档，仅供来源参考。
- niuren-integration：主站登录桥接、独立本地媒体、首次资料设置、品牌适配和构建配置。

归档根目录可执行 `docker build -f backend.Dockerfile -t community-backend .` 和 `docker build -f frontend.Dockerfile -t community-frontend .`。生产配置说明见 NIUREN-INTEGRATION.md，不要运行原项目的演示灌装或默认管理员脚本。

默认图片落本地；IP 属地查询不自动开启；保留敏感词检测、举报和发帖审核。独立注册由现有主站身份认证替代，不复制主站密码，不共享主站数据库表。视频开关仍由现有 COMMUNITY_VIDEO_ENABLED 控制，不因品牌适配开启。

网页入口为 xns.niu123.net，主站 niu123.net。当前没有独立客户端安装包。关于页提供当前版本源码下载；运行者须确保下载归档与实际运行代码一致，并保留原版权、许可和无担保声明。
