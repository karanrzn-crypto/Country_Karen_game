#!/usr/bin/env python3
"""Structural verifier for docs/spec/*.md per the roadmap's acceptance criteria.

Usage:
  python3 scripts/verify_specs.py            # verify all existing specs
  python3 scripts/verify_specs.py FND KRN    # verify specific systems
"""
import json, os, re, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPEC = os.path.join(ROOT, "docs", "spec")
PLAN = os.path.join(ROOT, "docs", "plan")

TEMPLATE_HEADINGS = [
    "Purpose", "Player behaviour", "Rules", "Data", "Inputs", "Outputs", "State",
    "AI", "UI", "Failure cases", "Dependencies", "Edge cases", "Balance risks",
    "Performance risks", "Test scenarios", "Acceptance",
]
TODO_MARKERS = ["待补充", "【"]
TODO_MARKER_RE = re.compile(r"(^|\s)(TODO|FIXME|XXX|TBD)\s*[:：]", re.M)

def github_slug(text):
    """GitHub heading slug: lowercase, strip punctuation, spaces -> hyphens."""
    text = text.strip().lower()
    out = []
    for ch in text:
        if ch.isalnum() or ch in ("-", "_"):
            out.append(ch)
        elif ch == " ":
            out.append("-")
        # other punctuation dropped
    return "".join(out)

def parse_headings(doc):
    """Return list of (level, text, body_len) for each heading."""
    lines = doc.split("\n")
    headings = []  # (level, text, line_idx)
    for i, ln in enumerate(lines):
        m = re.match(r"^(#{1,6})\s+(.+?)\s*$", ln)
        if m:
            headings.append((len(m.group(1)), m.group(2).strip(), i))
    result = []
    for k, (lvl, text, idx) in enumerate(headings):
        end = headings[k + 1][2] if k + 1 < len(headings) else len(lines)
        body = "\n".join(lines[idx + 1:end]).strip()
        result.append((lvl, text, len(body)))
    return result

def load_tasks():
    with open(os.path.join(PLAN, "wbs_all.json"), encoding="utf-8") as f:
        return json.load(f)

def anchors_for(tasks, sys_id):
    """Expected level-3 anchors for a system from the Files column (P01 spec sections only;
    P02+ anchors are checked when those phases execute)."""
    res = {}
    for t in tasks:
        if t.get("Phase") != "P01":
            continue
        files = str(t.get("Files", ""))
        for m in re.finditer(rf"docs/spec/{sys_id}\.md#([A-Za-z0-9\-]+)", files):
            res.setdefault(m.group(1), []).append(t["WBS"])
    return res

class Checker:
    def __init__(self, name):
        self.name = name
        self.fails = []
        self.checks = 0
    def ok(self, cond, msg):
        self.checks += 1
        if not cond:
            self.fails.append(msg)
        return cond

def verify_template():
    path = os.path.join(SPEC, "_template.md")
    c = Checker("_template")
    if not os.path.exists(path):
        c.ok(False, "file missing")
        return c
    doc = open(path, encoding="utf-8").read()
    hs = parse_headings(doc)
    h2 = [t for l, t, b in hs if l == 2]
    c.ok(h2 == TEMPLATE_HEADINGS, f"16 headings in order: got {len(h2)}: {h2}")
    for l, t, b in hs:
        if l == 2:
            c.ok(b > 0, f"heading '{t}' has fill hint")
    c.ok(len(h2) == 16, f"exactly 16 level-2 headings (got {len(h2)})")
    for m in TODO_MARKERS:
        c.ok(m not in doc, f"no '{m}' marker")
    return c

def verify_spec(sys_id, tasks):
    path = os.path.join(SPEC, f"{sys_id}.md")
    c = Checker(sys_id)
    if not os.path.exists(path):
        c.ok(False, "file missing")
        return c
    doc = open(path, encoding="utf-8").read()
    hs = parse_headings(doc)
    h2 = [t for l, t, b in hs if l == 2]
    c.ok(h2 == TEMPLATE_HEADINGS, f"16 template headings in order (got {len(h2)}: {h2[:3]}...)")
    empty = [t for l, t, b in hs if b == 0]
    c.ok(not empty, f"no empty-body headings: {empty}")
    # anchors
    h3_slugs = {github_slug(t): t for l, t, b in hs if l == 3}
    for anchor, wbs in sorted(anchors_for(tasks, sys_id).items()):
        c.ok(anchor in h3_slugs, f"anchor #{anchor} (tasks {wbs[:2]}) resolves to a level-3 heading")
    for m in TODO_MARKERS:
        c.ok(m not in doc, f"no '{m}' marker")
    c.ok(not TODO_MARKER_RE.search(doc), "no leftover TODO:/FIXME:/XXX:/TBD: markers")
    c.ok("{{" not in doc, "no unfilled {{MARKERS}}")

    if sys_id == "FND":
        verify_fnd_details(c, doc)
    return c

