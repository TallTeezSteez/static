#!/usr/bin/env python3
"""Read and update the app's board: one GitHub issue that says where the app is right now.

    .team/run.cmd board.py                  show it, with a list of anything that looks out of date

One line each, safe while other threads update too. NAME is your thread's name:
    --take JOB --by NAME                   start a job. It also needs --branch, --stands and --next
    --take JOB --by NAME --from "THEIRS"   pick up a job another chat left, naming that chat
    --update JOB --by NAME --stands "..." --next "..."
    --done JOB --by NAME --where "#12"     check it off: moves it from Doing now to Done
    --ask "question" --by NAME             something only the owner can answer
    --answered "words from it" --by NAME   check that question off
    --goal "words from it" --by NAME       check off a step of the goal
    --note JOB "what you finished"         helpers: report on the job's own issue

The board and the jobs' own issues live in the app's own repo, so they can be public. It finds its page by the app's name.
More than one app in this repo? Add --app NAME.
For anything else: --edit FILE copies the board to a file outside the app, --save FILE --by NAME puts it back.
Saving stops if someone else changed the board after you copied it. --new makes the board, once per app.
How to keep it is in .team/board.md.
"""
import argparse
import difflib
import functools
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import NamedTuple
from urllib.parse import quote

sys.dont_write_bytecode = True
import privacy  # noqa: E402
from cleanup import git  # noqa: E402
from precheck import SECRET  # noqa: E402

COLUMNS = ["Job", "Where it stands", "Next step", "Branch", "Thread"]


class Page(NamedTuple):
    """An issue that threads keep current together. The first table is the one whose rows have an owner or a name."""
    title: str
    opening: str
    script: str
    parts: tuple
    tables: dict  # part: its columns, or None for any
    fill: str


BOARD = Page("BOARD |", "Start here: goal, doing now, next, done", "board.py",
             ("Goal", "Waiting on the owner", "Doing now", "Next", "Done", "Watch out"), {"Doing now": COLUMNS, "Done": None},
             "--edit and --save")
PAGE = BOARD  # directions.py puts its own page here
APP = None  # --app puts a name here, for a repo that holds more than one
LIMIT = 12_000
LONGEST = 400
QUIET = 12  # hours without a commit before a job gets a second look
STAMP = re.compile(r"^Last updated:.*$", re.M)
GUIDE = Path(__file__).resolve().with_name("board.md")


def settings(root):
    """What .team/app.json says: the apps in this repo, for a repo that holds more than one."""
    path = root / ".team/app.json"
    try:
        found = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
        if not isinstance(found, dict) or not all(isinstance(name, str) and name.strip() for name in found.get("apps", [])):
            raise ValueError
        return found
    except ValueError:
        sys.exit(".team/app.json is broken. It looks like: {\"apps\": []}")


@functools.lru_cache
def origin(root):
    """(account, repo) of this app on GitHub, or (None, None)."""
    found = re.search(r"github\.com[:/]([\w.-]+)/([\w.-]+?)(?:\.git)?/?$", git(root, "remote", "get-url", "origin").strip())
    return found.groups() if found else (None, None)


def apps(root):
    """The apps in this repo. Most repos hold one, named after the repo."""
    return [key(name) for name in settings(root).get("apps", [])] or [key(origin(root)[1] or root.name)]


def whose(root):
    """The name in the page's title: kitchen, or house/meals for an app that shares a repo. So two repos never share a page."""
    repo, name = key(origin(root)[1] or root.name), app(root)
    return name if name == repo else f"{repo}/{name}"


def app(root):
    known = apps(root)
    if APP and key(APP) not in known:
        sys.exit(f"There is no app called {APP} here. This repo has: {', '.join(known)}. The list is in .team/app.json")
    if not APP and len(known) > 1:
        sys.exit(f"This repo holds {', '.join(known)}. Add --app with the one you mean.")
    return key(APP) if APP else known[0]


def own(root):
    """What gh needs to work on the app's own repo, whatever GH_REPO said before."""
    account, repo = origin(root)
    left = {name: value for name, value in os.environ.items() if name != "GH_REPO"}
    return {**left, "GH_REPO": f"{account}/{repo}"} if account else left


def gh(root, *args, text=None):
    """Everything lives in the app's own repo. That may be public, so an issue with something private in it is never sent."""
    if args[0] == "issue":
        if not origin(root)[0]:
            sys.exit("This app isn't on GitHub yet, so it can't have a board")
        if text and args[1] in ("create", "edit", "comment"):
            search = privacy.matcher(privacy.words())
            for number, line in enumerate(text.splitlines(), 1):
                kind = privacy.wrong(line, search)
                if kind:
                    sys.exit(f"Nothing was written: line {number} has {kind}. The board can be public. Take it out and try again.")
    try:
        run = subprocess.run(["gh", *args], cwd=root, input=text, capture_output=True, text=True, encoding="utf-8",
                             errors="replace", timeout=60, env=own(root))
    except (OSError, subprocess.TimeoutExpired) as problem:
        sys.exit(f"GitHub didn't answer: {problem}")
    if run.returncode:
        sys.exit(f"GitHub said no: {run.stderr.strip()}")
    return run.stdout


