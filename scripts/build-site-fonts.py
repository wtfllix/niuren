#!/usr/bin/env python3
"""
Reproducible site font builder for 三千牛棚 (Niu Barn Display + Niu Barn UI).

Upstream sources (SIL Open Font License 1.1):
1. Smiley Sans v2.0.1 (atelierAnchor)
   - URL: https://github.com/atelier-anchor/smiley-sans/releases/download/v2.0.1/smiley-sans-v2.0.1.zip
   - SHA-256: 299c0be6c960ae37361762eca76f7d0cd516615435bb96c0d4b98a1e70178a07
   - Reserved Font Names: <Smiley>, <得意黑> -> renamed internally to "Niu Barn Display"
2. Noto Sans SC Variable Font (google/fonts commit a85815a42757630ce188fdad368c2dfc444d4773)
   - URL: https://raw.githubusercontent.com/google/fonts/a85815a42757630ce188fdad368c2dfc444d4773/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf
   - SHA-256: a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da
   - Reserved Font Name: 'Source' -> renamed internally to "Niu Barn UI", wght axis clamped to 400..700

Outputs:
- public/fonts/niu-barn-display/{slices,LICENSE.txt}
- public/fonts/niu-barn-ui/{slices,LICENSE.txt}
- app/site-fonts.css
"""

import hashlib
import json
import os
import re
import shutil
import zipfile
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
BUILD_DIR = Path(os.environ.get("FONT_BUILD_DIR", "/tmp/font-build"))
OUT_DISPLAY = ROOT / "public/fonts/niu-barn-display"
OUT_UI = ROOT / "public/fonts/niu-barn-ui"
OUT_CSS = ROOT / "app/site-fonts.css"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def strip_ts_comments(source: str) -> str:
    """Remove // and /* ... */ comments so developer comments do not bloat tier-1 homepage font slice."""
    no_block = re.sub(r"/\*[\s\S]*?\*/", "", source)
    return re.sub(r"(?m)//.*$", "", no_block)


def add_cjk_from_obj(value: object, target: set[int]) -> None:
    if isinstance(value, str):
        for ch in value:
            cp = ord(ch)
            if 0x4E00 <= cp <= 0x9FFF:
                target.add(cp)
    elif isinstance(value, list):
        for item in value:
            add_cjk_from_obj(item, target)
    elif isinstance(value, dict):
        for item in value.values():
            add_cjk_from_obj(item, target)


