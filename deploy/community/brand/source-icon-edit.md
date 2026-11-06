# 皇冠奶牛桌面图标背景修补

- 输入：`source-icon.png`（保留用户原图）。
- 输出：`source-icon-square.png`（1254×1254、不透明 PNG）。
- 工具：内置 `image_gen`，`transparent_background: false`。
- 用途：绿色背景铺满正方形，消除原图自带的黑色四角与圆角边界，供社区图标尺寸转换使用。

使用的完整提示词：

```text
Use case: precise-object-edit. Edit target: the provided crowned baby cow app icon. Change ONLY the black exterior corners and the rounded-rectangle background boundary: extend the existing soft green background seamlessly to fill the ENTIRE square canvas edge to edge. Remove the rounded border/highlight at the former background boundary so no rounded rectangle outline remains. Output a full opaque square image with green corners, no black corners, no transparency, no border, no pre-rounded corners. Preserve the cow, face, eyes, ears, crown, scarf, hooves, yellow marks, lighting, colors, illustration style, position, scale and composition exactly as provided. Do not crop or zoom, do not add anything. This is a minimal background repair for an iOS home screen icon.
```
