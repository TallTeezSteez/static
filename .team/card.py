"""Render a job card from JSON. --verify checks the builder's evidence against the checkout."""
import argparse
import json
import re
import sys
from pathlib import Path, PurePosixPath

sys.dont_write_bytecode = True
from cleanup import git  # noqa: E402
import precheck  # noqa: E402

TEMPLATE = {
    "role": "", "goal": "", "job": "none", "size": "medium", "branch": "", "base": "",
    "folders": [], "skills": [], "read": [], "reference": "none", "exclude": "", "known": "none",
    "checks": [{"expect": "", "result": "NOT TESTED", "proof": ""} for _ in range(3)],
    "commit": "",
}


def field(data, key):
    value = data.get(key) if isinstance(data, dict) else None
    if not isinstance(value, str) or not value.strip() or len(value.splitlines()) != 1:
        raise ValueError(f"Expected one line for {key}")
    return value.strip()


def skills():
    """The team's skills, and the app's own: their folders in the app-team repo or in an app."""
    team = Path(__file__).resolve().parent
    return {p.parent.name for spot in (team / "skills", team.parent / ".claude/skills", team.parent / ".agents/skills")
            for p in spot.glob("*/SKILL.md")}


def render(data):
    data = {"job": "none", "skills": [], **data} if isinstance(data, dict) else data  # cards made before these existed
    values = {k: field(data, k) for k, v in TEMPLATE.items() if isinstance(v, str) and k != "commit"}
    role = values["role"]
    if role not in {p.stem for p in Path(__file__).with_name("roles").glob("*.md")}:
        raise ValueError(f"Unknown role {role}")
    if values["size"] not in ("small", "medium", "large"):
        raise ValueError("Unknown size")
    if not re.fullmatch(r"[0-9a-f]{7,40}", values["base"]):
        raise ValueError("Use a commit hash for the base")
    for key in ("folders", "read"):
        items = data.get(key)
        if not isinstance(items, list) or not items or not all(
                isinstance(s, str) and s.strip() == s and s and len(s.splitlines()) == 1 for s in items):
            raise ValueError(f"List the {key} entries")
    for name in data["folders"]:
        if (name.startswith(("/", "-")) or ":" in name or "\\" in name or ".." in name.split("/")
                or str(PurePosixPath(name)) != name or name == "."):
            raise ValueError(f"Use a project-relative path with forward slashes: {name}")
    names = data["skills"]
    if not isinstance(names, list) or not all(isinstance(name, str) for name in names) or not set(names) <= skills():
        raise ValueError(f"List skills by name, from: {', '.join(sorted(skills()))}")
    checks = data.get("checks")
    if not isinstance(checks, list) or not 3 <= len(checks) <= 6:
        raise ValueError("Give 3 to 6 checks")
    goals = [field(item, "expect") for item in checks]
    if len(set(goals)) != len(goals):
        raise ValueError("Give distinct checks")
    lines = [f"Follow .team/roles/{role}.md and .team/rules.md.",
             "GOAL: {goal}", "JOB: {job}", "SIZE: {size}", "BRANCH: {branch}, from {base}"]
    lines = [line.format(**values) for line in lines]
    lines += ["FOLDERS: " + ", ".join(data["folders"]), "SKILLS: " + (", ".join(names) or "none"),
              "READ: " + ", ".join(data["read"]), "REFERENCE: " + values["reference"], "DONE WHEN:"]
    lines += [f"{i}. {goal}" for i, goal in enumerate(goals, 1)]
    lines += ["NOT IN THIS JOB: " + values["exclude"], "ALREADY KNOWN: " + values["known"]]
    card = "\n".join(lines)
    if len(card.split()) > 250:
        raise ValueError("Shorten the card to 250 words")
    return card


def verify(root, data):
    """Called only after render validated the card. People still inspect the evidence."""
    if git(root, "branch", "--show-current").strip() != data["branch"]:
        raise ValueError("Wrong branch for this card")
    head = git(root, "rev-parse", "HEAD").strip()
    if not head or head != data.get("commit"):
        raise ValueError("Evidence needs the full current commit hash")
    base = data["base"]
    if git(root, "merge-base", base, "HEAD").strip() != git(root, "rev-parse", "--verify", base).strip():
        raise ValueError("The branch does not include the card's base")
    for item in data["checks"]:
        if item.get("result") != "PASS":
            raise ValueError("Still open: " + item["expect"])
        field(item, "proof")
    return precheck.check(root, base, data["folders"])[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("card", type=Path, nargs="?")
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    if args.card is None:
        if args.verify:
            parser.error("Supply the card to verify")
        print(json.dumps(TEMPLATE, indent=2))
        return
    try:
        data = json.loads(args.card.read_text(encoding="utf-8-sig"))
        print(render(data))
        if args.verify:
            root = Path(__file__).resolve().parent.parent
            issues = verify(root, data)
            for level, message in issues:
                print(level, message)
            if any(level == "FAIL" for level, _ in issues):
                sys.exit(1)
            for i, item in enumerate(data["checks"], 1):
                print(f"{i}. {item['proof']}")
            print("Evidence listed. The checker still needs to inspect it.")
    except (ValueError, OSError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