def collect_site_chars() -> tuple[set[int], set[int], set[int]]:
    """Collect tier-1a (homepage initial render) and tier-1b (secondary site/drawer) CJK characters."""
    home_chars: set[int] = set()
    site_chars: set[int] = set()
    display_chars: set[int] = set()

    # Only components actually rendered on initial homepage load (comments stripped)
    home_ui_sources = [
        "app/page.tsx",
        "components/site-header.tsx",
        "components/site-navigation.tsx",
        "components/visitor-banner.tsx",
        "components/home-checkin-pill.tsx",
        "components/moment-replay.tsx",
        "components/music-player.tsx",
        "components/home-cinema-strip.tsx",
        "components/home/home-welcome-card.tsx",
        "components/home/home-quick-links.tsx",
        "components/home/home-dynamics-card.tsx",
        "components/home/home-honors-card.tsx",
        "components/home/home-weekly-pick-card.tsx",
        "components/home/home-journey-entry.tsx",
    ]
    for rel in home_ui_sources:
        p = ROOT / rel
        if p.exists():
            cleaned = strip_ts_comments(p.read_text("utf-8", errors="ignore"))
            add_cjk_from_obj(cleaned, home_chars)

    # Drawer & time-machine modal copy go to tier-1b (lazy loaded when opened)
    for rel in ["components/site-drawer.tsx", "components/timeline-time-machine.tsx"]:
        p = ROOT / rel
        if p.exists():
            cleaned = strip_ts_comments(p.read_text("utf-8", errors="ignore"))
            add_cjk_from_obj(cleaned, site_chars)

    # site-copy.json: only homepage/header nav keys go to tier-1a; entire rest goes to tier-1b
    copy_path = ROOT / "content/site-copy.json"
    if copy_path.exists():
        try:
            copy_data = json.loads(copy_path.read_text("utf-8"))
            add_cjk_from_obj(copy_data.get("home"), home_chars)
            add_cjk_from_obj(copy_data.get("accessibility"), home_chars)
            nav_data = copy_data.get("navigation", {})
            for k in ["home", "community", "menu", "account", "login"]:
                if k in nav_data:
                    add_cjk_from_obj(nav_data[k], home_chars)
            add_cjk_from_obj(copy_data, site_chars)
        except Exception:
            pass

    # First 3 latest timeline events (shown in HomeDynamicsCard); full list goes to tier-1b
    te_path = ROOT / "content/timeline-events.json"
    if te_path.exists():
        try:
            events = json.loads(te_path.read_text("utf-8"))
            latest3 = sorted(list(reversed(events)), key=lambda e: e.get("date", ""), reverse=True)[:3]
            for ev in latest3:
                add_cjk_from_obj(ev.get("title", "") + ev.get("summary", "") + ev.get("location", ""), home_chars)
            for ev in events:
                add_cjk_from_obj(ev.get("title", "") + ev.get("summary", "") + ev.get("location", ""), site_chars)
        except Exception:
            pass

    # Homepage carousel: promotion + all enabled moment shortTitles in tier-1a; messages/extra in tier-1b
    hm_path = ROOT / "content/home-moments.json"
    if hm_path.exists():
        try:
            hm = json.loads(hm_path.read_text("utf-8"))
            promo = hm.get("promotion", {})
            promo_text = (
                promo.get("eyebrow", "")
                + promo.get("headline", "")
                + promo.get("shortTitle", "")
                + promo.get("description", "")
                + promo.get("actionLabel", "")
            )
            add_cjk_from_obj(promo_text, home_chars)
            add_cjk_from_obj(promo_text, display_chars)
            for m in hm.get("moments", []):
                if m.get("enabled"):
                    add_cjk_from_obj(m.get("shortTitle", ""), home_chars)
                    add_cjk_from_obj(m.get("messages", []), site_chars)
        except Exception:
            pass

    # Common homepage runtime strings (guest/logged-in honors, weekly pick, nav status)
    extra_home = (
        "正式入住常来坐坐百日相伴一年同行三千小牛测试牛人牛大了欢迎回牛棚"
        "牵手成功苏弟和猛虎王户外蛋神灯牌要求带头串飞了这是命令弹幕"
        "已有位小牛崽来过挤一挤累计天主页小牛书入口菜单随机听一首暂不可用"
        "常用站点一键直达预留位置可自定义最近行程点击直达路线图与通行证同步"
        "已获枚编辑专属勋章纪念贴纸荣誉示意登录后展示你的真实每周一全站换新"
        "去观看按游戏翻阅直播切片看看开启时光机跟着继续出发向下滚动户外回忆"
        "行程影像年月日观看原片播放片段暂停片段"
    )
    add_cjk_from_obj(extra_home, home_chars)

    for phrase in ["牛人牛大了！三千牛棚千牛集结一路同行跟着牛崽继续出发"]:
        add_cjk_from_obj(phrase, display_chars)

    site_chars -= home_chars
    return home_chars, site_chars, display_chars


def is_basic_ascii_and_punct(cp: int) -> bool:
    return (
        (0x0020 <= cp <= 0x007E)
        or cp in {0x00B7, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026, 0x2190, 0x2192, 0x2193, 0x2197}
        or (0x3001 <= cp <= 0x3002)
        or (0x300A <= cp <= 0x300F)
        or cp in {0xFF01, 0xFF08, 0xFF09, 0xFF0C, 0xFF1A, 0xFF1B, 0xFF1F, 0xFF5E}
    )


