#!/usr/bin/env python3
"""Catch cheap mistakes before any model spends usage checking a branch. Changes nothing.

    .team/run.cmd precheck.py                         check this branch against the main version
    .team/run.cmd precheck.py --allow src docs        also check it stayed inside these folders
    .team/run.cmd precheck.py --pr 108                before merging: checked by someone else, on the board, checks green, nothing private?

FAIL has to be fixed. LOOK needs a person or the Lead to decide. Exit code 1 means at least one FAIL.
"""
import argparse
import json
import re
import subprocess
import sys
from fnmatch import fnmatch
from pathlib import Path

sys.dont_write_bytecode = True
from cleanup import git, main_branch, nice, real_size  # noqa: E402

BIG = 5_000_000
PROOF = {".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp", ".mp4", ".mov", ".webm", ".avi"}  # fine when the app itself uses them
ART = re.compile(r"(^|/)(?:public|assets|static|site|theme|icons|src)/")
LEFTOVER = re.compile(r"(^|/)TMP_|(^|[/_.-])wip\d*([/_.-]|$)|final_?v\d|\.orig$| - Copy|(^|/)(?:__pycache__|node_modules|\.next)/", re.I)
SECRET = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bsk-[A-Za-z0-9_-]{32,}|\bAKIA[0-9A-Z]{16}\b"
                    r"|\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|\bwhsec_[A-Za-z0-9+/=]{20,}|\bAIza[\w-]{35}|\bGOCSPX-[\w-]{20,}|\bnpm_[A-Za-z0-9]{36}|\bnapi_[a-z0-9]{40,}"
                    r"|\bpostgres(?:ql)?://[^\s:/@]+:[^\s@$<{]+@(?!localhost|127\.0\.0\.1|db\b|postgres\b|[\w.-]*example)[\w.-]+", re.I)
ENV = re.compile(r"(^|/)\.env(?:\.(?!example$|sample$)[\w.-]+)?$")
DATABASE = re.compile(r"(^|/)(?:db|database|migrations?|drizzle|prisma|supabase)/|\.sql$|(^|/)schema\.\w+$", re.I)
GUARD = re.compile(r"(^|/)(?:auth|session|sign-?in|sign-?up|login|passwords?|passkeys?|access|roles?|members?|invites?|sharing|share|middleware|proxy|permissions?|billing|payments?|checkout|stripe|webhooks?)(?:[/.-]|$)", re.I)


# The line the Lead writes in the pull request once the work is checked.
LINE = re.compile(r"^\W*CHECK:\s*(small|medium|large)\s*\|\s*built by\s+([^|\n]+?)\s*\|\s*checked by\s+([^|\n]+?)\s*\|"
                  r"\s*(PASS|SEND BACK)\s*\|\s*`?([0-9a-f]{7,40})", re.I | re.M)
EXAMPLE = "CHECK: medium | built by Claude Sonnet, thread A | checked by Codex Sol, thread B | PASS | abc1234"


def names(root, *args):
    return [n for n in git(root, *args, "--no-renames", "-z").split("\0") if n]


