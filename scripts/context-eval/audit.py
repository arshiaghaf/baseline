#!/usr/bin/env python3
"""Extract a reviewable command/read audit; outputs remain private until reviewed."""
import csv, json, re, sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
here = Path(__file__).resolve().parent
slots = json.loads((root/"assignments.json").read_text())["slots"]
with (here/"inventory.tsv").open() as stream:
    docs = sorted({r["path"] for r in csv.DictReader(stream,delimiter="\t")})
audit = []
for slot in slots:
    path = root/slot["slot"]/"events.jsonl"
    trace = [json.loads(line) for line in path.read_text().splitlines() if line.startswith("{")]
    completed = [e["item"] for e in trace if e.get("type")=="item.completed" and "item" in e]
    commands = [e for e in completed if e["type"]=="command_execution"]
    paths = ["AGENTS.md", *docs]
    names = [p for p in paths if any(p in e.get("command","") or p in e.get("aggregated_output","")
                                   for e in commands)]
    possible_leaks = [e["command"] for e in commands if re.search(
        r'/Users/|/private/tmp/|/tmp/|\.\./|git (show|log)|\b(curl|wget|ssh|printenv)\b|auth\.json',
        e["command"])]
    external = [e["type"] for e in completed if e["type"] not in
                ("command_execution","file_change","agent_message","reasoning","todo_list")]
    turns=[e for e in trace if e["type"]=="turn.completed"]
    audit.append({"slot":slot["slot"],"condition":slot["condition"],"command_count":len(commands),
                  "mentions_not_open_proof":names,"possible_leaks":possible_leaks,
                  "nonlocal_tools":external,"usage":turns[-1]["usage"] if turns else None,
                  "commands":[{"command":e["command"],"exit_code":e.get("exit_code")} for e in commands]})
(root/"audit.json").write_text(json.dumps(audit,indent=2))
print("Inspect audit.json for actual reads vs path mentions, and any out-of-scope access.")