def format_unicode_range(codepoints: list[int]) -> str:
    cps = sorted(set(codepoints))
    parts: list[str] = []
    i = 0
    while i < len(cps):
        start = cps[i]
        end = start
        while i + 1 < len(cps) and cps[i + 1] == end + 1:
            end = cps[i + 1]
            i += 1
        if start == end:
            parts.append(f"U+{start:X}")
        else:
            parts.append(f"U+{start:X}-{end:X}")
        i += 1
    return ", ".join(parts)


def rename_font_internal(font: TTFont, family: str, ps_name: str, sub_family: str = "Regular") -> None:
    """Legally rename internal OpenType name table records so no Reserved Font Name remains."""
    name_table = font["name"]
    full_name = family if sub_family == "Regular" else f"{family} {sub_family}"
    replacements = {
        1: family,
        2: sub_family,
        3: f"{family};{sub_family}",
        4: full_name,
        6: ps_name,
        16: family,
        17: sub_family,
    }
    for rec in name_table.names:
        if rec.nameID in replacements:
            rec.string = replacements[rec.nameID]


def build_slices(
    src_font_path: Path,
    out_dir: Path,
    prefix: str,
    family_name: str,
    ps_name: str,
    weight_css: str,
    tier1_cjk: set[int],
    tier2_cjk: set[int],
    chunk_size: int,
    clamp_wght: tuple[int, int] | None = None,
) -> tuple[list[dict], dict]:
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    base_font = TTFont(str(src_font_path))
    if clamp_wght is not None:
        base_font = instantiateVariableFont(base_font, {"wght": clamp_wght})

    # Verify digits advance widths
    cmap = base_font.getBestCmap()
    hmtx = base_font["hmtx"].metrics
    digit_widths = {chr(cp): hmtx[cmap[cp]][0] for cp in range(ord("0"), ord("9") + 1) if cp in cmap}

    all_cps = sorted(cmap.keys())
    latin_cps = [cp for cp in all_cps if is_basic_ascii_and_punct(cp)]
    used: set[int] = set(latin_cps)

    t1_cps = sorted(cp for cp in tier1_cjk if cp in cmap and cp not in used)
    used.update(t1_cps)

    t2_cps = sorted(cp for cp in tier2_cjk if cp in cmap and cp not in used)
    used.update(t2_cps)

    remaining_cps = [cp for cp in all_cps if cp not in used]

    groups: list[tuple[str, list[int]]] = []
    if latin_cps:
        groups.append((f"{prefix}-000-latin.woff2", latin_cps))
    if t1_cps:
        groups.append((f"{prefix}-001-home.woff2", t1_cps))
    if t2_cps:
        groups.append((f"{prefix}-002-site.woff2", t2_cps))

    idx = len(groups)
    for offset in range(0, len(remaining_cps), chunk_size):
        chunk = remaining_cps[offset : offset + chunk_size]
        groups.append((f"{prefix}-{idx:03d}.woff2", chunk))
        idx += 1

    # Save clamped/prepared intermediate TTF to reload cleanly per slice
    prepared_path = BUILD_DIR / f"{prefix}-prepared.ttf"
    rename_font_internal(base_font, family_name, ps_name)
    base_font.save(str(prepared_path))
    base_font.close()

    entries = []
    total_bytes = 0
    for filename, cps in groups:
        f = TTFont(str(prepared_path))
        opts = Options()
        opts.flavor = "woff2"
        if "latin" in filename:
            opts.layout_features = ["kern", "liga", "tnum"]
        else:
            opts.layout_features = ["kern", "liga"]
        opts.name_IDs = ["*"]
        opts.name_legacy = True
        opts.drop_tables += ["DSIG", "vhea", "vmtx", "VORG"]
        subsetter = Subsetter(options=opts)
        subsetter.populate(unicodes=cps)
        subsetter.subset(f)
        out_path = out_dir / filename
        f.save(str(out_path))
        f.close()
        size = out_path.stat().st_size
        total_bytes += size
        entries.append(
            {
                "file": filename,
                "url": f"/fonts/{out_dir.name}/{filename}",
                "weight": weight_css,
                "family": family_name,
                "glyphs": len(cps),
                "bytes": size,
                "unicodeRange": format_unicode_range(cps),
            }
        )

    meta = {
        "family": family_name,
        "totalCodepoints": len(all_cps),
        "slices": len(entries),
        "totalBytes": total_bytes,
        "latinBytes": entries[0]["bytes"] if entries else 0,
        "coreBytes": entries[1]["bytes"] if len(entries) > 1 else 0,
        "digitWidths": digit_widths,
        "digitsTabularByDefault": len(set(digit_widths.values())) == 1,
    }
    return entries, meta