def check(root, base, allow=()):
    """Returns (problems, changed files). A problem is (FAIL or LOOK, text)."""
    found = []
    branch = git(root, "branch", "--show-current").strip()
    if not base:
        return [("FAIL", "Can't find the main version to compare with. Run: git fetch origin")], []
    if not git(root, "merge-base", base, "HEAD").strip():
        return [("FAIL", f"This branch and {base} share no history here. Fetch more history first.")], []
    if not branch:
        found.append(("FAIL", "Check out the job branch first"))
    if branch in ("main", "master"):
        found.append(("FAIL", "You're on the main version. Work on a branch."))
    status = subprocess.run(["git", "-C", str(root), "status", "--porcelain"], capture_output=True,
                            text=True, encoding="utf-8", errors="replace")
    if status.returncode:
        return [("FAIL", "Git couldn't verify the working tree")], []
    loose = status.stdout.splitlines()
    if loose:
        found.append(("FAIL", f"{len(loose)} changed or new files aren't saved to the branch, like {loose[0][3:]}"))
    behind = git(root, "rev-list", "--count", f"HEAD..{base}").strip()
    if behind not in ("", "0"):
        found.append(("LOOK", f"The main version has {behind} newer commits. Bring them in if they touch the same things."))

    changed = names(root, "diff", "--name-only", f"{base}...HEAD")
    alive = [n for n in changed if (root / n).is_file() and (root / n).resolve() == root / n]
    if not changed:
        found.append(("FAIL", "Nothing has changed on this branch."))
    if allow:
        spots = [a.replace("\\", "/").strip("/") for a in allow]
        outside = [n for n in changed if not any(n == s or n.startswith(s + "/") for s in spots)]
        if outside:
            found.append(("FAIL", f"{len(outside)} files are outside this job's folders: {', '.join(outside[:5])}"))
    leftover = [n for n in alive if LEFTOVER.search(n)]
    if leftover:
        found.append(("FAIL", f"Leftover files: {', '.join(leftover[:5])}"))
    for name in alive:
        path = root / name
        if path.stat().st_size > BIG:
            stored = git(root, "cat-file", "-s", f"HEAD:{name}").strip()
            if not stored.isdigit() or int(stored) > BIG or "filter: lfs" not in git(root, "check-attr", "filter", "--", name):
                found.append(("FAIL", f"{name} is {nice(path.stat().st_size)} and isn't in big-file storage (Git LFS)"))
        data = path.read_bytes() if path.stat().st_size < BIG else b"\0"
        if b"\0" not in data[:8000]:  # text, whatever it's called
            text = data.decode("utf-8", "ignore").replace("\r\n", "\n")
            if re.search(r"^<{7} ", text, re.M) and re.search(r"^>{7} ", text, re.M):
                found.append(("FAIL", f"{name} still has merge conflict marks"))
            if SECRET.search(text):
                found.append(("FAIL", f"{name} looks like it holds a key or password. Don't push it."))

    proof = [(real_size(root / n), n) for n in alive if Path(n).suffix.lower() in PROOF and not ART.search(n)]
    if sum(number for number, _ in proof) > BIG:
        found.append(("FAIL", f"{nice(sum(number for number, _ in proof))} of proof pictures and films, like {max(proof)[1]}. Keep them in "
                              "proof/, which Git ignores, and show them in the thread"))

    secret = [n for n in alive if ENV.search(n)]
    if secret:
        found.append(("FAIL", f"{secret[0]} holds settings and keys. Only .env.example goes in Git"))
    for what, pattern in (("the database", DATABASE), ("sign-in, access or payments", GUARD)):
        risky = [n for n in changed if pattern.search(n) and not n.endswith(".md")]
        if risky:
            found.append(("LOOK", f"This may change {what}, like {risky[0]}. It needs the owner's go and a way back"))
    for name in alive:
        if name.startswith(".github/workflows/") and "self-hosted" in (root / name).read_text(encoding="utf-8", errors="ignore"):
            found.append(("LOOK", f"{name} runs checks on the owner's own PC. Never in a public repo: strangers could run code on it"))

    import look  # these need this file first
    import privacy
    found += privacy.check(root, base, privacy.words()) + look.check(root, base)
    return found, changed


def signed_off(text, head):
    """Problems with the check line in a pull request's text."""
    lines = [line.strip() for line in text.splitlines() if re.match(r"^(?:[-*] )?CHECK:", line.strip(), re.I)]
    if not lines:
        return [("FAIL", f"No check line in the pull request. It looks like this:\n      {EXAMPLE}")]
    match = LINE.fullmatch(lines[-1].rstrip("`"))
    if not match:
        return [("FAIL", "The last CHECK line is incomplete or malformed")]
    size, builder, checker, result, commit = match.groups()

    def identity(name):
        return " ".join(name.casefold().split())

    people = [identity(builder), identity(checker)]
    if size.lower() == "large":
        pair = re.fullmatch(r"tester\s+(.+?)\s+and\s+reviewer\s+(.+)", checker, re.I)
        if not pair:
            return [("FAIL", "A large job needs 'checked by tester <name> and reviewer <name>'")]
        people = [identity(builder), *(identity(name) for name in pair.groups())]
    found = []
    if result.upper() != "PASS":
        found.append(("FAIL", "The last check said SEND BACK"))
    if not all(people) or (size.lower() != "small" and len(set(people)) != len(people)):
        found.append(("FAIL", "Give each participant a distinct name and thread"))
    if not head.startswith(commit.lower()):
        found.append(("FAIL", f"Checked at {commit}. Review changes through {head[:7]} and renew the sign-off"))
    return found


def ours(root):
    import board  # it needs this file first
    return board.own(root)


