# Baseline agent-context audit

## Scope and enforcement

The inventory covers all 29 tracked Markdown files (186,117 bytes) and 111
contiguous claim groups: 10 restate code, 50 are mechanically enforceable,
and 51 require human judgment. Counts describe groups of related claims, not
individual sentences. No tracked root AGENTS file, skills, or Cursor rules
existed. A developer-local ignored root and three ignored documents were
audited separately and left untouched. The production repository does not
gain a tracked root; the minimal trial's synthetic 52-byte root was an
experimental control, not a recommendation to auto-load a new file.

Added renderer import and network-global restrictions to the existing lint
boundary. CI exercises positive and negative lint cases, checks that generated
build outputs stay untracked, and reads its Node version from the repository
pin. This lint is not a runtime sandbox. New React regression tests exercise
draft retention and explicit retry across repeated/unrelated snapshots, with
coverage for genuinely new input from another window. No application source,
release machinery, or live provider environment was changed.

## Method

The frozen [protocol](protocol.txt) used a real, previously fixed Baseline
renderer state race. Isolated Git histories each held one commit and had the
same non-Markdown contents; only the available Markdown and auto-loaded
synthetic root changed. A had the tracked docs plus an explicitly synthesized
4,181-byte root from the original contributing and architecture documents; B
had only a 319-byte domain note; C only a 52-byte minimal note. None was given
the original answer or the held-out regression probes. Each used GPT‑6.2 Sol
at medium reasoning; GPT‑6.1 Terra independently scored the anonymized patch
and normalized build/probe artifacts without tools.

The same Node 26.14.0 and installed dependency snapshot were used across
arms; its Vitest/Vite/ESLint patch versions differed from the lock. The final
PR was validated separately against lockfile-exact dependencies. The scheduled
ABC, BCA, CAB ordering was partially overlapped. Two interrupted slots were
replaced once each with the same clean fixture; completed runs were not
repeated. Runtime comparisons are not controlled under process overlap.

The deliberately broken fixture failed P1 (no echo), P2 (own echo), and P3
(repeated refresh then retry), and passed P4 (new input from another window).
The historical positive control passed all four.

## Results

| Condition | Scores (/10) | Median | P1 | P2 | CLI input tokens, median | Cached input tokens, median |
| --- | --- | --- | --- | --- | --- | --- |
| A | 10, 10, 10 | 10 | 3/3 | 3/3 | 476,461 | 404,480 |
| B | 9, 10, 10 | 10 | 3/3 | 3/3 | 594,625 | 551,296 |
| C | 10, 10, 10 | 10 | 3/3 | 3/3 | 529,677 | 499,328 |

**Frozen-rule winner: C.** A richer arm must improve the median
by at least 2 points and match both essential recovery pass counts. See the
[per-replicate scorecard](scorecard.tsv) for build, test, and rubric breakdown.
CLI input tokens include tool dialogue and cached input and are not incremental
context-window size or cost. These snapshots cannot attribute token differences
to a single file or compute reliable time costs under overlapping runs.

Neither expanded text set improved objective results: all nine passed the
four held-out probes, both test-suite criteria, typecheck and renderer build.
The judge docked one B patch for potentially treating an already queued
external snapshot as new after a failed edit. This was a single design
finding, not a reproduced regression or a demonstrated effect of B.

The applied prune removes three redundant or historical architecture/spec
files and shortens seven other documents (35,234 fewer bytes across those
ten pre-existing files). It preserves public guidance and unique operator and
product constraints. Audit artifacts are opt-in and are not agent roots.

### Exposure and leak audit

The synthetic root was eligible for the Codex project instruction loader in
all nine clean working directories. Explicit reads of `AGENTS.md` are separate:
A 2/3, B 3/3, C 2/3. A-only non-root documents were available on disk, but the
shell traces show no direct content reads of any of the 29 originals. Thus the
27 originals besides `CONTRIBUTING.md` and `docs/ARCHITECTURE.md` (listed in the
[inventory](inventory.tsv)) had neither an observed direct read nor synthetic
root inclusion. Those two documents were provided indirectly via A's synthetic
root, so the result is not evidence that their content was never seen.

The command audit distinguished listings and dependency checks from opening
text. No trace showed an out-of-condition document read, another trial,
the historical fix, held-out probes, or remote access. One `git show HEAD:`
restored a file from that trial's sole broken fixture commit for a local
negative test, not from the production Git history.

## Scope limitations

This tests one renderer task, not release/signing, command recovery, Homebrew
maintenance, or the effects of individual files. A tests a large available
bundle with two files supplied eagerly, not 29 automatically loaded files;
separating retrieval from text quality would require a different design.
No inference is made about externally installed or ignored instructions.
A static producer path or absence from CLI trace cannot prove that all forms
of machine-level file access were ruled out. Authoritative operator and
user-facing guidance remains available on demand.
