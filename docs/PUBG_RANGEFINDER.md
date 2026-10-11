# PUBG 迫击炮测距托管

PUBG 页侧栏的“迫击炮测距”打开本站 `/pubg/rangefinder`，由 `next.config.ts` 跳转到 `/pubg/rangefinder/index.html`。这是独立的 Vue 静态工具，不与牛棚的 React 运行时混用；无需新增容器、端口、数据库或服务器进程。

## 来源与本地适配

- 原项目：<https://github.com/m208/rangefinder>
- 固定版本：`4fe24cedef4ce64e5d9e5a161c90db04a3ac1dc0`（`vue-dev`）。
- 原始归档 SHA-256：`569944e989550cdb7264407f95df8b87b2bfed8a50e110341c73fe518f76adc7`。
- 保留原作者 `m208` 的页面署名；此版本的仓库未附许可证文件，不把它标记为 MIT 等许可。
- 静态产物：`public/pubg/rangefinder/`；`upstream.json` 记录固定来源、图像尺寸和本地下改动清单。
- JPG 转为 WebP，保持原始像素尺寸。测距使用原项目的 `1000 / 1024` 米/像素换算与网格，不能直接缩小地图分辨率。

脚本、样式、七张地图、缩略图、背景和图标均由本站提供；使用工具不请求原作者的 `pages.dev` 或第三方地图服务。作者署名链接仅在用户点击时访问 GitHub。

### 本地汉化层

上游源码不进入仓库。构建时把 `scripts/pubg-rangefinder/src/` 整目录覆盖到解压后的上游 `src/` 上，覆盖的都是整个文件：

| 覆盖文件 | 作用 |
| --- | --- |
| `libs/mapsParams.ts` | 中文显示名、英文路由 key、菜单与缩略图数据 |
| `components/AppHeader.vue` | 顶部导航：品牌、七张地图、返回地图工具、署名 |
| `pages/MainPage.vue` | 首页：PUBG 主视觉 + 首屏七卡片栅格 |
| `components/MapCard.vue` | 响应式地图卡片与 hover |
| `pages/MapPage.vue` | 地图页外壳高度 |
| `components/MapCanvas.vue` | 使用帮助、缩放工具组、首次提示、画布尺寸同步与资源就绪保护（测距公式沿用上游） |
| `assets/layout.css` | 应用外壳栅格、全局字体、悬浮工具配色变量 |

未覆盖的文件保持上游原样，其中 `libs/distance.ts`、`libs/utils.ts`、`libs/mapGrids.ts`、`components/router/router.ts`、地图图片和网格都是上游实现。

### 中文名与英文 key 的分离

内部 key 与 URL 永远是英文：`erangel`…`rondo`、`/erangel`…`/rondo`。中文只在展示层出现：

- `mapDisplayNames` 提供 `erangel → 艾伦格` 等显示名，`mapsParams` 内的 `displayName` 复用它。
- 导航高亮、路由跳转、`changeCurrentMap` 全部比较英文 key；首页卡片用 `map.key` 跳转，不用显示名。
- 替换 `mapDisplayNames` 的值即可改中文，不会影响任何 URL 或查找逻辑。

## 帮助与首次引导

- 首次进入地图页自动展开左上角“测距工具使用方法”，点“知道了”后收起。
- 收起后左上角永久保留“？ 使用帮助”按钮，随时可以重新展开。
- 首次进入还会在地图底部中央显示约 5 秒的“右键地图放置测距点”胶囊提示；提示消失前右键会立即隐藏它。
- 已读状态记在 `localStorage` 的 `rangefinder-help-seen`，**整个工具共用一个标记**，不会按地图重复弹出。`localStorage` 被禁用时工具仍可正常使用，只是每次都当作首次进入。
- 帮助面板与缩放按钮都是覆盖在地图上的绝对定位元素，不参与文档流，不会改变 Canvas 尺寸或产生页面滚动。

## 重建与发布

在项目根目录安装现有依赖后运行：

```bash
node scripts/build-pubg-rangefinder.mjs
```

构建脚本校验上游归档，临时安装其锁定依赖，执行上游类型检查和 Vite 构建，将产物复制到 `public/pubg/rangefinder/`，最后清理临时目录。可选参数：`--archive /path/to/upstream.tar.gz` 使用已下载归档，`--reuse-images` 复用 `upstream.json` 中已校验的同尺寸图片（只改 UI 时更快，且不产生图片二进制改动）。

