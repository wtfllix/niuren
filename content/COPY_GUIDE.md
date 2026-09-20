# 站点文案修改说明

固定文案集中在 [`site-copy.json`](./site-copy.json)。保存后运行 `npm run dev` 即可查看变化。

## 修改规则

- 只修改冒号右侧双引号内的文字，不要删除字段名、逗号或括号。
- 文案内需要使用英文双引号时写成 `\"`，普通中文引号可以直接使用。
- `home.title` 是首页引导区的大标题，`home.subtitle` 是它下方的英文副标题。
- `site.logoSubtitle`、`home.eyebrow` 和 `home.description` 可以留空字符串 `""`，对应元素会完全隐藏且不保留空白。
- `resultSuffix`、`videoCountPrefix` 等字段会自动与数量拼接，不要把具体数字写进去。
- `person.eyebrowPrefix` 会自动拼接人物初见日期。
- `seo` 中的文字主要展示给搜索引擎和分享卡片，页面正文不会重复显示。

## 人物和视频内容

人物姓名、简介、标签和来源保存在 [`people.json`](./people.json)。视频原始资料统一保存在 [`videos.json`](./videos.json)，人物只记录视频 ID 引用。

## 行程时间轴

首页事件节点保存在 [`timeline-events.json`](./timeline-events.json)。事件的参与者是自由文本，不要求绑定人物档案；相关视频通过永久视频 ID 可选关联。推荐打开 `http://localhost:3000/manage/events` 维护。嘉宾页和事件页都可以调用同一个 Bilibili 解析接口，新视频会进入全局资料库。

## 直播间弹幕墙

弹幕单独保存在 [`danmaku.json`](./danmaku.json)。只需替换 `messages` 数组里的字符串，组件会自动分配轨道、速度和颜色。每条弹幕最多 80 个字符，最多保留 100 条。

## 音乐播放器

推荐打开 `http://localhost:3000/manage/music` 维护歌曲。后台会把上传的 MP3、M4A、OGG 或 WAV 自动转换为网页兼容的 MP3，并更新 [`music.json`](./music.json)。也可以粘贴网易云音乐“生成外链播放器”得到的 HTTPS 地址，作为播放器内的备用来源。保存后需要刷新开发页面；正式网站需要重新构建和部署。

## 快速反馈格式

如果希望由开发者代改，可以一次发送字段路径：

```text
home.title → 牛人牛大了！
home.subtitle → Let's gooooo!
timeline.title → 按时间慢慢看
person.bilibiliButton → 去看看这个名场面
```