def ask_gh(root, *args):
    """GitHub's answer to a call that ends with the fields it asks for. Stops if any of them is missing."""
    answer, fields = gh(root, *args), args[-1].split(",")
    try:
        data = json.loads(answer)
        if not isinstance(data, list if "list" in args else dict):
            raise TypeError
        for item in data if isinstance(data, list) else [data]:
            [item[field] for field in fields]
        return data
    except (ValueError, TypeError, KeyError):
        sys.exit("GitHub's answer was cut short. Try again in a minute.")


def tidy(text):
    return text.lstrip("\ufeff").replace("\r\n", "\n").strip() + "\n"


def numbers(root):
    """The open issues that are this app's board. It should be one."""
    listed = ask_gh(root, "issue", "list", "--state", "open", "--limit", "1000", "--json", "number,title")
    start = key(f"{PAGE.title} {whose(root)}")
    return sorted(issue["number"] for issue in listed if key(issue["title"]) == start or key(issue["title"]).startswith(start + " | "))


def find(root):
    """The open board issue as {number, title, url, body}, or None."""
    boards = numbers(root)
    if len(boards) > 1:
        sys.exit(f"There is more than one board: {', '.join(f'#{n}' for n in boards)}. Keep one and close the rest.")
    if not boards:
        return None
    board = ask_gh(root, "issue", "view", str(boards[0]), "--json", "number,title,url,body")
    board["body"] = tidy(board["body"])
    return board


def need(root):
    return find(root) or sys.exit(f"{app(root)} has no such page yet. Make it with: .team/run.cmd {PAGE.script} --new")


# Reading the page

def heads(text, name):
    """(line number, heading) for each time this part starts. Where ours says "the owner", a page may use a name instead."""
    pattern = re.escape(f"## {name}").replace(re.escape("the owner"), r"(?:the owner|[^\W\d_]+)")
    return [(i, line.rstrip()[3:]) for i, line in enumerate(text.split("\n")) if line.startswith("## ") and re.fullmatch(pattern, line.rstrip())]


def twice(text, name):
    """What to say when a part is there more than once, or ''. No list of names here, so any one word could be the owner."""
    found = [f"'## {heading}'" for _, heading in heads(text, name)]
    return (f"These could all be the '{name}' part: {', '.join(found)}. The page needs exactly one. "
            "Put them together, or use other words for a part about something else") if len(found) > 1 else ""


def span(text, name):
    """Where a part's lines start and end in text.split('\\n')."""
    lines = text.split("\n")
    found = heads(text, name)
    if len(found) != 1:
        sys.exit(twice(text, name) or f"The page has no '## {name}' part")
    start = found[0][0] + 1
    end = next((i for i in range(start, len(lines)) if lines[i].startswith("## ") or lines[i].rstrip() == "---"), len(lines))
    return lines, start, end


def cells(line):
    return [cell.strip() for cell in re.split(r"(?<!\\)\|", re.sub(r"^\||(?<!\\)\|$", "", line.strip()))]


def table(text, name):
    """(line number, cells) for each row of a part's table, without its heading."""
    lines, start, end = span(text, name)
    rows = [(i, cells(lines[i])) for i in range(start, end) if lines[i].strip().startswith("|")]
    return rows[2:] if len(rows) >= 2 else []


def branch_of(row):
    return row[3].strip("`") if len(row) == len(COLUMNS) else ""


def key(name):
    return " ".join(name.replace("*", "").replace("`", "").casefold().split())


def same(one, other):
    """The same thread name, whatever dots and dashes a shell made of it."""
    words = [re.findall(r"[^\W_]+", name.casefold()) for name in (one, other)]
    return words[0] == words[1] if any(words) else key(one) == key(other)


ISSUE = re.compile(r"(?<![\w/-])#\d+")  # in this repo. One in another repo is written other-repo#12
REFS = r"(?:(?:pr |pull request |pull )?#\d+(?:,? and |, ?| & ?)?)+"


def own_issues(title):
    """The job's own issue numbers: the ones in brackets with nothing else, like (#12) or (#12, PR #15), without the PRs.

    Any other number is only mentioned. The wording around it is never used to guess."""
    found = re.search(rf"\({REFS}\)", key(title))
    return re.findall(r"(?<!pr )(?<!pull request )(?<!pull )#(\d+)", found.group()) if found else []


def names(title):
    """Everything that means exactly this job: its number, and its name with or without the number and the brackets."""
    title = key(title)
    number = re.match(r"\d+(?= |$)", title)
    plain = title[number.end():].strip() if number else title
    short = re.sub(rf" ?\({REFS}\)", "", plain)
    found = {title, plain, short} | ({number.group(), f"{number.group()} {short}".strip()} if number else set())
    return {name for name in found if name and not ISSUE.fullmatch(name)}


def job(text, name):
    """The one job in Doing now that this name means exactly, as (line number, cells), or None."""
    want = key(name)
    if not want:
        sys.exit("Name the job")
    hits = [(i, row) for i, row in table(text, "Doing now") if len(row) == len(COLUMNS)
            and (want[1:] in own_issues(row[0]) if ISSUE.fullmatch(want) else want in names(row[0]) | {key(branch_of(row))})]
    if len(hits) > 1:
        sys.exit(f"'{name}' could mean: {'; '.join(r[1][0] for r in hits)}. Use more of its name.")
    return hits[0] if hits else None