产物随牛棚仓库提交，并由现有 Dockerfile 的 `public/` 复制步骤进入 Web 镜像。按 `DEPLOYMENT.md` 的“0. 日常快速发布”提交后运行 `./scripts/deploy-remote.sh`；无需修改 VPS Nginx。HTML 使用默认重新验证，带指纹的资源使用长期缓存；重建时保留旧指纹文件，支持已经打开的页面。

## 使用和验证

首页保持顶部导航 + PUBG 主视觉 + 底部七张地图卡片，`1920×1080`、`1680×1050`、`1440×900`、`1366×768` 都在首屏单排显示且没有滚动条；窄屏改为四列两排，手机改为两列并允许纵向滚动。

高度不足时首页卡片区域可纵向滚动，不裁切卡片。地图画布通过 `ResizeObserver` 随容器尺寸更新并重绘，窗口调整或手机横竖屏切换不需要刷新，已标记点和测距读数保持不变。地图、网格、背景和标记图片全部就绪后才开放缩放与标记操作；切换地图时会断开尺寸监听，忽略已经卸载页面的加载结果。

选择地图后，右键分别标记迫击炮和目标，连线数字为距离（米）；左键拖动地图或标记，滚轮与右上角 `+` / `-` 缩放。第三次右键会重新开始一组测量。原项目的标记操作依赖鼠标右键；手机浏览器可访问地图，但尚无触摸标记适配。

### 精度说明：只有水平距离

本工具输出的是地图上的**水平距离**，不含高度差（仰角）修正。目标高于你时，迫击炮实际所需刻度要比水平距离**大**，低于你时**小**；高度差越大，偏差越明显。因此打有高差的目标时，请以这里的读数为基础自行修正，不要直接照搬。

声明在界面上有两处：`使用帮助` 面板里的说明块，以及地图底部常驻的一行小字（点“知道了”后仍然保留，保证不是只看一次就消失）。

**为什么不做自动修正**：需要每个点位的高程，而公开数据无法满足。

- 官方 [pubg/api-assets](https://github.com/pubg/api-assets) 没有高程数据。
- 社区 [cgcostume/pubg-maps](https://github.com/cgcostume/pubg-maps) 有从游戏文件抽出的 16-bit 高程图，但它的抽取脚本 [pubg-tga-slice.py](https://github.com/cgcostume/pubg-maps/blob/master/pubg-tga-slice.py) 只做 `height = (R << 8) | G`，**没有乘任何 Z 比例** —— 数值换成米所需的 landscape Z scale 没有公开，猜错会让修正比不修正更糟。
- 覆盖面也不够：只有 Erangel、Miramar、Sanhok、Vikendi（仓库最后更新 2021-07），**缺 Taego、Deston、Rondo**；且 Vikendi 的高程图是 6144px（按 1024 px/km 即 6 km 的旧版），与当前 8 km 的 Vikendi 对不上。
- 另外参考实现 [MortarAid4PUBG](https://github.com/Iamnotphage/MortarAid4PUBG) 的仰角模型是物理推导，作者标注为“未精确测试”，尚未见公开的实机验证。

顺带一提，这些高程数据反过来印证了本工具的水平比例尺：Erangel 8192px/8km、Miramar 8192/8、Sanhok 4096/4、旧 Vikendi 6144/6 都是 **1024 px/km**，与地图图和 `grid-8x8.svg` 里 102.4px = 100m 一致，所以 `1000/1024 = 0.9766 m/px` 没有问题。

自动检查需要同时提供 React 的 `/pubg` 入口和静态产物，因此对着牛棚本身运行：

```bash
npm run dev -- -p 4186
PUBG_UI_URL=http://127.0.0.1:4186 npm run test:pubg-rangefinder-ui
```

检查会验证入口链接、首页七卡片单排无滚动、较矮屏幕的完整卡片可达、导航与卡片中文、首次引导与“知道了”、高度差声明常驻、切换地图不重复弹窗、七张地图的右键距离与缩放不改变距离、无需刷新即可调整画布且读数不变、加载中的操作保护、带 hash 刷新、运行资源同源、手机端无横向滚动，以及 CSP 下没有加载错误；检查同时收集 Vue 捕获后写入控制台的错误。截图写到 `/tmp/niuren-pubg-rangefinder-ui/`。
