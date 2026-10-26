# 合成大牛崽音效来源

来源：https://github.com/tangxiangmin/cocos-big-watermelon

固定版本：`842a85f83d64c857f93e23af4f5203e920d3d01b`，路径 `assets/audio/`，文件保持原始字节，不改写历史素材。

| 文件 | 字节数 | 游戏用途 | SHA-256 |
| --- | ---: | --- | --- |
| knock.mp3 | 11002 | 足够强的球体/地面/墙壁碰撞 | 620a4dd8b2505893301ad5dae4f794e3c0d416495b72f2795a5266364c6115eb |
| boom.mp3 | 15196 | 合成、炸弹引爆 | 64da5ad51bc2dc27651061cc519fd4ec7a0b59281c1916bfbd29a425ec19b0c1 |
| water.mp3 | 38587 | 与boom叠加表现合成 | 330120b8ac4616439e1c0f6192db70460b0c2edc1f80e297653b160f8e42cfc8 |

原项目 `assets/scripts/Game.js` 的 `createFruitJuice` 同时播放boom和water，本项目沿用这一搭配。

上游README说明美术和音频来自 http://www.wesane.com/game/654/ ，感谢原作者。该固定版本没有独立LICENSE文件；本记录仅提供来源追溯，不代表额外许可声明。

这三段游戏短音效位于 `public/games/`，随Web镜像交付，不属于首页音乐或首页视频清单。后续发布仍走项目标准发布流程。