def pull_request(root, number):
    """What the team wrote in it, its newest commit, its branch, and its own title and text, whoever wrote those."""
    def ask(path):
        run = subprocess.run(["gh", "api", f"repos/{{owner}}/{{repo}}/{path}"], cwd=root, capture_output=True,
                             text=True, encoding="utf-8", errors="replace", env=ours(root))
        if run.returncode:
            sys.exit(f"Couldn't read pull request {number}: {run.stderr.strip()[:200]}")
        return json.loads(run.stdout)

    pull = ask(f"pulls/{number}")
    bodies = []

    def collect(records):
        for record in records:
            if record.get("author_association") in {"OWNER", "MEMBER", "COLLABORATOR"}:
                bodies.append(record["body"] or "")

    collect([pull])
    page = 1
    while True:
        comments = ask(f"issues/{number}/comments?per_page=100&page={page}")
        collect(comments)
        if len(comments) < 100:
            break
        page += 1
    return "\n".join(bodies), pull["head"]["sha"], pull["head"].get("ref", ""), f"{pull.get('title') or ''}\n{pull['body'] or ''}", pull["base"]["ref"]


def expected(root, commit, target):
    """The names of the workflows in this commit that run on every pull request into target, or None if it can't be read."""
    if not git(root, "rev-parse", "--verify", "--quiet", f"{commit}^{{commit}}").strip():
        return None
    found = []
    for path in git(root, "ls-tree", "--name-only", "-z", commit, ".github/workflows/").split("\0"):
        if not path.endswith((".yml", ".yaml")):
            continue
        text = git(root, "show", f"{commit}:{path}").replace("\r\n", "\n")
        block = re.search(r"^( *)pull_request:.*(?:\n(?: *#.*|\1 +.*|\s*)(?=\n|$))*", text, re.M)  # with everything indented under it
        if not block and not re.search(r"^on:.*\bpull_request\b|^ *- *pull_request\s*$", text, re.M):
            continue
        rules = block.group() if block else ""
        if re.search(r"^\s+paths(?:-ignore)?:", rules, re.M):  # runs only for some files
            continue
        for kind, wanted in ("branches", False), ("branches-ignore", True):
            listed = re.search(rf"^( *){kind}:(.*(?:\n\1 *- .*)*)", rules, re.M)
            names = re.findall(r"[\w./*?-]*[\w*][\w./*?-]*", re.sub(r"^ *- ", " ", listed.group(2), flags=re.M)) if listed else []
            if listed and any(fnmatch(target, name) for name in names) == wanted:
                break
        else:
            name = re.search(r"^name:\s*[\"']?(.+?)[\"']?\s*$", text, re.M)
            found.append(name.group(1) if name else path)
    return found


def green(root, number, head):
    """Did every check on this pull request finish and pass, and did each one we expect run at all?"""
    run = subprocess.run(["gh", "pr", "view", str(number), "--json", "headRefOid,baseRefName,statusCheckRollup"], cwd=root, capture_output=True, text=True,
                         encoding="utf-8", errors="replace", env=ours(root))
    if run.returncode:
        return [("FAIL", "Couldn't read GitHub's checks for this pull request")]
    answer = json.loads(run.stdout)
    if answer["headRefOid"] != head:
        return [("FAIL", "Someone pushed to this pull request just now. Check it again")]
    found, ran = [], set()
    for item in answer["statusCheckRollup"] or []:
        name = item.get("name") or item.get("context")
        state = (item.get("conclusion") or item.get("status") or item.get("state") or "").upper()
        ran.add(item.get("workflowName"))
        if state in ("QUEUED", "IN_PROGRESS", "PENDING", "WAITING", "REQUESTED", "EXPECTED"):
            found.append(("FAIL", f"GitHub's check '{name}' is still running"))
        elif state not in ("SUCCESS", "NEUTRAL", "SKIPPED"):
            found.append(("FAIL", f"GitHub's check '{name}' didn't pass"))
    target = answer["baseRefName"]
    now, before = expected(root, head, target), expected(root, f"origin/{target}", target)
    if now is None or before is None:
        return [*found, ("FAIL", "Couldn't read which checks belong to this pull request. Run: git fetch origin")]
    found += [("FAIL", f"GitHub's check '{name}' never ran on this pull request") for name in now if name not in ran]
    found += [("LOOK", f"This pull request takes out or changes when the check '{name}' runs") for name in before if name not in now]
    return found + ([] if ran else [("FAIL", "GitHub has run no checks on this pull request")])


