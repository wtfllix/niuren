# 三千牛棚 · 直播伴侣：启动与使用

页面路径：`/companion`。推荐用 Chrome 应用窗口打开，放在虎牙直播旁边作为独立侧栏。

## Windows Chrome 应用窗口

按 **Win + R**，输入以下命令并回车。

本地预览（开发服务需已启动）：

```text
chrome.exe --app="http://127.0.0.1:4193/companion" --window-size=360,900
```

正式网站（完成部署后使用）：

```text
chrome.exe --app="https://niu123.net/companion" --window-size=360,900
```

`--app` 使用独立应用窗口，省去标签栏和地址栏，保留系统标题栏。`--window-size=360,900` 指定初始窗口宽高；实际尺寸受 Chrome、系统缩放及窗口最小尺寸影响，也可以手动调整。

## 保存为桌面快捷方式

桌面右键 → 新建 → 快捷方式，将 Chrome 可执行文件的完整路径和参数填入“对象的位置”。例如正式网站：

```text
"C:\Program Files\Google\Chrome\Application\chrome.exe" --app="https://niu123.net/companion" --window-size=360,900
```

Chrome 安装路径以本机实际位置为准。快捷方式可命名为“三千牛棚 · 直播伴侣”；本地预览时，将 URL 换成 `http://127.0.0.1:4193/companion`。

## 启动本地 Web 预览

在项目根目录运行，并保持终端开启：

```bash
npm run dev -- --hostname 127.0.0.1 --port 4193
```

然后运行上面的本地 Chrome 命令。普通浏览器也可直接访问 <http://127.0.0.1:4193/companion>。

本地登录和陪伴账务测试需要先准备本地数据库与鉴权环境配置。生产部署流程见 [DEPLOYMENT.md](../DEPLOYMENT.md)，后端契约和部署注意事项见 [COMPANION_BACKEND.md](COMPANION_BACKEND.md)。

## 登录与使用

- 仅登录用户可以使用直播伴侣。未登录时只显示登录入口，不展示或请求热门弹幕；登录成功后返回本页，才开启榜单和陪伴功能。登录失效时收起功能并停止刷新。
- 登录用户会自动建立陪伴 session；关闭并重开窗口会建立新 session，已有账号数据保留。
- 使用相同 Chrome 用户配置和站点地址时，登录 Cookie 可继续使用。当前账号登录有效期为 30 天，关闭了自动续期；到期、主动退出或清理 Cookie 后需要重新登录。本地与正式网站的登录分别保存。
- 热门榜直接显示接口已有的最多 10 条，在列表容器内滚动；底部牛崽区域保持可见。
