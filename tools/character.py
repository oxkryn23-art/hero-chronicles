#!/usr/bin/env python
"""
Character pipeline — emit-config syncs heroAnims.ts against the packed
sprite manifest (web/public/sprites/packed/manifest.json). This is the one
real hole in the render -> repack pipeline: repack_sheets.py computes real
frame counts/grid/feet, but getting those numbers into heroAnims.ts was a
human RETYPING them by hand — and that is exactly what broke on 20.8 (idle
48 -> 72 frames after a repack, heroAnims.ts still said 48, so every
character rendered a wrong grid until the numbers were corrected). This
never writes heroAnims.ts; it prints the ready block (or, with --diff, only
what disagrees with what is currently shipped), so a human still sees
exactly what goes in before pasting it.

    python tools/character.py emit-config <char>          # full block to paste
    python tools/character.py emit-config <char> --diff   # only what's wrong

The character-completeness check this file used to gate (a hand-maintained
CHARACTERS manifest + `check`/`list`/`variants`) was removed 2026-08-31 — it
had exactly one entry ("aqua") across 15+ real characters added since and
was never kept in sync, so it never actually gated anything in practice.
See tools/blender/README.md for the manual checklist that is actually used
to add a character today.
"""
import hashlib
import io
import json
import os
import re
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "web", "public")


def read(path):
    try:
        return io.open(os.path.join(ROOT, path), encoding="utf-8").read()
    except OSError:
        return ""


# ─────────────────────────────────────────────────────────────────────────────
# emit-config — generate the HERO_SHEETS block from the packed manifest.
#
# WHY THIS EXISTS: the pipeline's steps 1-4 (facing test -> render -> pack ->
# repack) all enforce their own rules, but step 5 — getting the resulting
# frames/cols/feetOf into heroAnims.ts — was a human RETYPING numbers. That is
# the one real hole in the whole pipeline, and it bit for real on 20.8: a
# repack changed idle 48 -> 72 frames and the config still said 48, so every
# character rendered a wrong grid until the numbers were corrected.
#
# This never writes heroAnims.ts. It prints a ready block (emit-config) or the
# differences against what is currently shipped (--diff), so the human still
# sees exactly what goes in.
#
# `fps` is deliberately NEVER emitted — it is derived at runtime from
# targetDuration (heroAnims.ts's TARGET_DURATION). Emitting one would
# reintroduce the hand-authored-fps problem this pipeline just removed.
# ─────────────────────────────────────────────────────────────────────────────
MANIFEST_PATH = os.path.join(PUB, "sprites", "packed", "manifest.json")
ANIM_ORDER = ["idle", "attack", "cast", "hit", "dead", "spell1", "spell2", "spell3",
              "spell1_crit", "spell3_crit"]


# Bases a packed key's animation part can start with, LONGEST FIRST. Order is
# load-bearing: flena's yaw variants are a bare suffix on the base name
# ("spell1" + "m45" -> "spell1m45"), so a plain startswith("spell1") also
# swallows "spell1_crit" and reports it as spell1 carrying a yaw tag "_crit"
# — which is how it first came out. The crit takes are their own animation,
# not a variant of another one, so they have to be matched before the base
# they are prefixed by.
_ANIM_BASES = ("spell1_crit", "spell3_crit", "spell1", "spell2", "spell3")


def _split_key(k):
    p = k.split("_")
    ch, vw, an = p[0], p[1], "_".join(p[2:])
    for b in _ANIM_BASES:
        if an.startswith(b):
            return ch, vw, b, (an[len(b):] or None)
    return ch, vw, an, None


def _load_manifest():
    if not os.path.exists(MANIFEST_PATH):
        print(f"MISS  no manifest at {MANIFEST_PATH} — pack the character first.")
        return None
    with open(MANIFEST_PATH, encoding="utf-8") as f:
        return json.load(f)


def _canonical_json(o):
    """JSON.stringify-compatible canonical form — see repack_sheets.py's own
    canonical_json() for why plain json.dumps(sort_keys=True) is not enough."""
    if o is None:
        return "null"
    if isinstance(o, bool):
        return "true" if o else "false"
    if isinstance(o, dict):
        return "{" + ",".join(json.dumps(k) + ":" + _canonical_json(o[k]) for k in sorted(o)) + "}"
    if isinstance(o, (list, tuple)):
        return "[" + ",".join(_canonical_json(x) for x in o) + "]"
    if isinstance(o, int):
        return str(o)
    if isinstance(o, float):
        return str(int(o)) if o.is_integer() and abs(o) < 1e21 else repr(o)
    return json.dumps(o)


