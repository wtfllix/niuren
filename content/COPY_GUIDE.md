# 站点文案修改说明

固定文案集中在 [`site-copy.json`](./site-copy.json)。保存后运行 `npm run dev` 即可查看变化。

## 修改规则

- 只修改冒号右侧双引号内的文字，不要删除字段名、逗号或括号。
- 文案内需要使用英文双引号时写成 `\"`，普通中文引号可以直接使用。
- `home.titleLine1`、`home.titleLine2Prefix`、`home.titleHighlight` 会拼成首页大标题，其中 `titleHighlight` 使用强调色。
- `site.logoSubtitle`、`home.eyebrow` 和 `home.description` 可以留空字符串 `""`，对应元素会完全隐藏且不保留空白。
- `resultSuffix`、`videoCountPrefix` 等字段会自动与数量拼接，不要把具体数字写进去。
- `person.eyebrowPrefix` 会自动拼接人物初见日期。
- `seo` 中的文字主要展示给搜索引擎和分享卡片，页面正文不会重复显示。

## 人物和视频内容

人物姓名、简介、标签、来源和节目文案仍在 [`people.json`](./people.json)。正式录入时同时替换 `public/images/people/` 下的演示图片。

## 直播间弹幕墙

弹幕单独保存在 [`danmaku.json`](./danmaku.json)。只需替换 `messages` 数组里的字符串，组件会自动分配轨道、速度和颜色。每条弹幕最多 80 个字符，最多保留 100 条。

## 音乐播放器

推荐打开 `http://localhost:3000/manage/music` 维护歌曲。后台会把上传的 MP3、M4A、OGG 或 WAV 自动转换为网页兼容的 MP3，并更新 [`music.json`](./music.json)。保存后需要刷新开发页面；正式网站需要重新构建和部署。

## 快速反馈格式

如果希望由开发者代改，可以一次发送字段路径：

```text
home.titleLine1 → 这些年，
home.titleHighlight → 牛人遇见的女孩
timeline.title → 按时间慢慢看
person.bilibiliButton → 去看看这个名场面
```
