"""Build the portable Windows shortcut using only Python's standard library."""

from pathlib import Path
import struct
import uuid
import zipfile


ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "public/companion/niu123-companion-windows.zip"
TARGET = r"%SystemRoot%\System32\cmd.exe"
# START resolves Chrome via Windows App Paths, including per-user installs.
# /d keeps cmd.exe from running any user-configured AutoRun commands.
ARGUMENTS = '/d /c start "" chrome.exe --app="https://niu123.net/companion" --window-size=360,900'
ICON = r"%SystemRoot%\System32\shell32.dll"


def unicode_string(value: str) -> bytes:
    encoded = value.encode("utf-16-le")
    return struct.pack("<H", len(encoded) // 2) + encoded


def shortcut() -> bytes:
    # [MS-SHLLINK]: HasName, HasArguments, HasIconLocation, IsUnicode,
    # HasExpString, PreferEnvironmentPath. No machine-specific LinkInfo/IDList.
    flags = 0x00000004 | 0x00000020 | 0x00000040 | 0x00000080 | 0x00000200 | 0x02000000
    header = struct.pack(
        "<I16sIIQQQIiIHHII",
        0x4C, uuid.UUID("00021401-0000-0000-c000-000000000046").bytes_le,
        flags, 0, 0, 0, 0, 0, 14, 7, 0, 0, 0, 0,
    )
    strings = b"".join(unicode_string(s) for s in ["牛棚直播伴侣", ARGUMENTS, ICON])
    environment = struct.pack("<II", 0x314, 0xA0000001)
    environment += (TARGET.encode("ascii") + b"\0").ljust(260, b"\0")
    environment += (TARGET.encode("utf-16-le") + b"\0\0").ljust(520, b"\0")
    return header + strings + environment + struct.pack("<I", 0)


README = """牛棚直播伴侣 · Windows 快捷方式

使用前请先安装 Google Chrome。

1. 右键下载的 ZIP，选择“全部解压缩”。
2. 把“直播伴侣”快捷方式放到桌面。
3. 双击快捷方式，使用独立小窗打开直播伴侣。

初始窗口大小为 360 × 900，可拖动边缘继续调整。
使用同一 Chrome 个人资料时，登录状态与浏览器共用。
快捷方式无需安装，也不会修改系统设置；删除文件即可移除。

快捷方式通过 Windows 自带的 start 命令查找 Chrome，并运行：
chrome.exe --app="https://niu123.net/companion" --window-size=360,900

如果 Windows 未能找到 Chrome，可按 Win + R，粘贴上面的命令后回车。
也可以打开 Chrome，在地址栏输入 chrome://version，查看“可执行文件路径”；
右键桌面 → 新建 → 快捷方式，目标填写：
"你的 Chrome 完整路径" --app="https://niu123.net/companion" --window-size=360,900

网站：https://niu123.net/companion
"""


def main() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUTPUT, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for name, data in [
            ("直播伴侣.lnk", shortcut()),
            ("使用说明.txt", b"\xef\xbb\xbf" + README.replace("\n", "\r\n").encode("utf-8")),
        ]:
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.create_system = 0  # Windows/DOS
            info.external_attr = 0x20  # FILE_ATTRIBUTE_ARCHIVE
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, data)
    print(f"Built {OUTPUT.relative_to(ROOT)} ({OUTPUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
