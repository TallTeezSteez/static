#!/usr/bin/env python3
"""What the owner wants now, and what not to use any more: one GitHub issue per app, one row per part of it.

    .team/run.cmd directions.py                     show all of it
    .team/run.cmd directions.py buttons sign-in     show only the parts with these words

He gave a new direction? Put it here in the same turn, before you build it. NAME is your thread's name:
    --set PART --by NAME --want "what he wants now" --not "what it replaces" --where "#90"
    --add PART --by NAME --want "..."               a part that has no row yet. --not and --where are optional
--set stops when something written there before is in neither text, and shows it. Put back what still holds. Is the
rest really over? Run it again with --drop.
--new makes the page, once per app. How to use it is in .team/directions.md.
"""
import argparse
import re
import sys
from datetime import datetime
from pathlib import Path

sys.dont_write_bytecode = True
import board  # noqa: E402
from cleanup import git  # noqa: E402

PART = "What the owner wants now"
COLUMNS = ["Part", "What the owner wants now", "Don't use any more", "Said"]
PAGE = board.Page("DIRECTIONS |", "What the owner wants now, and what it replaced", "directions.py", (PART,), {PART: COLUMNS},
                  "--add, one part at a time")


def rows(text):
    return [(i, row) for i, row in board.table(text, PART) if len(row) == len(COLUMNS)]


def part(text, name):
    """The row with exactly this name, as (line number, cells), or None. Close is not enough: it could change the wrong one."""
    want = board.key(name)
    if not want:
        sys.exit("Name the part of the app")
    found = [row for row in rows(text) if board.key(row[1][0]) == want]
    if len(found) > 1:
        sys.exit(f"Two rows are called {found[0][1][0]}. Put them together on the page first.")
    return found[0] if found else None


def about(text, name):
    found = part(text, name)
    return board.row_text(found[1]) if found else ""


def said(where):
    return f"{datetime.now():%Y-%m-%d}" + (f", {board.cell(where)}" if where else "")


def decisions(*texts):
    """{decision to compare: as written}, one for each sentence, or part before a semicolon."""
    pieces = [piece.strip() for text in texts for piece in re.split(r"(?<=[.;!?])\s+", text)]
    return {" ".join(piece.casefold().split()).rstrip(".;!? "): piece for piece in pieces if piece.strip("-")}


def lost(row, want, replaced):
    """Every decision of the old row that isn't there, whole, in the new texts. "Keep blue" isn't in "Keep blueberry dye off"."""
    now = decisions(board.cell(want), board.cell(replaced))
    return [piece for known, piece in decisions(row[1], row[2]).items() if known not in now]


def set_(text, name, want, replaced, where=None, drop=False):
    """A new direction for a part that has one. What it replaces has to be named, so nobody goes back to it."""
    found = part(text, name)
    if not found:
        sys.exit(f"There is no row called '{name}'. The parts are: {'; '.join(row[0] for _, row in rows(text)) or 'none yet'}. "
                 "If it's really a new part, use --add.")
    line, row = found
    if not replaced:
        sys.exit(f"Say what not to use any more with --not. Keep what still holds from these.\nUntil now: {row[1]}\n"
                 f"Already dropped: {row[2]}")
    gone = [] if drop else lost(row, want, replaced)
    if gone:
        sys.exit("Nothing is saved yet. This is on the page now and would disappear:\n" + "\n".join(f"- {piece}" for piece in gone)
                 + "\nStill true? Put it in --want. Replaced? Put it in --not. Really over? Add --drop.")
    lines = text.split("\n")
    lines[line] = board.row_text([row[0], board.cell(want), board.cell(replaced), said(where)])
    return "\n".join(lines)


def add(text, name, want, replaced=None, where=None):
    found = part(text, name)
    if found:
        sys.exit(f"{found[1][0]} already has a row. Use --set to change it.\nNow: {found[1][1]}")
    lines, start, end = board.span(text, PART)
    last = max(i for i in range(start, end) if lines[i].strip().startswith("|"))
    lines.insert(last + 1, board.row_text([board.cell(name), board.cell(want), board.cell(replaced) if replaced else "-", said(where)]))
    return "\n".join(lines)


def show(root, words):
    page = board.need(root)
    if not words:
        print(f"{page['title']}\n{page['url']}\n\n{page['body']}")
        return
    wanted = re.compile("|".join(rf"\b{re.escape(board.key(word))}" for word in words))  # "hat" finds hats, not "that"
    hits = [row for _, row in rows(page["body"]) if wanted.search(board.key(" ".join(row)))]
    if not hits:
        sys.exit(f"Nothing about {' or '.join(words)}. The parts are: {'; '.join(row[0] for _, row in rows(page['body']))}")
    for row in hits:
        print(f"{row[0]}\n  Wants now: {row[1]}\n  Don't use: {row[2]}\n  Said: {row[3]}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("words", nargs="*", help="show only the parts with these words")
    what = parser.add_mutually_exclusive_group()
    what.add_argument("--set", metavar="PART")
    what.add_argument("--add", metavar="PART")
    what.add_argument("--new", action="store_true")
    parser.add_argument("--app", metavar="NAME", help="which app, when this repo holds more than one")
    parser.add_argument("--by", metavar="NAME", default="", help="your thread's name")
    parser.add_argument("--want", metavar="TEXT", help="what the owner wants now, close to his own words")
    parser.add_argument("--not", dest="replaced", metavar="TEXT", help="what not to use any more")
    parser.add_argument("--drop", action="store_true", help="with --set: yes, leave out what the new texts don't repeat")
    parser.add_argument("--where", metavar="TEXT", help="the issue or page with the details")
    args = parser.parse_args()
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    top = git(Path.cwd(), "rev-parse", "--show-toplevel").strip()
    if not top:
        sys.exit("Run this inside the app's folder.")
    root, by, name = Path(top), args.by.strip(), args.set if args.set is not None else args.add
    if name is not None and (not 0 < len(by) <= 100 or not args.want):
        parser.error("add --want, and --by with your thread's name")
    board.PAGE, board.APP = PAGE, args.app
    if any("|" in text for text in (name, args.want, args.replaced, args.where) if text):
        sys.exit("The page is a table, so it can't hold a |. Say it in words. Nothing is saved.")
    if name is not None:
        given = (name, args.want, args.replaced, args.where)
        board.change(root, by, lambda text: set_(text, *given, args.drop) if args.set is not None else add(text, *given),
                     lambda text: about(text, name))
    elif args.new:
        board.new(root)
    else:
        show(root, args.words)


if __name__ == "__main__":
    main()
