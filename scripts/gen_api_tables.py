#!/usr/bin/env python3
"""gen_api_tables.py — mechanically derive the COMPLETE public API census of
@farmandeh/geo and @farmandeh/render-map from their anchor index.ts files,
emitting markdown tables for the WBS-008063 module docs (geo-sim-data.md,
geo-render-map.md). Completeness is the acceptance: 0 public functions
missing from the API list."""
import re
from collections import OrderedDict

REPO = "/home/z/my-project/game-v2"


def strip_comments(src: str) -> str:
    return re.sub(r"/\*.*?\*/", "", src, flags=re.S)


def parse_anchor(path: str):
    """Return OrderedDict module -> {'values': [(name, kind)], 'types': [name]}.

    Handles both `import {...} from "..."` + `export {...};` (geo style) and
    `export {...} from "..."` (render-map style) plus inline `type X` entries.
    """
    src = strip_comments(open(path).read())
    # --- imports: name -> module (also inline type names)
    imported = {}
    for m in re.finditer(r'import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*[\'"]([^\'"]+)[\'"]\s*;', src):
        names, mod = m.group(1), m.group(2)
        for entry in names.split(","):
            entry = entry.strip()
            if not entry:
                continue
            if entry.startswith("type "):
                imported[entry[5:].strip()] = (mod, "type")
            else:
                imported[entry] = (mod, "value")
    # --- exports: name -> (module, kind)
    exported = OrderedDict()
    for m in re.finditer(r'export\s+(type\s+)?\{([^}]*)\}(?:\s*from\s*[\'"]([^\'"]+)[\'"]\s*)?;', src):
        is_type_block = bool(m.group(1))
        names, frm = m.group(2), m.group(3)
        for entry in names.split(","):
            entry = entry.strip()
            if not entry:
                continue
            if entry.startswith("type "):
                name, kind = entry[5:].strip(), "type"
            else:
                name, kind = entry, ("type" if is_type_block else "value")
            if frm:
                mod = frm
            elif name in imported:
                mod = imported[name][0]
                kind = imported[name][1] if kind == "value" else kind
            else:
                mod = "(index.ts)"
            exported[name] = (mod, kind)
    for m in re.finditer(r"export\s+const\s+(\w+)", src):
        exported[m.group(1)] = ("(index.ts)", "value")
    # --- group by module
    groups = OrderedDict()
    for name, (mod, kind) in exported.items():
        g = groups.setdefault(mod, {"values": [], "types": []})
        g["values" if kind == "value" else "types"].append(name)
    return exported, groups


def md_table(groups, title):
    lines = [f"### {title}", "", "| Home module | Public values (functions / constants) | Types |",
             "|---|---|---|"]
    tv = tt = 0
    for mod, g in groups.items():
        vals = ", ".join(f"`{n}`" for n in sorted(g["values"])) or "—"
        typs = ", ".join(f"`{n}`" for n in sorted(g["types"])) or "—"
        tv += len(g["values"]); tt += len(g["types"])
        lines.append(f"| `{mod}` | {vals} | {typs} |")
    lines.append("")
    lines.append(f"Census: **{tv} public values + {tt} public types = {tv + tt} public names**.")
    return "\n".join(lines), tv, tt


geo_exp, geo_groups = parse_anchor(f"{REPO}/packages/sim-data/geo/src/index.ts")
rm_exp, rm_groups = parse_anchor(f"{REPO}/packages/render-map/src/index.ts")

geo_md, gv, gt = md_table(geo_groups, "@farmandeh/geo — public API by home module")
rm_md, rv, rt = md_table(rm_groups, "@farmandeh/render-map — public API by home module")

out = []
out.append(geo_md)
out.append("")
out.append(rm_md)
print("\n".join(out))
print("\n---")
print(f"geo: {gv} values + {gt} types = {gv+gt}")
print(f"render-map: {rv} values + {rt} types = {rv+rt}")

# also dump the complete name lists as JSON for the review cross-check
import json
json.dump(
    {"geo": {n: {"module": m[0], "kind": m[1]} for n, m in geo_exp.items()},
     "render-map": {n: {"module": m[0], "kind": m[1]} for n, m in rm_exp.items()}},
    open("/home/z/my-project/scripts/api_census_w18.json", "w"), indent=1, ensure_ascii=False)
print("census json -> scripts/api_census_w18.json")