def must_have(text, name):
    found = job(text, name)
    if not found:
        listed = "; ".join(row[0] for _, row in table(text, "Doing now")) or "nothing"
        sys.exit(f"'{name}' isn't under Doing now. Use a job's number or its exact name. That has: {listed}")
    return found


def problems(text):
    """Why this text can't be the board. An empty list means it's fine."""
    found = [f"The part called '## {part}' is missing" for part in PAGE.parts if not heads(text, part)]
    found += [twice(text, part) for part in PAGE.parts if twice(text, part)]
    if not STAMP.search(text):
        found.append("The 'Last updated:' line is missing")
    size = len(CHATS.sub("", STAMP.sub("", text)))
    if size > LIMIT:
        found.append(f"It's {size:,} characters, over {LIMIT:,}. Move details to each job's own issue")
    if SECRET.search(text):
        found.append("It looks like it holds a key or password")
    if re.search(r"^\s*(?:```|~~~)|<[a-z/!]|^(?: {4}|\t)\s*\|", re.sub(r"(?<!`)`[^`\n]+`(?!`)", "", text), re.M | re.I):
        found.append("Code blocks, HTML tags and indented tables would hide rows on GitHub. Take them out")
    if found:
        return found
    for part, columns in PAGE.tables.items():
        lines, start, end = span(text, part)
        bars = [line.strip() for line in lines[start:end] if line.strip().startswith("|")]
        columns = columns and [heads(text, part)[0][1] if column == part else column for column in columns]  # with the same name
        if columns and (not bars or cells(bars[0]) != columns):
            found.append(f"The {part} table needs these columns: {', '.join(columns)}")
        if len(bars) < 2 or not re.fullmatch(r"\|(\s*:?-+:?\s*\|)+", bars[1]):
            found.append(f"The {part} table lost its heading or the |---| line under it")
        rows = [i for i in range(start, end) if lines[i].strip().startswith("|")]
        if rows and rows[-1] - rows[0] >= len(rows):
            found.append(f"The {part} table has a line in between its rows. GitHub stops the table there. Take it out")
    lines, start, end = span(text, "Next") if "Next" in PAGE.parts else ([], 0, 0)
    for line in lines[start:end]:
        if line.strip() and not re.match(r"\d+\. \S", line):
            found.append(f"Every job under Next is one line that starts with a number, like '1. Sails.' This one doesn't: {line.strip()[:60]}")
    if found:
        return found
    seen, names = set(), set()
    part, columns = next(iter(PAGE.tables.items()))
    for _, row in table(text, part):
        branch = branch_of(row) if columns is COLUMNS else ""
        if key(row[0]) in names:
            found.append(f"Two rows are called {row[0]}. One {columns[0].lower()}, one row")
        names.add(key(row[0]))
        if len(row) != len(columns):
            found.append(f"This row doesn't have {len(columns)} cells: {' | '.join(row)[:60]}")
        elif branch and branch in seen:
            found.append(f"Two jobs are on the branch {branch}. One job, one branch")
        seen.add(branch)
    return found


def stale(root, text):
    """What the board doesn't say, compared with the real pull requests."""
    pulls = ask_gh(root, "pr", "list", "--state", "all", "--limit", "200", "--json", "number,headRefName,state")
    open_, merged = ({p["headRefName"]: p["number"] for p in reversed(pulls) if p["state"] == state} for state in ("OPEN", "MERGED"))
    rows = {branch_of(row): row[0] for _, row in table(text, "Doing now")}
    found = [f"{name}: pull request #{merged[branch]} is merged. Finished? Check it off with --done"
             for branch, name in rows.items() if branch in merged and branch not in open_]
    return found + [f"Pull request #{number} on {branch} isn't under Doing now. Add it with --take"
                    for branch, number in open_.items() if branch not in rows]


def quiet(root, text):
    """Jobs whose branch has had no new commit for a while: someone may have stopped halfway."""
    rows = [(branch_of(row), row) for _, row in table(text, "Doing now")]
    rows = [(branch, row) for branch, row in rows if re.fullmatch(r"[\w./-]+", branch) and not row[1].casefold().startswith("in preview")]
    if not rows:
        return []
    asked = " ".join(f'b{i}: object(expression: {json.dumps(branch)}) {{ ... on Commit {{ committedDate }} }}'
                     for i, (branch, _) in enumerate(rows))
    query = f"query($owner: String!, $repo: String!) {{ repository(owner: $owner, name: $repo) {{ {asked} }} }}"
    try:
        answer = json.loads(gh(root, "api", "graphql", "-F", "owner={owner}", "-F", "repo={repo}", "-f", f"query={query}"))
        dates = answer["data"]["repository"]
        found = []
        for i, (_, row) in enumerate(rows):
            if dates[f"b{i}"]:
                when = datetime.fromisoformat(dates[f"b{i}"]["committedDate"].replace("Z", "+00:00"))
                hours = (datetime.now().astimezone() - when).total_seconds() / 3600
                if hours >= QUIET:
                    found.append(f"{row[0]}: no new commit for {hours:.0f} hours, by {row[4]}. If it isn't waiting for anything, "
                                 f"look up that thread. Stopped? Finish the job: --take it, with --from \"{row[4]}\"")
        return found
    except (SystemExit, ValueError, KeyError, TypeError):  # only a hint, so the board still shows without it
        return []


# Writing it back

HISTORY = """query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) { issue(number: $number) { userContentEdits(first: 20) { nodes { diff } } } } }"""


