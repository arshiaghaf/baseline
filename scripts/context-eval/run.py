#!/usr/bin/env python3
"""Run fresh isolated agents; persist private structured command transcripts."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import subprocess
import sys

output = Path(sys.argv[1]).resolve()
solver = os.environ.get("EVAL_SOLVER", "gpt-6.2-sol")
cli = os.environ["CODEX_BIN"]
node = os.environ["EVAL_NODE_BIN"]
assert subprocess.check_output([str(Path(node) / "node"), "--version"]).strip() == b"v26.14.0"
task = Path(__file__).with_name("task.txt").read_bytes()
slots = json.loads((output/"assignments.json").read_text())["slots"]
if os.getenv("EVAL_SLOTS"):
    names=set(os.environ["EVAL_SLOTS"].split(","))
    assert names and names <= {s["slot"] for s in slots}
    slots=[s for s in slots if s["slot"] in names]
env = dict(os.environ)
env.update(PATH=f"{node}:/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin", RUST_LOG="error")
for name in list(env):
    if name != "CODEX_HOME" and any(word in name.upper() for word in ("API_KEY","TOKEN","PASSWORD","PROXY","SECRET")):
        env.pop(name)
flags = ["--ignore-user-config", "--ignore-rules", "--ephemeral", "--disable", "apps",
         "--disable", "plugins", "--disable", "multi_agent", "--disable", "remote_plugin",
         "-c", 'web_search="disabled"', "-c", 'model_reasoning_effort="medium"']
def run(entry):
    folder = output / entry["slot"]
    repo = folder / "repo"
    for args, expected in [(["status","--porcelain"], b""), (["remote"], b""),
                           (["rev-list","--count","HEAD"], b"1")]:
        assert subprocess.check_output(["git","-C",str(repo),*args]).strip() == expected
    with (folder/"events.jsonl").open("xb") as stdout, (folder/"cli.stderr").open("xb") as stderr:
        command = [cli, "--ask-for-approval", "never", "exec", *flags,
                   "-C", str(repo), "-s", "workspace-write", "-m", solver, "--json", "-"]
        try:
            p = subprocess.run(command, input=task, stdout=stdout, stderr=stderr, env=env, timeout=540)
            code = p.returncode
        except subprocess.TimeoutExpired:
            code = 124
    (folder/"status").write_text(str(code))
    print(entry["slot"], code, flush=True)
with ThreadPoolExecutor(max_workers=1) as pool:
    list(pool.map(run, slots))
