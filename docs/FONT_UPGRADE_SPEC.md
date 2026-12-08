# 三千牛棚全站字体规范与溯源（V1.1）

## 1. 上游来源与授权

| 派生字体家族 | 上游字体 | 固定版本 / Commit | 官方来源 | 校验值（SHA-256） | 许可协议 | 保留名称与合规处理 |
|---|---|---|---|---|---|---|
| `Niu Barn Display` | Smiley Sans（得意黑） | `v2.0.1`（2024-02-07） | [atelier-anchor/smiley-sans v2.0.1](https://github.com/atelier-anchor/smiley-sans/releases/tag/v2.0.1) | `299c0be6c960ae37361762eca76f7d0cd516615435bb96c0d4b98a1e70178a07` | SIL OFL 1.1（[LICENSE.txt](../public/fonts/niu-barn-display/LICENSE.txt)） | 保留名 `<Smiley>`、`<得意黑>`；内部 OpenType `name` 表已更名为 `Niu Barn Display` / `NiuBarnDisplay-Regular`，保留原始版权声明。 |
| `Niu Barn UI` | Noto Sans SC Variable Font | commit `a85815a42757630ce188fdad368c2dfc444d4773`（2026-03-25） | [google/fonts ofl/notosanssc](https://github.com/google/fonts/tree/a85815a42757630ce188fdad368c2dfc444d4773/ofl/notosanssc) | `a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da` | SIL OFL 1.1（[LICENSE.txt](../public/fonts/niu-barn-ui/LICENSE.txt)） | 保留名 `Source`；内部 OpenType `name` 表已更名为 `Niu Barn UI` / `NiuBarnUI-Regular`，`wght` 轴收敛至 `400..700`，保留 Adobe 原始版权声明。 |

## 2. 构建与分片策略

由 [scripts/build-site-fonts.py](../scripts/build-site-fonts.py) 可复现生成：

- **`Niu Barn Display`**（`public/fonts/niu-barn-display/`）：单字重 `400`（`font-style: normal`），完整覆盖上游全部 `9,440` 个码点（28 个按 `unicode-range` 分片的 WOFF2）；使用时必须声明 `font-weight: 400; font-synthesis: none;`。
- **`Niu Barn UI`**（`public/fonts/niu-barn-ui/`）：单套可变字重 `400..700`（真实支持 `400/500/600/700` 且 `0-9` 数字原生等宽 `555` units），完整覆盖上游全部 `30,890` 个码点（76 个按 `unicode-range` 分片的 WOFF2）。
- 根布局 `app/layout.tsx` 引入 `app/site-fonts.css`，不再全局加载旧残缺子集 `app/home-brand-fonts.css`（`Niu Island Noto` / `Niu Island Nunito`）。设计实验室原资源 `public/design-lab/fonts/island-v1/` 保持不变。

## 3. 全局 CSS 变量（定义于 `app/globals.css` `:root`）

- `--font-sans`: `"Niu Barn UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif`
- `--font-display`: `"Niu Barn Display", var(--font-sans)`
- `--font-mono`: `ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`
- `--font-sans-cn`: `var(--font-sans)`（兼容别名）
- `--home-font-ui`: `var(--font-sans)`（定义于 `app/brand-v1.css` `[data-niu-brand]`）
- 字重变量：`--fw-regular: 400`、`--fw-medium: 500`、`--fw-semibold: 600`、`--fw-bold: 700`
- 行高变量：`--lh-display: 1.18`、`--lh-heading: 1.3`、`--lh-body: 1.55`、`--lh-compact: 1.38`

## 4. 特殊场景保留例外

- `/map`：`Niuzai Brush`（马善政毛笔手写体）
- `/account` 个人通行证：`Inter`、`Noto Sans SC`、`Noto Serif SC`
- `/journey` 拍立得标题：楷体手写风格（`KaiTi` / `STKaiti`）
- `/companion`、`/games/merge-calf`、`/danmu/studio/demo`、`/design-lab`、`/manage/*`：各自专属主题字体不变
