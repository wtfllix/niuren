# 连击播报音效 v1

由用户提供：`good.mp3`、`amazing.wav`、`excellent.wav`、`unbelievable.wav`。原始文件保持不动，原始及导出 SHA-256、裁剪时间和体积记录在 `sources.json`。

| 连击门槛 | 音效 | 处理后时长 |
| --- | --- | --- |
| 2 | Good | 约 0.48 秒 |
| 4 | Amazing | 约 0.88 秒 |
| 6 | Excellent | 约 0.80 秒 |
| 8 | Unbelievable | 约 2.81 秒 |

处理：裁剪低于 −42 dB 的首尾空白（前留 15 ms、后留 25 ms），首尾 2/8 ms 淡入淡出，单声道 44.1 kHz，MP3 VBR q2。统一目标 −18 LUFS / −2 dBTP，保留原声速度、音高和完整语句；实际导出响度约 −18 LUFS，峰值均低于 −2 dBTP。

复现：`npm run export:merge-calf-combo-audio -- /tmp`。需要 ffmpeg/ffprobe；输入目录应包含以上四个原始文件。相同内容重复执行可跳过，任何已有文件内容变化都会拒绝覆盖，请导出新的 `combo-vN` 并更新引用。

这四段短音效位于 `public/games/`，随 Web 镜像交付，不加入首页音乐/视频库存，不上传或覆盖历史 OSS 对象。发布仍使用仓库标准发布流程。
