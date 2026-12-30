#!/usr/bin/env python3
"""Show how much Codex usage is left, from the logs Codex keeps on this PC. Uses no usage itself.

    .team/run.cmd usage.py

It reads only the limit numbers, never sign-in files. Claude doesn't write its limits to a log,
so type /usage-limits in a Claude thread in T3 Code for those.
"""
import json
import os
import sys
import time
from datetime import datetime
from pathlib import Path

WEEK = 7 * 24 * 60


def sessions(home):
    files = [p for p in (home / "sessions").rglob("*.jsonl")] if (home / "sessions").is_dir() else []
    return sorted(files, key=lambda p: p.stat().st_mtime, reverse=True)[:15]


def latest(home):
    """Newest limits Codex wrote down: (when, {window minutes: (percent used, reset time)})."""
    best = (None, {})
    for path in sessions(home):
        modified = path.stat().st_mtime
        if best[0] and modified < best[0]:
            break
        with path.open(encoding="utf-8", errors="ignore") as stream:
            best = read_limits(stream, modified, best)
    return best


def read_limits(stream, modified, best):
    for line in stream:
        if '"rate_limits"' not in line:
            continue
        try:
            event = json.loads(line)
            limits = (event.get("payload") or {}).get("rate_limits") or {}
            stamp = event.get("timestamp")
            when = datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp() if stamp else modified
        except (ValueError, AttributeError, TypeError, OverflowError, OSError):
            continue
        if not isinstance(limits, dict) or (best[0] and when < best[0]):
            continue
        windows = {}
        for key in ("primary", "secondary"):
            part = limits.get(key) or {}
            if not isinstance(part, dict) or part.get("used_percent") is None or not part.get("window_minutes"):
                continue
            try:
                reset = part.get("resets_at")
                if reset is None and part.get("resets_in_seconds") is not None:
                    reset = when + float(part["resets_in_seconds"])
                windows[int(part["window_minutes"])] = (float(part["used_percent"]), float(reset) if reset else None)
            except (TypeError, ValueError, OverflowError):
                continue
        if windows:
            best = when, windows
    return best


def describe(windows, now):
    for minutes, (used, reset) in sorted(windows.items()):
        name = "This week" if minutes >= WEEK else f"{minutes // 60}-hour window"
        if reset and reset <= now:
            yield f"  {name}: has reset since this reading. Current amount unknown"
            continue
        left = max(0.0, 100 - used)
        text = f"  {name}: {left:.0f}% left"
        if reset:
            text += f", resets {time.strftime('%a %b %d %H:%M', time.localtime(reset))}"
        if left <= 10:
            text += ". Reserve low. Check capacity before starting more work"
        yield text


def main():
    home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    when, windows = latest(home)
    print("Codex")
    if not windows:
        print("  No limit numbers found on this PC. Type /usage-limits in a Codex thread.")
    else:
        for line in describe(windows, time.time()):
            print(line)
        print(f"  (local reading, {(time.time() - when) / 3600:.1f} hours ago)")
    print("Claude\n  Type /usage-limits in a Claude thread.")


if __name__ == "__main__":
    sys.exit(main())