def verify_fnd_details(c, doc):
    # identity paragraph 60-120 words
    m = re.search(r"\*\*پاراگراف هویت[^*]*:\*\*\s*\n+(.+?)\n\s*\n", doc, re.S)
    if c.ok(m is not None, "identity paragraph found"):
        wc = len(m.group(1).split())
        c.ok(60 <= wc <= 120, f"identity paragraph 60-120 words (got {wc})")
    # pillars 5-7 with checkable consequence
    pm = re.search(r"\*\*ستون‌های طراحی.*?\n(.*?)\n\s*\n###", doc, re.S)
    if c.ok(pm is not None, "pillars block found"):
        items = re.findall(r"^\d+\.\s+\*\*", pm.group(1), re.M)
        checks = re.findall(r"\*بررسی:", pm.group(1))
        c.ok(5 <= len(items) <= 7, f"5-7 pillars (got {len(items)})")
        c.ok(len(checks) == len(items), f"every pillar has a check ({len(checks)}/{len(items)})")
    # governance exactly 5 states
    gm = re.search(r"### Governance\n(.*?)\n###", doc, re.S)
    if c.ok(gm is not None, "governance section found"):
        states = re.findall(r"^\|\s*(PROPOSED|REVIEW|ACTIVE|SUPERSEDED|RETIRED)\s*\|", gm.group(1), re.M)
        c.ok(len(set(states)) == 5, f"exactly 5 named states (got {sorted(set(states))})")
        c.ok("تصویب‌کننده" in gm.group(1), "transition table has approver column")
        c.ok(len(re.findall(r"\\d\{3\}", gm.group(1))) >= 3, "id regex rules present")
    # risks table 58
    rm = re.search(r"### Risks\n(.*?)\n###", doc, re.S)
    if c.ok(rm is not None, "risks section found"):
        ids = re.findall(r"\|\s*(RISK-\d{3})\s*\|", rm.group(1))
        c.ok(len(ids) == 58, f"risk table has 58 rows (got {len(ids)})")
        c.ok(len(set(ids)) == 58, "risk ids unique")
        c.ok(ids == [f"RISK-{i:03d}" for i in range(1, 59)], "risk ids contiguous 001..058")
    # prompt table 40 contiguous
    pmm = re.search(r"### Prompt tracking\n(.*?)\n## ", doc, re.S)
    if c.ok(pmm is not None, "prompt tracking found"):
        nums = [int(x) for x in re.findall(r"^\|\s*(\d+)\s*\|", pmm.group(1), re.M)]
        c.ok(nums == list(range(1, 41)), f"prompt rows 1..40 contiguous (got {len(nums)})")
    # scope: 22 register ids exactly once
    sm = re.search(r"### Scope\n(.*?)\n### Governance", doc, re.S)
    if c.ok(sm is not None, "scope section found"):
        reg = re.findall(r"\|\s*((?:DEF|OPT|REJ)-\d{3})\s*\|", sm.group(1))
        expected = [f"DEF-001"] + [f"OPT-{i:03d}" for i in range(1, 15)] + [f"REJ-{i:03d}" for i in range(1, 8)]
        c.ok(sorted(reg) == sorted(expected), f"all 22 DEF/OPT/REJ ids exactly once (got {len(reg)})")
        cur = re.findall(r"\|\s*\d+\s*\|[^|]+\|\s*((?:DEC|AUTO)-\d{3})", sm.group(1))
        c.ok(len(cur) >= 30, f"current-scope items cite DEC/AUTO ({len(cur)} rows)")
    # quality bar 6
    qm = re.search(r"### Quality bar\n(.*?)\n###", doc, re.S)
    if c.ok(qm is not None, "quality bar found"):
        rows = re.findall(r"^\|\s*\d+\s*\|", qm.group(1), re.M)
        c.ok(len(rows) == 6, f"exactly 6 criteria (got {len(rows)})")
    # tech needs 9
    tm = re.search(r"### Tech needs\n(.*?)\n### 3D", doc, re.S)
    if c.ok(tm is not None, "tech needs found"):
        rows = re.findall(r"^\|\s*(\d+)\s*\|", tm.group(1), re.M)
        c.ok([int(x) for x in rows] == list(range(1, 10)), f"exactly 9 needs (got {len(rows)})")
    # 3D note <= 300 words
    d3 = re.search(r"### 3D compatibility\n(.*?)\n### Open scope", doc, re.S)
    if c.ok(d3 is not None, "3D note found"):
        wc = len(d3.group(1).split())
        c.ok(wc <= 300, f"3D note <= 300 words (got {wc})")
        c.ok("DEF-001" in d3.group(1), "DEF-001 deferral stated")
    # open scope 4
    om = re.search(r"### Open scope\n(.*?)\n## ", doc, re.S)
    if c.ok(om is not None, "open scope found"):
        rows = re.findall(r"^\|\s*\d+\s*\|", om.group(1), re.M)
        c.ok(len(rows) == 4, f"exactly 4 entries (got {len(rows)})")
    # observability 5
    ob = re.search(r"### Observability\n(.*?)\n## ", doc, re.S)
    if c.ok(ob is not None, "observability found"):
        rows = re.findall(r"^\|\s*\d+\s*\|", ob.group(1), re.M)
        c.ok(len(rows) == 5, f"exactly 5 outputs (got {len(rows)})")
    # charter <= 600 words
    ch = re.search(r"\*\*منشور پروژه[^*]*:\*\*\s*\n+(.+?)\n\s*\n## ", doc, re.S)
    if c.ok(ch is not None, "charter found"):
        wc = len(ch.group(1).split())
        c.ok(wc <= 600, f"charter <= 600 words (got {wc})")
    # truth-vs-ui covers 40 systems
    tw = re.search(r"\| سیستم \| نمونهٔ دادهٔ حقیقت[^\n]*\n(.*?)\n## ", doc, re.S)
    if c.ok(tw is not None, "truth-vs-ui table found"):
        syss = re.findall(r"^\|\s*([A-Z]{3})\s*\|", tw.group(1), re.M)
        with open(os.path.join(PLAN, "wbs_all.json"), encoding="utf-8") as f:
            all_sys = sorted({t["System"] for t in json.load(f)})
        c.ok(sorted(syss) == all_sys, f"truth-vs-ui covers all {len(all_sys)} systems (got {len(syss)})")
    # OQ charter-level <= 10
    oq = re.search(r"### Open questions\n(.*?)\n### Risks", doc, re.S)
    if c.ok(oq is not None, "OQ section found"):
        chq = re.findall(r"منشوری", oq.group(1))
        c.ok(len(chq) <= 10, f"charter-level questions <= 10 (got {len(chq)})")
        oqids = re.findall(r"^\|\s*(OQ-\d{3})\s*\|", oq.group(1), re.M)
        c.ok(len(oqids) == 13, f"13 open questions listed (got {len(oqids)})")
    # workbook review 10 rows
    wr = re.search(r"### Workbook review\n(.*?)\n###", doc, re.S)
    if c.ok(wr is not None, "workbook review found"):
        rows = re.findall(r"^\|\s*S\d+\s*\|", wr.group(1), re.M)
        c.ok(len(rows) == 10, f"10 section rows (got {len(rows)})")
    # gate record
    c.ok("طبق این بازی را از نو بساز" in doc, "gate quotes user's approval message")