def _check_manifest_version():
    """The manifest's `_version` must be the sha12 of its own content.

    Same recipe as repack_sheets.manifest_version() (canonical JSON, sha256[:12],
    `_version` itself excluded so it is not circular) — reimplemented here
    rather than imported so this stays a standalone tool.
    """
    man = _load_manifest()
    if man is None:
        return []
    got = man.get("_version")
    if got is None:
        return ["  _version: MISSING from the manifest — re-run tools/repack_sheets.py "
                "(heroAnims.ts then ships no ?v= cache-bust at all)"]
    body = {k: v for k, v in man.items() if k != "_version"}
    want = hashlib.sha256(_canonical_json(body).encode("utf-8")).hexdigest()[:12]
    if got != want:
        return [f"  _version: manifest says {got} but its content hashes to {want} "
                f"— hand-edited or stale; re-run tools/repack_sheets.py"]
    return []


def collect_config(char):
    """-> (block_dict, meta) built purely from the manifest, or (None, None)."""
    man = _load_manifest()
    if man is None:
        return None, None
    meta = man.get(f"_meta_{char}")
    entries = {}
    tags = {}
    for k, m in man.items():
        if k.startswith("_meta_"):
            continue
        ch, vw, an, tag = _split_key(k)
        if ch != char:
            continue
        entries.setdefault(an, {}).setdefault(vw, m)
        if tag:
            tags.setdefault(an, set()).add(tag)
    if not entries:
        print(f"MISS  no packed sheets for '{char}' in the manifest.")
        return None, None
    if meta is None:
        print(f"MISS  no _meta_{char} — run: python tools/backfill_meta.py")
        return None, None

    views = list(meta["views"])
    anims = {}
    for an in ANIM_ORDER:
        if an not in entries:
            continue
        per_view = entries[an]
        # one shared frame size / count / grid across views is an invariant of
        # the packer — surface a violation instead of silently picking one.
        for field in ("frameWidth", "frameHeight", "cols", "frames"):
            vals = {per_view[v][field] for v in views if v in per_view}
            if len(vals) != 1:
                print(f"MISS  {char}/{an}: `{field}` differs across views ({vals}) — "
                      f"the shared-geometry invariant is broken, not emitting.")
                return None, None
        m0 = per_view[views[0]]
        spec = {
            "frameWidth": m0["frameWidth"], "frameHeight": m0["frameHeight"],
            "cols": m0["cols"], "views": views, "frames": m0["frames"],
        }
        if an in tags:
            spec["yawVariants"] = sorted(tags[an])
        anims[an] = spec
    return {"feet": meta["feetRatio"], "directional": meta.get("directional", False),
            "views": views, "anims": anims}, meta


def _ts_views(views):
    return "[" + ", ".join(f'"{v}"' for v in views) + "]"


def emit_config(char, as_diff=False):
    block, meta = collect_config(char)
    if block is None:
        return 1
    if as_diff:
        return _diff_config(char, block)

    feet = block["feet"]
    feet_ts = (f"{feet}" if isinstance(feet, (int, float))
               else "{ " + ", ".join(f"{v}: {feet[v]}" for v in block["views"]) + " }")
    print(f"  // ---- generated by `python tools/character.py emit-config {char}` ----")
    print(f"  // from web/public/sprites/packed/manifest.json (_meta_{char}).")
    print(f"  // NO `fps` here on purpose — it is derived from targetDuration.")
    print(f"  {char}: {{")
    print(f'    naming: "variant-anim",')
    print(f'    spriteDir: "/sprites/packed",')
    if block["directional"]:
        print(f"    directional: true,")
    print(f"    feet: {feet_ts},")
    print(f"    // charFrac: <keep the value already in heroAnims.ts — it is measured")
    print(f"    //   separately from the standing pose, not carried in the manifest>")
    print(f"    anims: {{")
    for an, s in block["anims"].items():
        extra = ", yoyo: true" if an == "idle" else ""
        yaw = (", yawVariants: [" + ", ".join(f'"{t}"' for t in s["yawVariants"]) + "]"
               if "yawVariants" in s else "")
        print(f'      {an}: {{ frameWidth: {s["frameWidth"]}, frameHeight: {s["frameHeight"]}, '
              f'cols: {s["cols"]}, views: {_ts_views(s["views"])}, frames: {s["frames"]}{extra}{yaw} }},')
    print(f"    }},")
    print(f"  }},")
    return 0