def page_before(root, number, mine, live):
    """The page our save replaced, from GitHub's own history. It shows a save that landed while ours was on its way.

    None if the history can't be read or has no such save since the page called live."""
    for wait in (0, 1, 2, 4):
        time.sleep(wait)
        try:
            answer = json.loads(gh(root, "api", "graphql", "-F", "owner={owner}", "-F", "repo={repo}", "-F", f"number={number}",
                                   "-f", f"query={HISTORY}"))
            pages = [tidy(node["diff"] or "") for node in answer["data"]["repository"]["issue"]["userContentEdits"]["nodes"]]
        except (SystemExit, ValueError, KeyError, TypeError):
            continue
        since = pages[:pages.index(live)] if live in pages else pages[:-1]
        if mine in since:
            return pages[pages.index(mine) + 1]
    return None


def signed(text, by):
    stamp = f"Last updated: {datetime.now().astimezone():%Y-%m-%d %H:%M:%S %z} by {' '.join(by.split())}"
    return STAMP.sub(lambda _: stamp, tidy(text), count=1)


CHATS = re.compile(r"^Chats:.*\n?", re.M)
THREAD = r"https://app\.t3\.codes/threads/[\w%.-]+/[\w%.-]+"


def chat_link():
    chat = os.environ.get("T3CODE_THREAD_ID", "").strip()
    home = Path(os.environ.get("T3CODE_HOME") or Path.home() / ".t3")
    try:
        pc = (home / "userdata" / "environment-id").read_text(encoding="utf-8").strip()
    except (OSError, ValueError):
        return ""
    return f"https://app.t3.codes/threads/{quote(pc, safe='')}/{quote(chat, safe='')}" if pc and chat else ""


def with_chat(root, text, by):
    """Rebuild from active rows only. Never publish chat identifiers on unknown or public repos."""
    if not CHATS.search(text) and not os.environ.get("T3CODE_THREAD_ID"):
        return text
    link = chat_link()
    old = dict(re.findall(rf"\[([^\]]+)\]\(({THREAD})\)", "".join(CHATS.findall(text))))
    clean = re.sub(r"\n{3,}", "\n\n", CHATS.sub("", text))
    if not (old or link):
        return clean
    try:
        if not origin(root)[0] or ask_gh(root, "repo", "view", "--json", "visibility")["visibility"] != "PRIVATE":
            return clean
    except SystemExit:
        return clean
    names = dict.fromkeys(row[4] for _, row in table(clean, "Doing now") if len(row) == len(COLUMNS))
    links = []
    for name in names:
        url = link if link and same(name, by) else old.get(name)
        if url and not re.search(r"[\[\]\\|]", name):
            links.append(f"[{name}]({url})")
    if not links:
        return clean
    return STAMP.sub(lambda m: m.group() + "\n\nChats: " + " · ".join(links), clean, count=1)


def ready(root, text, by):
    """The page with its new stamp, or a stop that says why it can't be the board. Nothing is written yet."""
    if PAGE is BOARD and len(heads(text, "Doing now")) == 1:
        if re.search(THREAD, CHATS.sub("", text)):
            sys.exit("Leave T3 links to the automatic Chats line.")
        text = with_chat(root, text, by)
    text = signed(text, by)
    wrong = problems(text)
    if wrong:
        sys.exit("Not saved:\n" + "\n".join(f"  {line}" for line in wrong))
    return text


def put(root, live, mine, theirs=None):
    """Save over the page called live. Returns (what we saved or None, the page we should have started from or None).

    theirs is another thread's change, as (before, after), that our last save covered. If anything goes wrong, name it."""
    try:
        board = need(root)
        if board["body"] != live:
            return None, board["body"]
        if mine == live:
            print("The board already says that.")
            return mine, None
        failed = None
        try:
            gh(root, "issue", "edit", str(board["number"]), "--body-file", "-", text=mine)
        except SystemExit as problem:  # it may have landed all the same
            failed = problem
        replaced = page_before(root, board["number"], mine, live)
        if replaced is None:
            sys.exit((f"{failed}\nYour change may not be saved" if failed else "Saved, but GitHub's history didn't answer")
                     + f", and another thread's save from the same moment could be missing. Open {board['url']}, click "
                     "'edited' at the top, look at the last few versions and put back anything that was lost.")
    except SystemExit as problem:
        if theirs:
            sys.exit(f"{problem}\n{missing(theirs)}")
        raise
    if replaced != live:
        return mine, replaced
    print(f"Saved. {board['url']}")
    return mine, None


def compare(old, new_, names):
    return "\n".join(difflib.unified_diff(old.splitlines(), new_.splitlines(), *names, "", "", 0, ""))


def missing(*changes):
    return "Look at the board now and put back any of these lines that are missing:\n" + \
        "\n".join(compare(old, new_, ("before", "their change")) for old, new_ in changes)


def clash(*changes):
    """Three saves at once can't be sorted out safely, so say exactly what each one changed."""
    sys.exit(f"Several threads saved at the same moment. {missing(*changes)}")


def give_back(root, base, live, theirs, by):
    """Our save, live, landed on top of theirs, which was made from base. Put theirs back."""
    restored = with_chat(root, theirs, "") if PAGE is BOARD else theirs
    saved, newer = put(root, live, signed(restored, f"{by}, putting back another thread's save"), (base, theirs))
    if newer is not None:
        clash((base, theirs), (live, newer))


