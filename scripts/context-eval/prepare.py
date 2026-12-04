#!/usr/bin/env python3
import hashlib, io, json, subprocess, sys, tarfile
from pathlib import Path
source, output, deps = (Path(p).resolve() for p in sys.argv[1:4])
recipe=Path(__file__).resolve().parent
baseline="189b165"
fix="a1952be"
def git(*args,cwd=source):
    return subprocess.check_output(["git",*args],cwd=cwd)
def md(p):
    return p.lower().endswith((".md",".mdc"))
docs = sorted(p for p in git("ls-tree","-r","--name-only",baseline).decode().splitlines() if md(p))
all_roots=["CONTRIBUTING.md","docs/ARCHITECTURE.md"]
full=b"# Baseline instructions\n\n"+b"\n".join(git("show",f"{baseline}:{p}") for p in all_roots)
root_contents={"A":full,"B":(recipe/"domain.txt").read_bytes(),"C":(recipe/"minimal.txt").read_bytes()}
data=git("archive",baseline)
reverse=git("show","--format=",fix)
slots=[]
tree=set()
plan=[(f"r{i}{j}",c) for i,order in enumerate(("ABC","BCA","CAB"),1) for j,c in enumerate(order,1)]
plan += [("negative","C"),("positive","C")]
for name,condition in plan:
    folder=output/name/"repo"
    folder.mkdir(parents=True)
    with tarfile.open(fileobj=io.BytesIO(data)) as a:
        for item in a.getmembers():
            p=Path(item.name)
            if p.is_absolute() or ".." in p.parts or not (item.isfile() or item.isdir()):
                raise ValueError(item.name)
        a.extractall(folder)
    if condition!="A":
        for p in docs: (folder/p).unlink()
    (folder/"AGENTS.md").write_bytes(root_contents[condition])
    if name!="positive":
        subprocess.run(["git","apply","-R","--unidiff-zero"],cwd=folder,input=reverse,check=True)
    git("init","-q","-b","work",cwd=folder); git("add","-A",cwd=folder)
    git("-c","user.name=Context Eval","-c","user.email=eval@example.invalid","commit","-qm","Local fixture",cwd=folder)
    (folder/".git/info/exclude").write_text("/node_modules\n")

    (folder/"node_modules").symlink_to(deps,target_is_directory=True)
    assert not git("status","--porcelain",cwd=folder)
    if not name.startswith("r"): continue
    raw=git("ls-tree","-r","HEAD",cwd=folder).decode().splitlines()
    tree.add(hashlib.sha256("\n".join(x for x in raw if not md(x.split("\t")[-1])).encode()).hexdigest())
    slots.append(dict(slot=name,condition=condition,root_bytes=len(root_contents[condition]),
                      commit=git("rev-parse","HEAD",cwd=folder).decode().strip()))
assert len(tree)==1
(output/"assignments.json").write_text(json.dumps({"code_digest":tree.pop(),"slots":slots},indent=2))
