#!/usr/bin/env python3
"""The family look: is this app on the newest version, and does it write its own fonts, sizes or colors by hand?

    .team/run.cmd look.py                     check this branch
    .team/run.cmd look.py --all               count what's written by hand in the whole app
    .team/run.cmd look.py --update            copy the newest look into this app, from the app-team folder on this PC

The look has one home: the theme folder in the owner's app-team repo. An app holds an exact copy in theme/ and never changes it there.
The rules are in .team/family-look.md. A real exception? Put "look: ok" and the reason on that line.
"""
import argparse
import base64
import hashlib
import json
import re
import shutil
import subprocess
import sys
from collections import Counter
from pathlib import Path

sys.dont_write_bytecode = True
from cleanup import git, main_branch  # noqa: E402
import privacy  # noqa: E402

FOLDER = "theme"
STAMP = ".copied.json"  # which version was copied here, and what each file looked like
CODE = {".css", ".scss", ".less", ".tsx", ".jsx", ".ts", ".js", ".html", ".vue", ".svelte", ".astro"}
OURS = re.compile(r"(^|/)(?:theme|node_modules|dist|public|tests?|e2e)/|\.(?:test|spec|config)\.\w+$")
COLOR = r"#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\((?!\s*(?:from\s+)?var\()"
NAMED = r"(?:red|blue|green|yellow|orange|purple|pink|brown|black|white|gr[ae]y|navy|teal|gold|silver|maroon|crimson|coral|salmon|tomato|indigo|violet)"
TAILWIND = r"(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)"
HAND = {
    "color": re.compile(rf":[^;{{}}]*(?:{COLOR})|(?<!href=)(?<!href=.)(?<!to=)[\"'`](?:{COLOR})|\[(?:{COLOR})"
                        rf"|(?:color|background|fill|stroke)\s*:\s*[\"'`]?{NAMED}\b(?!-)|\bborder(?:-\w+)*\s*:[^;:{{}}]*\s{NAMED}\b(?!-)"
                        rf"|\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|divide|accent|caret|decoration|placeholder)-{TAILWIND}-\d{{2,3}}\b", re.I),
    "font": re.compile(r"(?<![\w-])font\s*:(?!\s*[\"'{]*(?:var\(|inherit))[^;]*\d(?:px|rem|em|pt|%)|font-family\s*:(?!\s*(?:var\(|inherit))|fontFamily\s*[:=](?!\s*[{\"']*(?:var\(|inherit))|\bfont-\[(?!var)|next/font", re.I),
    "text size": re.compile(r"font-size\s*:\s*(?!var\(|inherit|0\b)[\d.]|fontSize\s*[:=]\s*[{\"']*[\d.]|\btext-\[(?:length:)?[\d.]", re.I),
}
FINE = re.compile(r"look: ok", re.I)


def version(text):
    """The look's version, from its VERSION file or its README."""
    found = re.search(r"\bVersion\s+v?(\d[\d.-]*\d|\d)", text, re.I) or re.match(r"\s*v?(\d[\d.-]*)\s*$", text)
    return found.group(1) if found else ""


def order(number):
    return [int(part) for part in re.findall(r"\d+", number)]


def here(folder):
    return next((found for name in ("VERSION", "README.md") if (folder / name).is_file()
                 for found in [version((folder / name).read_text(encoding="utf-8", errors="replace"))] if found), "")


def home(root):
    """The newest version in the owner's app-team repo, or '' if it can't be read from here."""
    import board  # only for the account name
    account = board.origin(root)[0]
    for name in ("VERSION", "README.md") if account else ():
        try:
            run = subprocess.run(["gh", "api", f"repos/{account}/app-team/contents/{FOLDER}/{name}"], capture_output=True, text=True,
                                 encoding="utf-8", errors="replace", timeout=30)
            found = version(base64.b64decode(json.loads(run.stdout)["content"]).decode("utf-8")) if run.returncode == 0 else ""
        except (OSError, subprocess.TimeoutExpired, ValueError, KeyError):
            return ""
        if found:
            return found
    return ""


def digest(path):
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def files(folder):
    return {p.relative_to(folder).as_posix(): p for p in sorted(folder.rglob("*"))
            if p.is_file() and p.name != STAMP and ".git" not in p.relative_to(folder).parts}


def by_hand(line):
    return "" if FINE.search(line) else next((kind for kind, pattern in HAND.items() if pattern.search(line)), "")


def lines(root, base):
    source = privacy.added(root, base) if base else privacy.everything(root)
    return [(name, number, by_hand(line)) for name, number, line in source
            if Path(name).suffix.lower() in CODE and not OURS.search(name) and by_hand(line)]


def progress_only(root, base):
    """A team install or progress update must not force an unrelated redesign."""
    if not base:
        return False
    paths = git(root, "diff", "--name-only", "--no-renames", "-z", f"{base}...HEAD").split("\0")[:-1]
    pages = {"README.md", "CHANGELOG.md", "docs/milestones.md", "AGENTS.md", "CLAUDE.md",
             "t3.json", ".github/workflows/team-checks.yml"}
    team = (".team/", ".agents/skills/", ".claude/agents/", ".claude/skills/", ".codex/agents/")
    return bool(paths) and all(p in pages or p.startswith(team) or
                               re.fullmatch(r"docs/showcase/[1-6]\.jpg", p) for p in paths)