def change(root, by, how, about=None):
    """Make one small change to the newest page. If another thread saved in between, make it again on top of theirs.

    about(text) is the part of the page this change is about. If theirs touched that part, stop instead, so nobody
    writes over news they haven't read."""
    base = live = text = need(root)["body"]
    seen = about(text) if about else None
    covered = False  # our save landed on theirs, which is now in text
    for _ in range(5):
        try:
            now = about(text) if about else None
            if now != seen:
                sys.exit("Not saved: another thread changed this while you were saving. Look at the board, then try again.\n"
                         f"It was:\n{seen or 'not there'}\nNow it is:\n{now or 'not there'}")
            page = ready(root, how(text), by)
        except SystemExit:  # every refusal comes from here, before anything is written
            if covered:  # theirs rules ours out, like a job or branch they just took
                give_back(root, base, live, text, by)
            raise
        saved, newer = put(root, live, page, (base, text) if covered else None)
        if newer is None:
            return
        if covered:
            clash((base, text), (live, newer))
        if saved:
            live, text, covered = saved, newer, True
        else:
            base = live = text = newer
    if covered:
        give_back(root, base, live, text, by)
    sys.exit("Not saved: other threads keep changing the board. Look at it, then try again in a minute.")


def cell(text):
    text = " ".join(text.split()).replace("|", "/")
    if not text:
        sys.exit("That can't be empty")
    if len(text) > LONGEST:
        sys.exit(f"Keep each part under {LONGEST} characters. Put the details on the job's own issue.")
    return text


def row_text(row):
    return "| " + " | ".join(row) + " |"


def mine_only(row, by):
    if not same(row[4], by):
        sys.exit(f"{row[0]} belongs to the thread '{row[4]}'. If it's still working, leave the job alone and tell the owner. "
                 f"If you're picking the job up: --take, with --from \"{row[4]}\"")


def waiting(text, name):
    """The lines of Next that are exactly this job, as (line number, line without its count)."""
    lines, start, end = span(text, "Next")
    hits = [(i, re.sub(r"^\d+\. ", "", lines[i])) for i in range(start, end) if re.match(r"\d+\. ", lines[i])]
    return [hit for hit in hits if key(name) in names(title_of(hit[1]))]


def alike(line, name):
    """Do this line of Next and this name share an issue number or the job's number, or does one start with the other?"""
    if set(re.findall(r"#\d+", line)) & set(re.findall(r"#\d+", name)):
        return True
    ours, theirs = names(name), names(title_of(line))
    return any(re.match(rf"{re.escape(a)}(?!\w)", b) or re.match(rf"{re.escape(b)}(?!\w)", a) for a in ours for b in theirs)


def title_of(line):
    """The job's name: everything up to the first full stop. The one in "Dr. Finn" doesn't count."""
    short = "".join(rf"(?<!\b{word})" for word in ("Dr", "Mr", "Mrs", "Ms", "vs"))
    return re.split(rf"{short}\.(?:\s|$)", line, maxsplit=1, flags=re.I)[0]


def twin(text, name):
    """Stop when a job that isn't in Next looks like one that's already being done, or is finished."""
    mine, number = names(name), re.match(r"\d+(?= |$)", key(name))
    for _, row in table(text, "Doing now"):
        if set(own_issues(name)) & set(own_issues(row[0])) or number and number.group() in names(row[0]):
            sys.exit(f"Doing now already has {row[0]}, by {row[4]}. If that's the job, use its name. "
                     "If it's another job, give yours a name without that number.")
    issues = {f"#{n}" for n in own_issues(name)}
    if re.search(r"\bpart \w+", key(name)):  # a next part can keep the job number, but needs a new issue
        if number:
            mine.discard(number.group())
    for _, row in table(text, "Done"):
        if len(row) > 2 and issues & {*ISSUE.findall(row[2]), *(f"#{n}" for n in own_issues(row[1]))}:
            sys.exit(f"Done already has {row[1]} ({row[2]}). Give the next part a new issue and name.")
        for title in re.split(r"[,;]\s*(?=\*\*\d)", row[1]) if len(row) > 1 else []:  # one row can hold several: **008** Oars, **007** Crab
            if mine & (names(title) | names(title_of(title))):
                sys.exit(f"Done already has {title}. Give the next part a new issue and name.")


def about_job(text, name):
    found = job(text, name)
    return row_text(found[1]) if found else "\n".join(line for _, line in waiting(text, name))


def fill(text, line, row, by, stands, following, branch):
    """The page with this row of Doing now changed. What isn't given stays."""
    lines = text.split("\n")
    lines[line] = row_text([row[0], cell(stands) if stands else row[1], cell(following) if following else row[2],
                            cell(branch) if branch else row[3], cell(by)])
    return "\n".join(lines)