def main() -> None:
    smiley_zip = BUILD_DIR / "smiley-sans-v2.0.1.zip"
    noto_vf = BUILD_DIR / "NotoSansSC-VF.ttf"
    smiley_license = BUILD_DIR / "SmileySans-LICENSE.txt"
    noto_license = BUILD_DIR / "NotoSansSC-OFL.txt"

    smiley_ttf = BUILD_DIR / "SmileySans-Oblique.ttf"
    with zipfile.ZipFile(smiley_zip, "r") as zf:
        smiley_ttf.write_bytes(zf.read("SmileySans-Oblique.ttf"))

    home_core, site_core, display_core = collect_site_chars()
    print(f"Collected site priority CJK: Home={len(home_core)}, Site={len(site_core)}, Display={len(display_core)}")

    display_entries, display_meta = build_slices(
        src_font_path=smiley_ttf,
        out_dir=OUT_DISPLAY,
        prefix="display",
        family_name="Niu Barn Display",
        ps_name="NiuBarnDisplay-Regular",
        weight_css="400",
        tier1_cjk=display_core,
        tier2_cjk=set(),
        chunk_size=360,
        clamp_wght=None,
    )
    shutil.copy2(smiley_license, OUT_DISPLAY / "LICENSE.txt")

    ui_entries, ui_meta = build_slices(
        src_font_path=noto_vf,
        out_dir=OUT_UI,
        prefix="ui",
        family_name="Niu Barn UI",
        ps_name="NiuBarnUI-Regular",
        weight_css="400 700",
        tier1_cjk=home_core,
        tier2_cjk=site_core,
        chunk_size=180,
        clamp_wght=(400, 700),
    )
    shutil.copy2(noto_license, OUT_UI / "LICENSE.txt")

    css_lines = [
        "/* 由 scripts/build-site-fonts.py 自动生成，请勿手改。",
        " * Niu Barn Display（源自 Smiley Sans v2.0.1，SIL OFL 1.1，已依法更名并保留 LICENSE.txt）",
        " * Niu Barn UI（源自 Noto Sans SC 可变字体 400..700，SIL OFL 1.1，已依法更名并保留 LICENSE.txt）",
        " * 完整覆盖上游全部字符集，按 unicode-range 按需分片加载。",
        " */",
        "",
    ]

    for entry in display_entries + ui_entries:
        css_lines.extend(
            [
                "@font-face {",
                f'  font-family: "{entry["family"]}";',
                f'  src: url("{entry["url"]}") format("woff2");',
                f'  font-weight: {entry["weight"]};',
                "  font-style: normal;",
                "  font-display: swap;",
                f'  unicode-range: {entry["unicodeRange"]};',
                "}",
                "",
            ]
        )

    OUT_CSS.write_text("\n".join(css_lines), "utf-8")

    summary = {
        "sources": {
            "smileySansZipSha256": sha256_file(smiley_zip),
            "notoSansScVfSha256": sha256_file(noto_vf),
        },
        "display": display_meta,
        "ui": ui_meta,
    }
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
