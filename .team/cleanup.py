#!/usr/bin/env python3
"""Find junk in an app's folder. Looks only, unless you name a group to remove.

    .team/run.cmd cleanup.py                       list what's there
    .team/run.cmd cleanup.py --remove logs build   remove those groups

Only the groups in REMOVABLE can be removed here, only what Git ignores, and never a file Git is tracking. Stop the app first.
"""
import argparse
import os
import shutil
import stat
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

DAY = 86400
BUILT = {".next", "dist", "out", ".turbo", ".svelte-kit", ".vite", "coverage", "test-results", "playwright-report", "storybook-static"}
SKIP = {".git", "node_modules", "target", *BUILT}
REMOVABLE = {
    "logs": "Log files older than 7 days",
    "build": "Built files and test reports. Made again by the next build",
    "packages": "node_modules. Made again with npm install, but the app won't start until then",
    "pycache": "Python leftovers (made again by themselves)",
}


def git(root, *args):
    run = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, encoding="utf-8",
                         errors="replace")
    return run.stdout if run.returncode == 0 else ""


def is_link(path):
    if os.name == "nt" and path.exists():
        return bool(path.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT)
    return path.is_symlink()


def size(path):
    if is_link(path):
        return 0
    if path.is_file():
        return path.stat().st_size
    total = 0
    for folder, names, files in os.walk(path):
        names[:] = [n for n in names if not is_link(Path(folder, n))]
        for name in files:
            try:
                total += os.lstat(Path(folder, name)).st_size
            except OSError:
                pass
    return total


def nice(number):
    for unit in ("B", "KB", "MB"):
        if number < 1024:
            return f"{number:.0f} {unit}"
        number /= 1024
    return f"{number:.1f} GB"


def another(path):
    """A Git project or work copy of its own. Its files are somebody's work, even in a folder this project ignores."""
    bare = (path / "HEAD").is_file() and (path / "objects").is_dir() and (path / "refs").is_dir()  # only the history, no files
    return bare or os.path.lexists(path / ".git")


def holds_another(path):
    for folder, names, _ in os.walk(path):
        if another(Path(folder)):
            return True
        names[:] = [n for n in names if not is_link(Path(folder, n))]
    return False


def walk(root):
    """Files in the project, without build folders, links or another project inside it."""
    for folder, names, files in os.walk(root):
        names[:] = [n for n in names if n not in SKIP and not is_link(Path(folder, n)) and not another(Path(folder, n))]
        for name in files:
            yield Path(folder, name)


def folders(root, known):
    """The outermost folders with these names that sit next to a package.json, so a plain folder called dist stays."""
    found = []
    for folder, names, files in os.walk(root):
        spot = Path(folder)
        names[:] = [n for n in names if n != ".git" and not is_link(spot / n) and not another(spot / n)]
        if "package.json" in files:
            found += [spot / n for n in names if n in known]
        if "Cargo.toml" in files and "target" in names and "target" in known:
            found.append(spot / "target")
        names[:] = [n for n in names if n not in SKIP]
    return found


def removable(root):
    limit = time.time() - 7 * DAY
    files = list(walk(root))
    return {
        "logs": [p for p in files if p.suffix == ".log" and not is_link(p) and p.stat().st_mtime < limit],
        "build": folders(root, {*BUILT, "target"}),
        "packages": folders(root, {"node_modules"}),
        "pycache": sorted({p.parent for p in files if p.parent.name == "__pycache__"}),
    }


def real_size(path):
    """Size of a tracked file, also when only its Git LFS pointer is here."""
    try:
        number = path.stat().st_size
        if number < 400:
            text = path.read_text(encoding="utf-8", errors="ignore")
            if text.startswith("version https://git-lfs"):
                return int(text.split("size ")[1].split()[0])
        return number
    except (OSError, IndexError, ValueError):
        return 0


def duplicates(root):
    same = defaultdict(list)
    for line in git(root, "ls-files", "-s", "-z").split("\0"):
        if "\t" in line:
            info, name = line.split("\t", 1)
            same[info.split()[1]].append(name)
    found = []
    for names in same.values():
        if len(names) > 1:
            each = real_size(root / names[0])
            if each > 50_000:
                found.append((each * (len(names) - 1), names))
    return sorted(found, reverse=True)