def nothing_private(root, head, text=""):
    """The personal info check again, from this PC, with the owner's own word list. GitHub doesn't give that list to a
    stranger's pull request, and a pull request could change the check that runs there."""
    import privacy  # it needs this file first
    base = main_branch(root)
    if not base or not git(root, "merge-base", base, head).strip():
        return [("FAIL", "Couldn't get this pull request's changes to look for personal info. Run: git fetch origin")]
    return [("FAIL" if "word list" in text else kind, text) for kind, text in privacy.check(root, base, privacy.words(), text, head)]


def on_board(root, branch, gate=False):
    """Is this branch under Doing now on the board of an app in this repo? Before a merge (gate), it has to be."""
    import board  # it needs this file first
    try:
        pages = []
        for name in board.apps(root):
            board.APP = name
            pages.append(board.find(root))
        pages = [page for page in pages if page]
        page = bool(pages)
        jobs = [row[0] for found in pages for _, row in board.table(found["body"], "Doing now")
                if branch and branch == board.branch_of(row)]
        if page and not jobs:
            return [("FAIL" if gate else "LOOK", f"{branch} isn't on the board. Add it: .team/run.cmd board.py --take JOB ...")]
        if gate:
            for title in jobs:
                board.job_issue(root, title)
    except SystemExit as problem:
        return [("FAIL" if gate else "LOOK", f"Couldn't check the board. {problem}")]
    finally:
        board.APP = None
    return [] if page else [("FAIL" if gate else "LOOK", "This app has no board yet. Make one with .team/board.md")]


def progress(root, head, base):
    """Ask the Lead about visible changes. Compare the PR commits, including on a different checkout."""
    diff = f"{base}...{head}"
    paths = names(root, "diff", "--name-only", diff)
    product = [p for p in paths if not re.search(
        r"^(?:\.|docs/|scripts/|tools/)|(?:^|/)(?:tests?|__tests__|spec)/|\.(?:test|spec)\.|(?:\.md|\.lock|lock\.json)$", p, re.I)]
    found = []
    if product:
        log = git(root, "diff", "--unified=0", diff, "--", "CHANGELOG.md")
        if not re.search(r"^\+[-*] \S", log, re.M):
            found.append(("LOOK", "Can people notice this change? Add a line to CHANGELOG.md."))
    visual = any(re.search(r"\.(?:[jt]sx?|tsx?|html?|s?css|vue|svelte|svg|png|webp|xaml|swift|kt|dart|qml|cs|py|cpp)$|"
                           r"(^|/)(ui|views?|theme|screens?|components?|pages?)/", p, re.I) for p in product)
    if visual:
        shots = names(root, "diff", "--name-only", "--diff-filter=AM", diff)
        if not any(re.fullmatch(r"docs/showcase/[1-6]\.jpg", path) for path in shots):
            found.append(("LOOK", "Did the look change? The pictures in docs/showcase may be old. Refresh the affected views."))
    return found


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Catch cheap mistakes before anyone reviews a branch.")
    parser.add_argument("--allow", nargs="+", default=[], metavar="FOLDER", help="folders or files this job may change")
    parser.add_argument("--base", help="what to compare with (default: the main version)")
    parser.add_argument("--pr", type=int, metavar="NUMBER", help="only check that this pull request was signed off and is on the board")
    args = parser.parse_args()
    top = git(Path.cwd(), "rev-parse", "--show-toplevel").strip()
    if not top:
        sys.exit("This isn't inside a Git project.")
    root = Path(top).resolve()
    if args.pr:
        text, head, branch, own_text, target = pull_request(root, args.pr)
        git(root, "fetch", "--quiet", "origin")
        git(root, "fetch", "--quiet", "origin", f"refs/pull/{args.pr}/head")
        found = signed_off(text, head) + green(root, args.pr, head) + nothing_private(root, head, own_text) + on_board(root, branch, gate=True)
        found += progress(root, head, f"origin/{target}")
        for kind, text in found:
            print(f"{kind}  {text}")
        failed = any(kind == "FAIL" for kind, _ in found)
        print(f"{'FAIL' if failed else 'PASS'}  pull request {args.pr}")
        sys.exit(1 if failed else 0)
    found, changed = check(root, args.base or main_branch(root), args.allow)
    branch = git(root, "branch", "--show-current").strip()
    if branch and branch not in ("main", "master"):
        found += on_board(root, branch)
    for kind, text in sorted(found):
        print(f"{kind}  {text}")
    failed = any(kind == "FAIL" for kind, _ in found)
    commit = git(root, "rev-parse", "--short", "HEAD").strip()
    print(f"{'FAIL' if failed else 'PASS'}  commit {commit}, {len(changed)} files changed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
