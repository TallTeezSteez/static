#!/usr/bin/env python3
"""Ask the local model (Ollama) something. Free: it uses no Claude or Codex usage.

    .team/run.cmd ask_local.py "List the errors, shortest first" --file build.log
    .team/run.cmd ask_local.py "20 names for an app that keeps recipes"

Text in, text out. It can't change files. It won't run while Unreal is open on this PC (the owner makes
games too), because both need the graphics card, and it frees the card when it's done. It only talks to a model on this PC
unless OLLAMA_HOST names another one of your own.
"""
import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

KEEP = 36_000  # characters of a long file to send: the start and, mostly, the end


def busy():
    """Is Unreal using the graphics card? True, False, or None if it couldn't be checked."""
    command = ["tasklist"] if os.name == "nt" else ["ps", "-A", "-o", "comm"]
    try:
        run = subprocess.run(command, capture_output=True, text=True, errors="replace")
    except OSError:
        return None
    return "unrealeditor" in run.stdout.lower() if run.returncode == 0 else None


def host():
    name = os.environ.get("OLLAMA_HOST", "").strip() or "127.0.0.1:11434"
    name = name if "://" in name else "http://" + name
    return name.replace("0.0.0.0", "127.0.0.1").rstrip("/")


def call(path, body=None, wait=600):
    data = json.dumps(body).encode("utf-8") if body else None
    request = urllib.request.Request(host() + path, data=data, headers={"Content-Type": "application/json"})
    direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # never through a proxy
    with direct.open(request, timeout=wait) as answer:
        return json.loads(answer.read().decode("utf-8"))


def pick(models, limit_gb):
    """The biggest installed model that fits on the card."""
    fits = [m for m in models if 0 < m.get("size", 0) <= limit_gb * 1e9 and "embed" not in m["name"].lower()]
    return max(fits, key=lambda m: m["size"])["name"] if fits else None


def shorten(text):
    if len(text) <= KEEP:
        return text
    start = KEEP // 4
    return text[:start] + "\n[... middle left out ...]\n" + text[-(KEEP - start):]


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Ask the local model something.")
    parser.add_argument("question")
    parser.add_argument("--file", type=Path, help="a text file to read along with the question")
    parser.add_argument("--model", default=os.environ.get("TEAM_LOCAL_MODEL"), help="default: the biggest that fits")
    parser.add_argument("--max-gb", type=float, default=10, help="biggest model to pick, in GB (default 10)")
    args = parser.parse_args()
    if busy() is not False:
        sys.exit("Unreal is open (or couldn't be checked), so the local model stays off. Try again when it's closed.")
    question = args.question
    if args.file:
        if not args.file.is_file():
            sys.exit(f"There is no file at {args.file}")
        question += "\n\nText:\n" + shorten(args.file.read_text(encoding="utf-8", errors="replace"))
    try:
        model = args.model or pick(call("/api/tags", wait=10).get("models", []), args.max_gb)
        if not model:
            sys.exit(f"No local model of {args.max_gb:g} GB or less is installed.")
        answer = call("/api/chat", {
            "model": model, "stream": False, "keep_alive": 0, "options": {"num_ctx": 16384},
            "messages": [{"role": "system", "content": "Answer briefly and only from what you're given. Say so if you don't know."},
                         {"role": "user", "content": question}]})
    except urllib.error.HTTPError as error:
        sys.exit(f"The local model said no: {error.read().decode('utf-8', 'replace')[:200]}")
    except (urllib.error.URLError, OSError) as error:
        sys.exit(f"Can't reach the local model. Is Ollama running? ({error})")
    print(f"[{model}, first draft: check it before using]\n{answer['message']['content'].strip()}")


if __name__ == "__main__":
    main()