def _shipped_values(char):
    """Parse the CURRENT heroAnims.ts for this character's frames/cols/frame
    size + feet. Deliberately regex, not a TS parser: this only ever needs the
    handful of numeric fields the manifest also carries, and a mismatch here
    should read as "your config disagrees with your sheets", never as a parse
    error nobody can action."""
    src = read(os.path.join(ROOT, "web", "src", "lib", "heroAnims.ts"))
    if not src:
        return None
    m = re.search(r"\n  " + re.escape(char) + r": \{(.*?)\n  \},\n", src, re.S)
    if not m:
        return None
    body = m.group(1)
    out = {"anims": {}}
    fm = re.search(r"feet:\s*(\{[^}]*\}|[\d.]+)", body)
    if fm:
        raw = fm.group(1)
        if raw.startswith("{"):
            out["feet"] = {k: float(v) for k, v in re.findall(r"(\w+):\s*([\d.]+)", raw)}
        else:
            out["feet"] = float(raw)
    for an in ANIM_ORDER:
        am = re.search(rf"\b{an}:\s*\{{(.*?)\}},", body, re.S)
        if not am:
            continue
        b = am.group(1)
        got = {}
        for field in ("frameWidth", "frameHeight", "cols", "frames"):
            v = re.search(rf"{field}:\s*(\d+)", b)
            if v:
                got[field] = int(v.group(1))
        if got:
            out["anims"][an] = got
    return out


def _diff_config(char, block):
    cur = _shipped_values(char)
    if cur is None:
        print(f"MISS  could not find `{char}:` in heroAnims.ts — nothing to diff against.")
        return 1
    diffs = []
    for an, want in block["anims"].items():
        got = cur["anims"].get(an)
        if got is None:
            diffs.append(f"  {an}: MISSING in heroAnims.ts (manifest has it)")
            continue
        for field in ("frameWidth", "frameHeight", "cols", "frames"):
            if got.get(field) != want[field]:
                diffs.append(f"  {an}.{field}: config={got.get(field)}  manifest={want[field]}")
    for an in cur["anims"]:
        if an not in block["anims"]:
            diffs.append(f"  {an}: in heroAnims.ts but NOT in the manifest (stale entry?)")
    # feet compares by VALUE per view, never by shape: heroAnims.ts accepts
    # both `number` and `{view: number}`, and for a single-view character
    # `0.993` and `{ front: 0.993 }` mean exactly the same thing. Comparing
    # the raw shapes reported 4 false "differences" on the front-only
    # monsters, which is the opposite of what this check is for.
    def _per_view(val, views):
        if isinstance(val, dict):
            return {v: float(val[v]) for v in views if v in val}
        if isinstance(val, (int, float)):
            return {v: float(val) for v in views}
        return {}

    want_feet = _per_view(block["feet"], block["views"])
    got_feet = _per_view(cur.get("feet"), block["views"])
    for v, fv in want_feet.items():
        if v not in got_feet:
            diffs.append(f"  feet.{v}: missing in heroAnims.ts  manifest={fv}")
        elif abs(got_feet[v] - fv) > 1e-4:
            diffs.append(f"  feet.{v}: config={got_feet[v]}  manifest={fv}")

    # `_version` is the global cache-bust sha stamped by repack_sheets.py and
    # read straight off the manifest by heroAnims.ts (never copied into it), so
    # there is nothing to diff against the config — what CAN break is the
    # manifest disagreeing with ITSELF after a hand edit, which would ship a
    # stale ?v= to every browser. Recompute and compare.
    diffs.extend(_check_manifest_version())

    if not diffs:
        print(f"OK    {char}: heroAnims.ts matches the packed manifest.")
        return 0
    print(f"MISS  {char}: {len(diffs)} difference(s) between heroAnims.ts and the manifest")
    for d in diffs:
        print(d)
    print(f"\nRun `python tools/character.py emit-config {char}` for the full block to paste.")
    return 1


def main():
    args = sys.argv[1:]
    cmd = args[0] if args else "emit-config"
    if cmd == "emit-config":
        if len(args) < 2:
            print("usage: character.py emit-config <char> [--diff]"); return 2
        return emit_config(args[1], as_diff="--diff" in args)
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
