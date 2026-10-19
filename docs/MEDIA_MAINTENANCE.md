# 音视频资源维护

`content/music.json` 和 `content/home-moments.json` 是资源引用清单；`public/audio/`、`public/videos/home/` 中的成品文件是上传源。OSS 和主站使用相同对象路径，内容必须一致。

## 日常操作

1. 在本地 `/manage/music` 或 `/manage/home` 上传、转码并保存内容。首页视频统一使用 `data/media-storage.json` 中的 960px 宽、30fps、H.264 CRF 26 配置，成品不超过 3 MiB；长片段应先裁短。音频保持 MP3 VBR q2，单文件不超过 20 MiB。
2. 新内容使用新文件名。修改已有音视频时也使用新文件名，再更新 JSON 引用；不要覆盖一个已公开且被缓存的路径。上传接口会自动生成带时间标记的新名字。
3. 运行 `npm run media:inventory`，检查本地文件并生成 `.local/media/manifest.json`。清单包含对象路径、体积、SHA-256 和 MD5；缺文件、空文件、越界路径和超限文件会失败。
4. 检查、提交需要发布的代码、JSON、视频和首帧，然后运行 `./scripts/deploy-remote.sh`。音频保持 Git / Docker 忽略，由发布脚本增量同步到 VPS。

标准发布会在推送 main、切换线上版本前运行 `npm run media:release`：

- 根据 JSON 清单检查 OSS；已存在且内容一致的文件直接跳过，只上传缺少的对象。
- 如果同名对象内容不同则终止，不自动覆盖。旧对象不会删除，供已打开的页面和回滚版本继续使用。
- 上传指定 `Content-Type`、一年 immutable 缓存、MD5 和 SHA-256 元数据，上传后再次检查 OSS。
- 对 B / C 两条加速线路逐项核对 HTTP 200、文件大小、SHA-256 / MD5、媒体类型及 HTTP 206 的字节范围。任何一项失败都会阻止发布。
- 继续原有的精确 SHA 镜像发布、VPS 音频增量同步及健康检查。VPS 不需要 OSS 密钥或上传工具。

首次录入 OSS 配置、元数据更改或内容冲突需要人工处理；不要通过删除旧对象或跳过检查解决。

## 一次性配置上传权限

发布电脑安装 Node.js 24、curl，并执行 `npm ci`。OSS SDK 是开发依赖，只由发布电脑使用。

复制 `.env.media.example` 为 `.env.media.local`，在本机填写以下变量，文件权限设为 `600`：

```dotenv
OSS_ACCESS_KEY_ID=
OSS_ACCESS_KEY_SECRET=
# 使用临时凭据时再填写：
OSS_STS_TOKEN=
```

不要把真实密钥写入 JSON、Git、前端变量、聊天消息或 VPS 的网站环境变量。脚本只读取专用 `.env.media.local`，该文件被 Git 和 Docker 忽略。也可以由本机环境变量提供凭据，环境变量优先于文件。

Bucket / region 与两条域名统一维护在 `data/media-storage.json`。前端线路和发布脚本共用此文件，不需要各改一份。

使用专用 RAM 身份，只授予目标 Bucket 中 `audio/*` 和 `videos/home/*` 的 `oss:GetObject`、`oss:PutObject` 权限即可；不需要删除权限。以下为此项目配置示例，Bucket 改名时同步更新：

```json
{
  "Version": "1",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["oss:GetObject", "oss:PutObject"],
    "Resource": [
      "acs:oss:*:*:niuren-audio-prod/audio/*",
      "acs:oss:*:*:niuren-audio-prod/videos/home/*"
    ]
  }]
}
```

SDK 使用 V4 签名。元数据与上传接口以[阿里云 OSS 官方文档](https://www.alibabacloud.com/help/en/oss/developer-reference/manage-object-metadata-4)为准。

## 单独检查或同步

| 命令 | 行为 | 需要上传凭据 |
| --- | --- | --- |
| `npm run media:inventory` | 检查本地源文件、生成清单 | 否 |
| `npm run media:verify` | 检查两条加速线路、生成报告 | 否 |
| `npm run media:sync` | OSS 增量上传，然后检查两条线路 | 是 |
| `npm run media:release` | 标准发布调用，与 sync 同样严格 | 是 |

两条加速域名共用一个 OSS Bucket，上传一次即可。脚本只处理 JSON 引用的音视频，不把整个 public 目录上传到 OSS。首帧、海报及公告图片有各自的存储入口，不受本流程影响。

`.local/media/delivery-report.json` 保存每条线路的检查结果。清单和报告是本地产物，不提交 Git。校验使用原始公开 URL，不通过添加随机查询参数绕过缓存；若 OSS 已正确而 CDN 仍有旧缓存，等待缓存更新或按原 URL 刷新 CDN，然后重新检查。

## 常见失败

- **缺上传凭据**：在本机完成 `.env.media.local`；自动发布会停止。手动上传后可以单独运行 verify 排查，但标准发布仍要求上传权限，避免以后漏传。
- **HTTP 404**：根据清单中的对象路径上传，目录、大小写和文件名必须一致。
- **大小 / 校验值不一致**：本地与线上不是同一个文件。确认正式版本后使用新文件名，更新内容引用；不让同步脚本猜测或覆盖。
- **Content-Type 不正确**：修正对象元数据为清单中的类型，例如视频 `video/mp4`、MP3 `audio/mpeg`。
- **分段读取无效**：检查 CDN 回源 / 缓存是否保留 Range 与 Content-Range；不要只用普通 GET 200 判断视频可用。

2026-10-19 已将首页“苏弟跳鸵鸟舞”本地源文件统一为验证过的 2.23 MiB 压缩版，避免把 OSS 文件覆盖回原先 4.58 MiB 版本。此后替换资源应始终换新文件名。