def check(root, base, newest=None):
    """Problems as (FAIL or LOOK, text). newest is only given in tests."""
    folder, found = root / FOLDER, []
    if not folder.is_dir():
        return [("LOOK", "This app doesn't have the family look yet (.team/family-look.md)")] if (root / "package.json").is_file() else []
    mine, newest = here(folder), home(root) if newest is None else newest
    if not mine:
        found.append(("FAIL", f"{FOLDER}/ doesn't say which version of the look it is"))
    elif not newest:
        found.append(("LOOK", "Couldn't read the newest version of the look from here"))
    elif order(mine) < order(newest):
        level = "LOOK" if progress_only(root, base) else "FAIL"
        found.append((level, f"This app has look {mine}, and {newest} is out. Copy it with look.py --update before changing the app"))
    elif order(mine) > order(newest):
        found.append(("LOOK", f"This app has look {mine}, newer than its home ({newest}). Put it in the app-team repo's theme folder first"))
    stamp = folder / STAMP
    if stamp.is_file():
        known = json.loads(stamp.read_text(encoding="utf-8"))["files"]
        now = {name: digest(path) for name, path in files(folder).items()}
        changed = sorted(name for name in known.keys() | now.keys() if known.get(name) != now.get(name))
        if changed:
            found.append(("FAIL", f"The look was changed inside this app, like {FOLDER}/{changed[0]}. Change it at its home, then copy it"))
    elif base and git(root, "diff", "--name-only", f"{base}...HEAD", "--", FOLDER).strip():
        found.append(("FAIL", f"This branch changes {FOLDER}/ by hand. Change it at its home, then copy it with look.py --update"))
    else:
        found.append(("LOOK", "The look here wasn't copied with look.py yet, so a change inside this app wouldn't show"))
    hand = lines(root, base)
    for name, number, kind in hand[:6]:
        found.append(("FAIL", f"{name}:{number} writes its own {kind}. Use the look's variable, or add one to the look first"))
    if len(hand) > 6:
        found.append(("FAIL", f"...and {len(hand) - 6} more lines with their own font, size or color"))
    return found


def nearby(root):
    """The shared look in the app-team folder on this PC: next to the app, or in Tools next to the app's own group."""
    spots = (root.parent / "app-team", root.parent.parent / "Tools" / "app-team", root.parent.parent / "app-team")
    found = next((spot / FOLDER for spot in spots if (spot / FOLDER / "tokens.css").is_file()), None)
    if not found:
        sys.exit("The app-team folder isn't near this app. Get it from GitHub, or say where its theme folder is: look.py --update FOLDER")
    return found


def update(root, source):
    source, folder = source.resolve(), root / FOLDER
    if source == folder.resolve() or not here(source) or not (source / "tokens.css").is_file():
        sys.exit(f"{source} isn't the shared look: it needs a version and tokens.css")
    if git(root, "status", "--porcelain", "--", FOLDER).strip():
        sys.exit(f"{FOLDER}/ has changes that aren't saved in Git yet. Save or undo those first.")
    old, new = files(folder) if folder.is_dir() else {}, files(source)
    known = set(json.loads((folder / STAMP).read_text(encoding="utf-8"))["files"]) if (folder / STAMP).is_file() else set()
    for name in known & old.keys() - new.keys():
        old[name].unlink()
    for name, path in new.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, folder / name)
    (folder / STAMP).write_text(json.dumps({"version": here(source), "files": {n: digest(p) for n, p in new.items()}},
                                           indent=1, sort_keys=True) + "\n", encoding="utf-8")
    print(f"This app now has look {here(source)}. Look at every screen before you merge.")
    extra = sorted(old.keys() - new.keys() - known)
    if extra:
        print(f"These aren't part of the shared look, so check if the app needs them, then move or remove them: {', '.join(extra)}")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--all", action="store_true", help="count the whole app instead of this branch")
    parser.add_argument("--base", help="what to compare with (default: the main version)")
    parser.add_argument("--update", type=Path, nargs="?", const=Path(), metavar="FOLDER", help="copy the newest look in (finds the app-team folder by itself)")
    args = parser.parse_args()
    top = git(Path.cwd(), "rev-parse", "--show-toplevel").strip()
    if not top:
        sys.exit("This isn't inside a Git project.")
    root = Path(top).resolve()
    if args.update is not None:
        update(root, args.update if args.update != Path() else nearby(root))
        return
    search = privacy.matcher(privacy.words())  # file names can hold a private word, and a public repo's checks have public logs
    if args.all:
        hand = lines(root, None)
        for kind, count in Counter(kind for _, _, kind in hand).most_common():
            print(f"{count:>6}  lines with their own {kind}")
        for name, count in Counter(name for name, _, _ in hand).most_common(10):
            print(f"{count:>6}  {privacy.shown(name, search)}")
        print(f"Look version: {here(root / FOLDER) or 'none'}")
        return
    found = check(root, args.base or main_branch(root))
    for kind, text in found:
        print(f"{kind}  {privacy.shown(text, search)}")
    failed = any(kind == "FAIL" for kind, _ in found)
    print(f"{'FAIL' if failed else 'PASS'}  family look")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