def take(text, name, by, stands=None, following=None, branch=None, giver=None):
    found, queued = job(text, name), waiting(text, name)
    if found and queued:
        sys.exit(f"'{name}' is under way as {found[1][0]}, by {found[1][4]}, and also waiting in Next as "
                 f"{'; '.join(title_of(line) for _, line in queued)}. Use the whole name of the one you mean.")
    if found:
        line, row = found
        if giver is None or not same(row[4], giver):
            mine_only(row, by)
        return fill(text, line, row, by, stands, following, branch)
    if giver:
        sys.exit(f"'{name}' isn't under Doing now, so there's nothing to take over. To start it, leave out --from.")
    if not (stands and following and branch):
        sys.exit(f"'{name}' isn't under Doing now. To add it, also give --stands, --next and --branch.")
    lines, start, end = span(text, "Next")
    if len(queued) > 1:
        sys.exit(f"'{name}' could mean: {'; '.join(title_of(line) for _, line in queued)}. Use more of its name.")
    if not queued:  # it may still be there under another name, and only a reader can tell
        lines, start, end = span(text, "Next")
        close = [line for line in lines[start:end] if re.match(r"\d+\. ", line) and alike(re.sub(r"^\d+\. ", "", line), name)]
        if close:
            sys.exit("Next has:\n" + "\n".join(close) + f"\nIf one of these is {name}, use its number or exact name from there. "
                     "If it's another job, give yours a name that doesn't start the same and has none of these numbers.")
        twin(text, name)
        if re.fullmatch(r"#?\d+", key(name)):
            sys.exit(f"{name} isn't on the board yet. Start it with its name too, like \"Sails ({name})\".")
    title = cell(name)
    if queued:  # it isn't waiting in Next any more, and keeps its whole name with the number and the issue
        whole = queued[0][1]
        title = cell(title_of(whole))
        rest = whole[len(title_of(whole)) + 1:].strip()
        if rest and re.search(r"\b(?:St|Mt|No|Jr|Sr)$", title, re.I) or own_issues(rest) and not own_issues(title):
            sys.exit(f"Is the name of this job only '{title}', or does it go on? Next has: {whole}\n"
                     "Make that clear there first, with --edit and --save: write short words out, like Street. Put the job's own issue in "
                     "brackets before the first full stop, and another job's issue without brackets. Then take it.")
        if rest:
            following = f"{following.rstrip('. ')}. Next said: {rest}"
        del lines[queued[0][0]]
        numbered = [i for i in range(start, end - 1) if re.match(r"\d+\. ", lines[i])]
        for count, i in enumerate(numbered, 1):
            lines[i] = re.sub(r"^\d+", str(count), lines[i])
    lines, start, end = span("\n".join(lines), "Doing now")
    last = max((i for i in range(start, end) if lines[i].strip().startswith("|")), default=None)
    if last is None:
        sys.exit("The Doing now table is missing")
    lines.insert(last + 1, row_text([title, cell(stands), cell(following), cell(branch), cell(by)]))
    return "\n".join(lines)


def update(text, name, by, stands=None, following=None, branch=None):
    if not (stands or following or branch):
        sys.exit("Say what changed with --stands, --next or --branch")
    line, row = must_have(text, name)
    mine_only(row, by)
    return fill(text, line, row, row[4], stands, following, branch)


def done(text, name, by, where, what=None):
    line, row = must_have(text, name)
    mine_only(row, by)
    lines = text.split("\n")
    del lines[line]
    lines, start, end = span("\n".join(lines), "Done")
    top = [i for i in range(start, end) if lines[i].strip().startswith("|")]
    if len(top) < 2:
        sys.exit("The Done table is missing")
    lines.insert(top[1] + 1, row_text([f"{datetime.now():%Y-%m-%d}", cell(what) if what else row[0], cell(where)]))
    return "\n".join(lines)


def ask(text, question):
    lines, start, end = span(text, "Waiting on the owner")
    boxes = [i for i in range(start, end) if lines[i].startswith("- [")]
    if len(boxes) == 1 and key(lines[boxes[0]]) == "- [ ] nothing yet.":
        del lines[boxes[0]]
        boxes = []
        end -= 1
    if any(key(lines[i]) == key(f"- [ ] {cell(question)}") for i in boxes):
        sys.exit("That question is already under Waiting on the owner.")
    lines.insert(boxes[-1] + 1 if boxes else start + 1, f"- [ ] {cell(question)}")
    return "\n".join(lines)


def box(text, part, words):
    """The one unchecked line in this part that has these words."""
    lines, start, end = span(text, part)
    hits = [i for i in range(start, end) if lines[i].startswith("- [ ]") and key(words) and key(words) in key(lines[i])]
    if len(hits) != 1:
        sys.exit(f"{len(hits)} unchecked lines under {part} have '{words}'. It has to be exactly one.")
    return lines, hits[0]


def about_box(text, part, words):
    lines, line = box(text, part, words)
    return lines[line]


def answered(text, words):
    lines, line = box(text, "Waiting on the owner", words)
    del lines[line]
    _, start, end = span("\n".join(lines), "Waiting on the owner")
    if not any(entry.startswith("- [") for entry in lines[start:end]):
        lines.insert(line, "- [ ] Nothing yet.")
    return "\n".join(lines)


def goal(text, words):
    lines, line = box(text, "Goal", words)
    lines[line] = lines[line].replace("- [ ]", "- [x]", 1)
    return "\n".join(lines)


def note(root, name, what):
    _, row = must_have(need(root)["body"], name)
    issues = own_issues(row[0])
    issues = [number for number in issues if key(name) == f"#{number}"] or issues
    if len(issues) != 1:
        sys.exit(f"{row[0]} has {len(issues) or 'no'} issue numbers in brackets. "
                 + ("Use the right one, like --note \"#12\"." if issues else "Give your report to the Lead."))
    if SECRET.search(what):
        sys.exit("That looks like it holds a key or password")
    print(gh(root, "issue", "comment", issues[0], "--body-file", "-", text=what.strip() + "\n").strip())


