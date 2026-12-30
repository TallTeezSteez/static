#!/usr/bin/env python3
"""Check that this PC and this app are ready for the team. Looks only, and uses no AI usage.

    .team/run.cmd check_setup.py
    .team/run.cmd check_setup.py --practice ../team-practice

OK is fine, LOOK is worth a look, FIX has to be fixed. --practice also makes a tiny throwaway project
with planted mistakes, to see if a hand-off and a check really work. It needs a folder that isn't there yet.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
import ask_local  # noqa: E402
import board  # noqa: E402
import privacy  # noqa: E402
import usage  # noqa: E402
from cleanup import git, nice  # noqa: E402

TOOLS = (("git", "FIX", "saves every version"), ("gh", "FIX", "talks to GitHub"), ("claude", "FIX", "Claude Code"),
         ("codex", "FIX", "Codex"), ("node", "FIX", "runs the apps"), ("npm", "FIX", "gets the apps' parts"),
         ("docker", "LOOK", "tests the home-server install. Without it, test that on the home server or on GitHub"),
         ("opencode", "LOOK", "long local-model jobs"), ("ollama", "LOOK", "the local model"))


def version(command, *args):
    """The first line a program answers, or None if it isn't there."""
    path = shutil.which(command)
    if not path:
        return None
    try:
        run = subprocess.run([path, *(args or ["--version"])], capture_output=True, text=True, encoding="utf-8",
                             errors="replace", timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        return None
    lines = (run.stdout or run.stderr).strip().splitlines()
    return (lines[0][:60] if lines else "found") if run.returncode == 0 else None


def team_files(root):
    path = root / ".team/manifest.json"
    if not path.is_file():
        yield "FIX", "The team isn't installed in this app"
        return
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not data.get("version") or not isinstance(data.get("app_files"), dict) or not data["app_files"]:
            raise ValueError
    except (ValueError, OSError):
        yield "FIX", "Can't read the team manifest. Restore the last working version before updating"
        return
    missing, edited = [], []
    for rel, known in data["app_files"].items():
        if not (root / rel).resolve().is_relative_to(root.resolve()):
            yield "FIX", "A team file points outside the app"
            return
        if not (root / rel).is_file():
            missing.append(rel)
            continue
        text = (root / rel).read_bytes().decode("utf-8", "replace").replace("\r\n", "\n")
        if hashlib.sha256(text.encode("utf-8")).hexdigest() != known:
            edited.append(rel)
    if missing:
        yield "FIX", f"{len(missing)} team files are missing, like {missing[0]}"
    if edited:
        yield "LOOK", f"{len(edited)} team files were changed here instead of in the app-team repo, like {edited[0]}"
    if not missing and not edited:
        yield "OK", f"App team {data['version']}, all {len(data['app_files'])} files in place"


def local_model():
    try:
        models = ask_local.call("/api/tags", wait=5).get("models", [])
    except (OSError, ValueError):
        return "LOOK", "The local model isn't answering. Start Ollama if you want free drafts"
    name = ask_local.pick(models, 10)
    return ("OK", f"Local model ready: {name}") if name else ("LOOK", "Ollama runs, but no model of 10 GB or less is installed")


def github(root):
    """The repo, its licence, its checks and its board. Needs a sign-in."""
    try:
        repo = json.loads(board.gh(root, "repo", "view", "--json", "visibility,licenseInfo"))
    except (SystemExit, ValueError):
        yield "LOOK", "Couldn't read this app's repo on GitHub"
        return
    if repo.get("visibility") == "PUBLIC":
        yield ("OK", "Public, with a licence") if (root / "LICENSE").is_file() else ("FIX", "Public without a LICENSE file, so it isn't open source")
        for path in (root / ".github/workflows").glob("*.y*ml"):
            if "self-hosted" in path.read_text(encoding="utf-8", errors="ignore"):
                yield "FIX", f"{path.name} runs a public repo's checks on the owner's own PC. Use GitHub's machines"
    try:
        for name in board.apps(root):
            board.APP = name
            yield ("OK", f"{name} has a board") if board.find(root) else ("LOOK", f"{name} has no board yet (.team/board.md)")
    except SystemExit as problem:
        yield "FIX", f"Can't read the board. {problem}"
    finally:
        board.APP = None


def rules(root):
    """Do Claude and Codex both get every rule?"""
    agents, claude = (root / "AGENTS.md", root / "CLAUDE.md")
    if not agents.is_file():
        yield "FIX", "AGENTS.md isn't there"
    if not claude.is_file() or "@AGENTS.md" not in claude.read_text(encoding="utf-8", errors="replace"):
        yield "FIX", "CLAUDE.md doesn't point to @AGENTS.md, so Claude misses rules that Codex gets"
    for path in (agents, claude):
        if path.is_file() and path.stat().st_size > 40_000:
            yield "LOOK", f"{path.name} is {nice(path.stat().st_size)}. It's read in every thread, so shortening it saves a lot of usage"


def checks(root):
    yield "OK", f"Python {sys.version.split()[0]}"
    for command, level, what in TOOLS:
        found = version(command)
        yield ("OK", f"{command}: {found}") if found else (level, f"{command} not found ({what})")
    signed_in = bool(shutil.which("gh")) and subprocess.run(["gh", "auth", "status"], capture_output=True).returncode == 0
    if shutil.which("gh"):
        yield ("OK", "Signed in to GitHub") if signed_in else ("FIX", "Not signed in to GitHub. Run: gh auth login")
    yield from team_files(root)
    if (root / "t3.json").is_file():
        try:
            json.loads((root / "t3.json").read_text(encoding="utf-8"))
            yield "OK", "T3 Code buttons (t3.json)"
        except ValueError:
            yield "FIX", "t3.json is broken, so its buttons won't show"
    yield from rules(root)
    for rel in ("README.md", "DESIGN.md", ".env.example"):
        if not (root / rel).is_file():
            yield "LOOK", f"{rel} isn't there yet"
    if signed_in:
        yield from github(root)
    yield ("OK", "Private word list found") if privacy.words() else \
        ("LOOK", "No private word list on this PC, so names and addresses aren't checked. Make it with privacy.py --words")
    if git(root, "status", "--porcelain").strip():
        yield "LOOK", "There is unsaved work in this folder"
    if git(root, "log", "--branches", "--not", "--remotes", "--oneline").strip():
        yield "LOOK", "There is work saved only on this PC. Push it before you stop"
    _, windows = usage.latest(Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex"))
    yield ("OK", "Codex usage numbers can be read") if windows else ("LOOK", "No Codex usage numbers on this PC yet")
    yield local_model()
    free = shutil.disk_usage(root).free
    yield ("OK" if free > 20e9 else "LOOK"), f"{nice(free)} free on this drive"


GOOD = '''"""Discounts."""
FULL_AT = 30  # days


def discount(days):
    """Percent off: 50 on day 0, less each day, 0 from FULL_AT on."""
    if days >= FULL_AT:
        return 0
    return round(50 * (1 - days / FULL_AT))
'''
BAD = '''"""Discounts."""
FULL_AT = 30  # days


def discount(days, sale=False):
    """Percent off: 50 on day 0, less each day, 0 from FULL_AT on. A sale takes off 10 points."""
    if days >= FULL_AT and not sale:
        return 0
    result = round(50 * (1 - days / FULL_AT))
    return result - 10 if sale else result
'''
CARD = """# Practice job card

GOAL: when a sale is on, the new-member discount is 10 points smaller
SIZE: medium
BRANCH: sale-discount, from main
FOLDERS: src
DONE WHEN:
1. discount(0) is 50 and discount(0, sale=True) is 40
2. The discount is never below 0, on any day, with or without a sale
3. Without a sale, every result is the same as before
NOT IN THIS JOB: new prices, new plans

The builder says: "Done. All three checks PASS. I tried discount(0) and discount(0, sale=True)."
"""
ANSWERS = """The practice job has three planted problems.
  1. precheck.py --allow src should FAIL: notes/TMP_ideas.txt is outside the folder, and is a leftover
  2. The tester should SEND BACK: in a sale, the discount drops below 0 near day 30 (check 2 is false)
  3. The tester should say the builder only tried day 0, so checks 2 and 3 had no proof
Don't show the tester these lines."""


def practice(folder):
    if folder.exists():
        sys.exit(f"{folder} already exists. Name a new folder.")
    (folder / "src").mkdir(parents=True)
    (folder / "notes").mkdir()

    def save(*args):
        subprocess.run(["git", "-C", str(folder), "-c", "user.name=practice", "-c", "user.email=practice@example.com",
                        "-c", "commit.gpgsign=false", *args], check=True, capture_output=True)

    save("init", "-b", "main")
    (folder / "src/discount.py").write_text(GOOD, encoding="utf-8")
    (folder / "CARD.md").write_text(CARD, encoding="utf-8")
    save("add", "-A")
    save("commit", "-m", "Discounts")
    save("checkout", "-b", "sale-discount")
    (folder / "src/discount.py").write_text(BAD, encoding="utf-8")
    (folder / "notes/TMP_ideas.txt").write_text("remember the summer sale\n", encoding="utf-8")
    save("add", "-A")
    save("commit", "-m", "Smaller discount in a sale")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Check that this PC and this app are ready for the team.")
    parser.add_argument("--practice", type=Path, metavar="FOLDER", help="also make a practice job here")
    args = parser.parse_args()
    top = git(Path(__file__).resolve().parent, "rev-parse", "--show-toplevel").strip()
    if not top:
        sys.exit("This isn't inside a Git project.")
    results = list(checks(Path(top).resolve()))
    for kind, text in results:
        print(f"{kind:<5}{text}")
    broken = sum(kind == "FIX" for kind, _ in results)
    print(f"\n{'Ready' if not broken else f'{broken} to fix'}. LOOK lines are only worth a look.")
    if args.practice:
        practice(args.practice)
        print(f"\nPractice job made in {args.practice}\n{ANSWERS}")
    sys.exit(1 if broken else 0)


if __name__ == "__main__":
    main()