def verify_rel(tasks, spec_dir_root):
    """REL is file-based: 15 docs/release/*.md files + REL.md freeze record."""
    c = Checker("REL")
    rel_tasks = [t for t in tasks if t["System"] == "REL" and t.get("Phase") == "P01"]
    for t in rel_tasks:
        for part in [p.strip() for p in str(t.get("Files", "")).split(",") if p.strip()]:
            if "#" in part:
                path, anchor = part.split("#", 1)
            else:
                path, anchor = part, None
            full = os.path.join(spec_dir_root, path)
            if not c.ok(os.path.exists(full), f"{t['WBS']}: file {path} exists"):
                continue
            doc = open(full, encoding="utf-8").read()
            if anchor:
                slugs = {github_slug(txt) for l, txt, b in parse_headings(doc)}
                c.ok(anchor in slugs, f"{t['WBS']}: anchor #{anchor} resolves in {path}")
            m = TODO_MARKER_RE.search(doc)
            c.ok(not m, f"{t['WBS']}: no TODO markers in {path}")
    freeze = os.path.join(spec_dir_root, "docs", "release", "REL.md")
    if c.ok(os.path.exists(freeze), "docs/release/REL.md freeze record exists"):
        doc = open(freeze, encoding="utf-8").read()
        c.ok("frozen" in doc.lower() or "منجمد" in doc, "REL.md records frozen status")
    return c

def main():
    args = [a.upper() for a in sys.argv[1:]]
    tasks = load_tasks()
    systems = sorted({t["System"] for t in tasks})
    checkers = []
    if not args or "_TEMPLATE" in args or "TEMPLATE" in args:
        checkers.append(verify_template())
    targets = [a for a in args if a not in ("TEMPLATE", "_TEMPLATE")]
    if not targets:
        # verify every spec that exists (REL via its file-based layout)
        targets = [s for s in systems if os.path.exists(os.path.join(SPEC, f"{s}.md"))]
        if os.path.exists(os.path.join(ROOT, "docs", "release")):
            targets.append("REL")
    for s in targets:
        if s == "REL":
            checkers.append(verify_rel(tasks, ROOT))
        else:
            checkers.append(verify_spec(s, tasks))
    total = fails = 0
    for c in checkers:
        total += c.checks
        fails += len(c.fails)
        status = "PASS" if not c.fails else "FAIL"
        print(f"[{status}] {c.name}: {c.checks} checks, {len(c.fails)} failures")
        for f in c.fails:
            print(f"    - {f}")
    print(f"\nTotal: {total} checks, {fails} failures")
    sys.exit(1 if fails else 0)

if __name__ == "__main__":
    main()