# The whole page at once

def outside(root, path):
    path = path.resolve()
    if path.is_relative_to(root.resolve()):
        sys.exit("Put the working copy outside the app's folder, so it never ends up in a branch.")
    return path


def start_of(path):
    return path.with_name(path.name + ".start")


def edit(root, path):
    path = outside(root, path)
    board = need(root)
    if path.is_file():
        there, start = tidy(path.read_text(encoding="utf-8-sig", errors="replace")), start_of(path)
        if not start.is_file() or there != tidy(start.read_text(encoding="utf-8")):
            sys.exit(f"{path} already exists, and may have changes that aren't saved yet. Give --edit a new file name.")
    elif start_of(path).exists() and tidy(start_of(path).read_text(encoding="utf-8", errors="replace")) != board["body"]:
        sys.exit(f"{start_of(path)} already exists. Give --edit a new file name.")
    path.parent.mkdir(parents=True, exist_ok=True)
    for target in (path, start_of(path)):
        target.write_bytes(board["body"].encode("utf-8"))
    print(f"Copied board #{board['number']} to {path}. Change only your own rows, then use --save.")


def check_edits(root, before, mine):
    """Apply the same rules to manual edits, leaving unrelated older rows alone."""
    old, new = ([row for _, row in table(page, "Doing now")] for page in (before, mine))
    def queue(page):
        lines, start, end = span(page, "Next")
        return [re.sub(r"^\d+\. ", "", line) for line in lines[start:end] if line.strip()]

    earlier, waiting = queue(before), queue(mine)
    branches = {branch_of(row) for row in new if branch_of(row)}
    active = {n for title in [r[0] for r in new] + [title_of(line) for line in waiting] for n in own_issues(title)}
    for row in old:
        if len(row) != len(COLUMNS) or row in new:
            continue
        if branch_of(row) not in branches and not active.intersection(own_issues(row[0])):
            sys.exit("Keep unfinished work on the board with --update or move its issue to Next. Use --done only for finished jobs.")
    seen = set()

    def check(title, changed):
        if changed:
            job_issue(root, title)
        for number in own_issues(title):
            if number in seen:
                sys.exit(f"Two jobs use #{number}. Each needs its own issue.")
            seen.add(number)

    for row in new:
        check(row[0], row not in old)
    for line in waiting:
        check(title_of(line), line not in earlier)
    was, a, b = span(before, "Waiting on the owner")
    lines, start, end = span(mine, "Waiting on the owner")
    for line in lines[start:end]:
        if line.strip() and line != "- [ ] Nothing yet." and line not in was[a:b]:
            if not line.startswith("- [ ] "):
                sys.exit("Start each question with '- [ ] '.")
            question(line[6:])


def save(root, path, by):
    path = outside(root, path)
    if not path.is_file() or not start_of(path).is_file():
        sys.exit("Copy the board first with --edit, then change that file.")
    draft = path.read_bytes()
    before, mine = tidy(start_of(path).read_text(encoding="utf-8")), tidy(draft.decode("utf-8-sig"))
    if mine == before:
        print("Nothing changed, so nothing was saved.")
        return
    mine = ready(root, mine, by)
    kept = [row for _, row in table(mine, "Doing now")]
    for _, row in table(before, "Doing now"):
        if len(row) == len(COLUMNS) and not same(row[4], by) and row not in kept:
            mine_only(row, by)
    if PAGE is BOARD:
        check_edits(root, before, mine)
    saved, newer = put(root, before, mine)
    if newer is not None:
        if saved:  # it landed on top of theirs, so theirs goes back
            give_back(root, before, saved, newer, by)
        sys.exit("Not saved: someone changed the board after you copied it. Copy it to a new file with --edit and redo "
                 "your rows there.\n" + compare(before, newer, ("when you copied it", "now")))
    start_of(path).unlink()  # so it can't be saved twice. The draft itself stays: someone may still be writing in it
    if path.read_bytes() != draft:
        sys.exit(f"{path} was changed during the save. What you added since isn't on the board: "
                 "make a new copy with --edit and put it in there.")
    print("That copy is used up. For another change, make a new one with --edit and a new file name.")


def template():
    return re.search(r"^```markdown\n(.*?)^```", GUIDE.with_name(PAGE.script.replace(".py", ".md")).read_text(encoding="utf-8"), re.M | re.S).group(1)


def new(root):
    board = find(root)
    if board:
        if PAGE is BOARD:
            gh(root, "issue", "pin", str(board["number"]))
        sys.exit(f"This app already has one: {board['url']}")
    title = f"{PAGE.title} {whose(root)}"
    body = template().replace("1. The next job.", "") if PAGE is BOARD else template()
    url = gh(root, "issue", "create", "--title", title if PAGE is BOARD else f"{title} | {PAGE.opening}",
             "--body-file", "-", text=body).strip()
    mine, first = int(url.rsplit("/", 1)[-1]), min(numbers(root), default=0)
    if first and first < mine:  # another thread made one at the same moment, so ours goes
        gh(root, "issue", "close", str(mine))
        sys.exit(f"Another thread just made one, #{first}. Use that one. The extra one is closed.")
    print(f"Made {url}")
    if PAGE is BOARD:
        gh(root, "issue", "pin", str(mine))
    print(f"Now fill it in with {PAGE.fill}.")


