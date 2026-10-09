#!/usr/bin/env python3
"""Validate an opt-in restricted test release file without displaying secrets."""
import os
import re
import sys
from pathlib import Path

required = {"KOOK_BOT_TOKEN", "KOOK_GUILD_ID", "KOOK_VOICE_CATEGORY_ID", "KOOK_VOICE_DEFAULT_LIMIT",
            "KOOK_VOICE_MAX_ACTIVE_SESSIONS", "VOICE_UNUSED_TTL_MINUTES", "VOICE_EMPTY_TTL_MINUTES",
            "VOICE_ENABLED", "VOICE_TEST_MODE", "VOICE_TEST_ACCESS_CODE", "VOICE_INVITE_SMOKE_VERIFIED"}

def settings(path):
    result = {}
    for line in Path(path).read_text().splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        if not separator or key not in required or key in result or not value or not value.isprintable():
            raise ValueError("Invalid voice test release configuration")
        result[key] = value
    if set(result) != required:
        raise ValueError("Incomplete voice test release configuration")
    if result["VOICE_ENABLED"] != "true" or result["VOICE_TEST_MODE"] != "true" or result["VOICE_INVITE_SMOKE_VERIFIED"] != "false":
        raise ValueError("Only restricted testing is allowed by this release helper")
    if len(result["VOICE_TEST_ACCESS_CODE"]) < 32 or not re.fullmatch(r"[A-Za-z0-9_-]+", result["VOICE_TEST_ACCESS_CODE"]):
        raise ValueError("Invalid test access code")
    for key in ["KOOK_GUILD_ID", "KOOK_VOICE_CATEGORY_ID"]:
        if not re.fullmatch(r"[0-9]+", result[key]):
            raise ValueError("Invalid KOOK identifier")
    for key, maximum, minimum in [("KOOK_VOICE_DEFAULT_LIMIT", 99, 2), ("KOOK_VOICE_MAX_ACTIVE_SESSIONS", 900, 1),
                                  ("VOICE_UNUSED_TTL_MINUTES", 1440, 1), ("VOICE_EMPTY_TTL_MINUTES", 1440, 1)]:
        if not result[key].isdigit() or not minimum <= int(result[key]) <= maximum:
            raise ValueError("Invalid voice limit")
    return result

def main():
    values = settings(sys.argv[1])
    if len(sys.argv) == 2:
        return
    target = Path(sys.argv[2])
    lines = target.read_text().splitlines()
    old = dict(line.split("=", 1) for line in lines if "=" in line and not line.startswith("#"))
    if old.get("KOOK_GUILD_ID") and old["KOOK_GUILD_ID"] != values["KOOK_GUILD_ID"]:
        raise ValueError("Existing KOOK server differs; operator review required")
    kept = [line for line in lines if line.partition("=")[0] not in values]
    temporary = target.with_name(target.name + ".voice-next")
    temporary.write_text("\n".join(kept + [key + "=" + value for key, value in sorted(values.items())]) + "\n")
    os.chmod(temporary, 0o600)
    os.replace(temporary, target)

if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Voice test environment validation/update failed; no secret values displayed")
