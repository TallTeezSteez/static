#!/usr/bin/env python3
"""Keep personal info out of the code. Checks what a branch adds, its commit messages and who they're from.

    .team/run.cmd privacy.py             what this branch adds
    .team/run.cmd privacy.py --all       every file, and every version it ever had: before a repo goes public
    .team/run.cmd privacy.py --words     make and show the private word list on this PC

A word that was added and taken out again still counts, because its history goes along. Two parts. Patterns, like email addresses, home addresses on a network and folders from a PC, are the same for everyone.
The owner's own words (names, workplace, street) are in a list outside every repo, because a list in here would publish
them. On GitHub the list comes from the secret PRIVATE_WORDS. It says where it found something, never which word.
A false alarm from a pattern? Put "privacy: ok" on that line. That doesn't work for a private word.
"""
import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from cleanup import git, main_branch  # noqa: E402

WORDS = Path.home() / ".app-team" / "private-words.txt"
START = "# One private word or phrase per line: names, emails, workplace, street, server names.\n# This file stays on this PC.\n"
SAMPLE = r"(?:AGENTS\.md|example\.(?:com|org|net)|[\w-]+\.(?:example|test|invalid|local)|users\.noreply\.github\.com|noreply\.github\.com|anthropic\.com|github\.com)"
PATTERNS = {
    "an email address": re.compile(rf"(?<![\w.+-])[\w.+-]+@(?!{SAMPLE}\b)(?:[\w-]+\.)+[a-z]{{2,}}\b(?![/:@])", re.I),
    "a folder from someone's PC": re.compile(r"(?:\b[a-z]:[\\/]+users[\\/]+|(?<![\w.])/(?:users|home)/)(?!(?:you|me|user|name|username|runner|node|app|public|default|bun)\b|[<$%{*])[\w.-]+", re.I),
    "an address on a home network": re.compile(r"(?<![\d.])(?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?![\d.])"),
    "a phone number": re.compile(r"(?<![\w.-])(?:\+?1[ .-])?(?:\(\d{3}\) ?|\d{3}[.-])(?!555)\d{3}[.-]\d{4}(?![\w-])"),
}
SKIP = re.compile(r"(^|/)(?:LICEN[CS]E|COPYING|NOTICE|OFL)[^/]*$|(^|/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lock|Cargo\.lock)$", re.I)
FINE = re.compile(r"privacy: ok", re.I)


def words():
    """The owner's private words, or None if there's no list here."""
    text = os.environ.get("PRIVATE_WORDS") or (WORDS.read_text(encoding="utf-8-sig") if WORDS.is_file() else "")
    found = [" ".join(line.split()) for line in text.splitlines() if line.strip() and not line.lstrip().startswith("#")]
    return found or None


def matcher(private):
    """One search for all private words, whole words only, whatever is between the parts."""
    parts = [r"[\s._-]*".join(map(re.escape, word.split())) for word in private or [] if len(word) > 2]
    return re.compile(rf"(?<![^\W_])(?:{'|'.join(parts)})(?![^\W_])", re.I) if parts else None


def wrong(line, search, patterns=True):
    """What kind of private thing is on this line, or ''."""
    if search and search.search(line):
        return "a word from the private list"
    if patterns and not FINE.search(line):
        return next((kind for kind, pattern in PATTERNS.items() if pattern.search(line)), "")
    return ""


def shown(name, search):
    """A file name to print. Checks on a public repo have public logs, so a private word in it is covered."""
    return search.sub("***", name) if search else name