def main_branch(root):
    head = git(root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD").strip()
    return head or next((b for b in ("origin/main", "origin/master", "main", "master")
                         if git(root, "rev-parse", "--verify", "--quiet", b)), "")


def work_copies(root):
    main, found = main_branch(root), []
    for number, part in enumerate(git(root, "worktree", "list", "--porcelain").strip().split("\n\n")):
        info = dict(line.split(" ", 1) for line in part.splitlines() if " " in line)
        path = Path(info.get("worktree", ""))
        if number == 0 or path.resolve() == root or not path.is_dir():
            continue
        dirty = bool(git(path, "status", "--porcelain").strip())
        merged = bool(main) and subprocess.run(
            ["git", "-C", str(root), "merge-base", "--is-ancestor", info.get("HEAD", ""), main],
            capture_output=True).returncode == 0
        state = "has unsaved work, keep" if dirty else "already in the main version" if merged else \
            "not in the main version, look first"
        found.append((size(path), f"{path}  ({info.get('branch', 'no branch').replace('refs/heads/', '')}: {state})"))
    return sorted(found, reverse=True)


def report(root):
    print(f"Looking in {root}. Nothing is changed.\n\nSAFE TO REMOVE (by name, with --remove)")
    for name, paths in removable(root).items():
        print(f"  {name:<12} {nice(sum(map(size, paths))):>8}  {REMOVABLE[name]}")

    print("\nLOOK FIRST (not removed by this script)")
    files = list(walk(root))
    look = [(size(root / "proof"), "proof: test pictures and films"),
            (size(root / "backups"), "backups: copies of data. Check there's a newer one before any of these goes"),
            (sum(p.stat().st_size for p in files if p.name.startswith("TMP_")), "Temporary test files (TMP_...)")]
    shown = [item for item in look if item[0]]
    for number, text in sorted(shown, reverse=True):
        print(f"  {nice(number):>8}  {text}")
    copies = work_copies(root)
    for number, text in copies:
        print(f"  {nice(number):>8}  Work copy: {text}")
    doubles = duplicates(root)
    for number, names in doubles[:15]:
        print(f"  {nice(number):>8}  Same file {len(names)} times: {' = '.join(names)}")
    if not (shown or copies or doubles):
        print("  Nothing.")

    untracked = [root / n for n in git(root, "ls-files", "-o", "--exclude-standard", "-z").split("\0") if n]
    big = sorted(((real_size(p), p) for p in untracked if real_size(p) > 5_000_000), reverse=True)
    if big:
        print("\nBIG FILES NOT SAVED TO GITHUB (could be work in progress)")
        for number, path in big[:15]:
            print(f"  {nice(number):>8}  {path.relative_to(root)}")

    tracked = [n for n in git(root, "ls-files", "-z").split("\0") if n]
    print("\nSIZE CHECK")
    print(f"  {nice(sum(real_size(root / n) for n in tracked)):>8}  the project itself ({len(tracked)} files)")
    print(f"  {nice(shutil.disk_usage(root).free):>8}  free on this drive")


def remove(root, names):
    groups, total = removable(root), 0
    for name in dict.fromkeys(names):
        for path in groups[name]:
            if path.resolve() != path or not path.is_relative_to(root) or is_link(path):
                print(f"Skipped, it's outside the project: {path}")
                continue
            tracked = subprocess.run(["git", "-C", str(root), "--literal-pathspecs", "ls-files", "-z",
                                      "--", str(path.relative_to(root))], capture_output=True)
            if tracked.returncode:
                sys.exit("Git couldn't verify the remaining files. Stopped clean-up.")
            if tracked.stdout:
                print(f"Skipped, Git is tracking it: {path.relative_to(root)}")
                continue
            if subprocess.run(["git", "-C", str(root), "check-ignore", "-q", "--", str(path.relative_to(root))],
                              capture_output=True).returncode:
                print(f"Skipped, Git doesn't ignore it, so it could be real work: {path.relative_to(root)}")
                continue
            if path.is_dir() and holds_another(path):
                print(f"Skipped, there's another Git project or work copy inside: {path.relative_to(root)}")
                continue
            number = size(path)
            try:
                shutil.rmtree(path) if path.is_dir() else path.unlink()
                total += number
            except OSError as error:
                print(f"Couldn't fully remove {path.relative_to(root)}: {error.strerror}")
        print(f"Finished: {name}")
    print(f"Space back: {nice(total)}")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Find junk in the app's folder.")
    parser.add_argument("--remove", nargs="+", choices=list(REMOVABLE), metavar="GROUP",
                        help="remove these groups: " + ", ".join(REMOVABLE))
    args = parser.parse_args()
    top = git(Path(__file__).resolve().parent, "rev-parse", "--show-toplevel").strip()
    if not top:
        sys.exit("This isn't inside a Git project.")
    root = Path(top).resolve()
    remove(root, args.remove) if args.remove else report(root)


if __name__ == "__main__":
    main()