def show(root):
    board = need(root)
    print(f"{board['title']}\n{board['url']}\n\n{board['body']}")
    old = stale(root, board["body"]) + (quiet(root, board["body"]) if PAGE is BOARD else [])
    if old:
        print("LOOKS OUT OF DATE. Fix what belongs to your job, and tell the owner about the rest:")
        print("\n".join(f"  {line}" for line in old))


def job_issue(root, title, finishing=False):
    """Only a real job issue in this repo. A PR shares the same numbering."""
    numbers = own_issues(title)
    if len(numbers) != 1:
        sys.exit("Give the job one issue of its own, like Schedule (#12). For an older row, add it with --edit and --save.")
    number = numbers[0]
    issue = json.loads(gh(root, "api", f"repos/{{owner}}/{{repo}}/issues/{number}"))
    if "pull_request" in issue or issue["title"].startswith(("BOARD |", "DIRECTIONS |")):
        sys.exit(f"#{number} isn't a job issue.")
    if issue["state"] != "open":
        if finishing and issue.get("state_reason") == "completed":
            return None
        sys.exit(f"#{number} isn't open.")
    return number


def finish(root, name, by, where, what=None):
    close = None

    def move(text):
        nonlocal close
        result = done(text, name, by, where, what)
        close = job_issue(root, must_have(text, name)[1][0], finishing=True)
        return result

    try:
        change(root, by, move, lambda text: about_job(text, name))
    except SystemExit as error:
        if close:
            sys.exit(f"{error}\nCheck the board. If this job reached Done, close #{close} as completed.")
        raise
    if close:
        try:
            gh(root, "issue", "close", close, "--reason", "completed")
        except SystemExit as error:
            sys.exit(f"The board is updated. Close #{close} as completed now. {error}")


def question(line):
    match = re.fullmatch(r"[^?\n]+\? [^?\n]+ Answers: ([^?\n]+)", line.strip())
    answers = match[1].split(" / ") if match else []
    if not 2 <= len(answers) <= 4 or not all(a.strip() for a in answers):
        sys.exit("Use one line: Question? Why it matters. Answers: A / B (two to four choices).")
    return line


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    what = parser.add_mutually_exclusive_group()
    for flag in ("take", "update", "done"):
        what.add_argument(f"--{flag}", metavar="JOB")
    what.add_argument("--ask", metavar="QUESTION")
    what.add_argument("--answered", metavar="WORDS")
    what.add_argument("--goal", metavar="WORDS")
    what.add_argument("--note", nargs=2, metavar=("JOB", "TEXT"))
    what.add_argument("--edit", type=Path, metavar="FILE")
    what.add_argument("--save", type=Path, metavar="FILE")
    what.add_argument("--new", action="store_true")
    parser.add_argument("--app", metavar="NAME", help="which app, when this repo holds more than one")
    parser.add_argument("--by", metavar="NAME", help="your thread's name")
    parser.add_argument("--from", dest="giver", metavar="NAME", help="with --take: the thread you pick the job up from")
    parser.add_argument("--stands", metavar="TEXT", help="where the job stands now")
    parser.add_argument("--next", metavar="TEXT", help="the next step")
    parser.add_argument("--branch", metavar="NAME")
    parser.add_argument("--where", metavar="TEXT", help="the issue or pull request that shows it's done")
    parser.add_argument("--what", metavar="TEXT", help="for --done: what changed, in plain words")
    args = parser.parse_args()
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    top = git(Path.cwd(), "rev-parse", "--show-toplevel").strip()
    if not top:
        sys.exit("Run this inside the app's folder.")
    root, by = Path(top), (args.by or "").strip()
    global APP
    APP = args.app
    writes = any(value is not None for value in (args.take, args.update, args.done, args.ask, args.answered, args.goal, args.save))
    if writes and not by:
        parser.error("add --by with your thread's name")
    if len(by) > 100:
        parser.error("keep --by under 100 characters")
    if args.take is not None:
        def start(text):
            result = take(text, args.take, by, args.stands, args.next, args.branch, args.giver)
            job_issue(root, must_have(result, args.take)[1][0])
            return result
        change(root, by, start, lambda text: about_job(text, args.take))
    elif args.update is not None:
        change(root, by, lambda text: update(text, args.update, by, args.stands, args.next, args.branch),
               lambda text: about_job(text, args.update))
    elif args.done is not None:
        if not args.where:
            parser.error("--done needs --where, like \"#12\", so anyone can see the proof")
        finish(root, args.done, by, args.where, args.what)
    elif args.ask is not None:
        change(root, by, lambda text: ask(text, question(args.ask)))
    elif args.answered is not None:
        change(root, by, lambda text: answered(text, args.answered),
               lambda text: about_box(text, "Waiting on the owner", args.answered))
    elif args.goal is not None:
        change(root, by, lambda text: goal(text, args.goal), lambda text: about_box(text, "Goal", args.goal))
    elif args.note:
        note(root, *args.note)
    elif args.save:
        save(root, args.save, by)
    elif args.edit:
        edit(root, args.edit)
    elif args.new:
        new(root)
    else:
        show(root)


if __name__ == "__main__":
    main()