def must(root, *args):
    """Git's answer, or stop. A question Git can't answer may never look like a clean result."""
    run = subprocess.run(["git", "-C", str(root), "-c", "core.quotepath=off", *args], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if run.returncode:
        sys.exit(f"FAIL  Git couldn't show what to check for personal info. Is Git 2.35 or newer here? ({run.stderr.strip().splitlines()[-1:]})")
    return run.stdout


# remerge: what someone wrote while solving a merge conflict, without everything the merge brought in
LOG = ("log", "--root", "--no-renames", "--diff-merges=remerge")
DIFF = ("--unified=0", "--no-color", "--no-ext-diff", "--no-renames")


def added(root, base, head="HEAD"):
    """(file, line number, text) for every line this branch adds."""
    for _, name, number, line in read(must(root, "diff", *DIFF, f"{base}...{head}")):
        yield name, number, line


def older(root, base, head="HEAD"):
    """The same for each commit by itself, as (commit, file, text). It also has what a later commit took out."""
    which = [f"{base}..{head}"] if base else ["--branches", "--tags", "--remotes", head]
    for commit, name, _, line in read(must(root, *LOG, "-p", "--format=%x00%h", *DIFF, *which)):
        yield commit, name, line


def paths(root, base, head="HEAD"):
    """Every file name, also of empty files and pictures, and names that are gone again."""
    which = [f"{base}..{head}"] if base else ["--branches", "--tags", "--remotes", head]
    found = must(root, *LOG, "--name-only", "-z", "--format=", *which)
    found += "\0" + (must(root, "diff", "--name-only", "--no-renames", "-z", f"{base}...{head}") if base else must(root, "ls-files", "-z"))
    return sorted(set(filter(None, (name.strip("\n") for name in found.split("\0")))))


def read(text):
    """(commit, file, line number, line) for every added line in what git diff or git log -p says."""
    commit, name, number = "", "", 0
    for line in text.split("\n"):
        if line.startswith("\0"):
            commit, name = line[1:], ""
        elif line.startswith("diff --git "):
            name = ""
        elif line.startswith("+++ ") and not name:
            name = line[6:].rstrip("\t\r") if line.startswith("+++ b/") else ""
        elif line.startswith("@@"):
            number = int(re.search(r"\+(\d+)", line).group(1))
        elif line.startswith("+") and name:
            yield commit, name, number, line[1:]
            number += 1


def everything(root):
    for name in filter(None, git(root, "ls-files", "-z").split("\0")):
        path = root / name
        if path.is_file() and path.stat().st_size < 2_000_000:
            data = path.read_bytes()
            if b"\0" not in data[:8000]:
                for number, line in enumerate(data.decode("utf-8", "replace").splitlines(), 1):
                    yield name, number, line


def check(root, base=None, private=None, text="", head="HEAD"):
    """Problems as (FAIL or LOOK, text). No base means the whole repo with its history. text is a pull request's own words."""
    search, found, seen = matcher(private), [], set()
    for name in paths(root, base, head):
        kind = wrong(name, search, False)
        if kind:
            found.append(f"The name of {shown(name, search)} has {kind}")
    for name, number, line in added(root, base, head) if base else everything(root):
        kind = wrong(line, search, not SKIP.search(name))
        if kind:
            seen.add((name, line.strip()))
            found.append(f"{shown(name, search)}:{number} has {kind}")
    for commit, name, line in older(root, base, head):
        kind = "" if (name, line.strip()) in seen else wrong(line, search, not SKIP.search(name))
        if kind:
            seen.add((name, line.strip()))
            found.append(f"An older version of {shown(name, search)}, in commit {commit}, has {kind}. Taking it out later doesn't help: "
                         "start again from a clean commit")
    # Each commit as: id, NUL, both email addresses, NUL, both names, NUL, message, end mark
    log = must(root, "log", "--format=%h%x00%ae %ce%x00%an, %cn%x00%B%x01", *([f"{base}..{head}"] if base else ["--branches", "--tags", "--remotes", head]))
    for entry in filter(str.strip, log.split("\x01")):
        commit, people, signed, message = entry.strip("\n").split("\0")
        if any(PATTERNS["an email address"].search(person) for person in people.split()):
            found.append(f"Commit {commit} is signed with a real email address. Use GitHub's noreply one")
        elif search and (search.search(people) or search.search(signed)):
            found.append(f"Commit {commit} is signed with a word from the private list")
        kind = next(filter(None, (wrong(line, search) for line in message.splitlines())), "")
        if kind:
            found.append(f"The message of commit {commit} has {kind}")
    if any(wrong(line, search) for line in text.splitlines()):
        found.append("The pull request's own text has private info")
    out = [("FAIL", line) for line in found[:12]]
    if len(found) > 12:
        out.append(("FAIL", f"...and {len(found) - 12} more places with private info"))
    if private is None:
        out.append(("LOOK", "No private word list here, so only the general patterns were checked (privacy.py --words)"))
    return out


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--all", action="store_true", help="every file and every commit")
    parser.add_argument("--base", help="what to compare with (default: the main version)")
    parser.add_argument("--words", action="store_true", help="make and show the private word list")
    args = parser.parse_args()
    if args.words:
        if not WORDS.is_file():
            WORDS.parent.mkdir(parents=True, exist_ok=True)
            WORDS.write_text(START, encoding="utf-8")
        print(f"The list is {WORDS}. It has {len(words() or [])} words. Open it in Notepad to add more.")
        return
    top = git(Path.cwd(), "rev-parse", "--show-toplevel").strip()
    if not top:
        sys.exit("This isn't inside a Git project.")
    root = Path(top).resolve()
    base = None if args.all else args.base or main_branch(root)
    if not args.all and not git(root, "merge-base", base or "none", "HEAD").strip():
        sys.exit("FAIL  Can't find the main version to compare with. Run: git fetch origin")
    if args.all and git(root, "rev-parse", "--is-shallow-repository").strip() == "true":
        sys.exit("FAIL  Only part of the history is here. Run: git fetch --unshallow")
    found = check(root, base, words(), os.environ.get("PR_TEXT", ""))
    for kind, text in found:
        print(f"{kind}  {text}")
    failed = any(kind == "FAIL" for kind, _ in found)
    print(f"{'FAIL' if failed else 'PASS'}  personal info")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
