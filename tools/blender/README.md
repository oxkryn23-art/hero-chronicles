# Blender sprite pipeline (rigged model -> battle sprite sheets)

Every character in a battle is a packed sprite sheet rendered headlessly out of
Blender: one sheet per animation and view, plus the masks that let the game
recolour a character into its elemental variants. This folder holds the render
scripts and one JSON config per character; the packers live one level up in
`tools/`.

> **Source files are not in this repository.** The `.blend` files and the raw
> render output live in `render-sources/` at the repo root (gitignored). Every
> config in `configs/` and the roots in `tools/repack_sheets.py` point there.
> Without them the scripts and configs document how the shipped sheets were
> produced; the sheets themselves are in `web/public/sprites/packed/`.

**Requirements:** Blender 5.x on the path (or its full path, e.g.
`C:\Program Files\Blender Foundation\Blender 5.2\blender.exe`) for everything
run with `blender -b`; Python 3 with `numpy`, `scipy` and `Pillow` for the
packers and checks. Scripts named `*_selftest.py`, and `x_ref.py --self-test`,
run without Blender and are driven by tests under `tests/tools/`.

## 1. A base `.blend`

A base is one file holding the rigged character, its props and every action
to render (`mixamo.com`, `mixamo.com.001`, ...). A file that already has all of
that is used as is. Otherwise:

- `build_base.py`: import a rigged GLB plus prop GLBs, normalise each prop's
  local space and set `use_fake_user` on every action (without it Blender
  drops the unlinked actions on save). `place.py` then bone-parents the props.
- `build_base2.py`: start from a file whose props are already hand-placed and
  only import the full action set into it.
- `build_base_zombie.py`, `build_base_zombie_idle2.py`,
  `build_base_skeleton_idle2.py`: merge an extra or replacement take (FBX)
  into an existing base.

Fixing a take, always on a copy: `root_in_place.py` (remove root travel),
`straighten_facing.py` (turn a take back to face the camera), `cut_frames.py`
(remove a span of frames), `bone_offset.py` (a constant extra bone rotation in
every action), `prop_slide.py` (slide a held prop through the hand),
`gargoyle_tail_up.py` (a one-character pose fix, with a `--check-only` mode).

## 2. Render

### 2a. Facing, config, fit

The camera, lighting and grounding maths live in `sprite_cam_v6.py`, which is
`exec`'d by the render scripts and never edited by hand. `render_character.py`
drives it from a per-character config; `render_opcam.py` and `measure_fit.py`
are the original single-character versions it was generalised from.

1. **Facing.** Never guess `face_fix`: render stills at a few yaws and look at
   them.

   ```bash
   blender -b --python tools/blender/test_yaws.py -- <char.blend> tools/blender/sprite_cam_v6.py <outdir> "0,90,160,180,270,340" <ref_action>
   ```

   `face_fix` is the true-back yaw minus 160 (the ally yaw); check that
   340 + `face_fix` is the true front.

2. **Config** (`configs/<char>.json`; the full field reference is the
   docstring of `render_character.py`):

   ```json
   {
     "base_blend": "render-sources/<char>_base.blend",
     "camera_script": "tools/blender/sprite_cam_v6.py",
     "out_dir": "render-sources/<char>_render_out",
     "face_fix": 0.0,
     "frame_fill": null,
     "jobs": [
       {"src": "mixamo.com",     "out": "idle",   "freeze_legs": true,  "ref_mode": "median"},
       {"src": "mixamo.com.001", "out": "spell1", "freeze_legs": false, "ref_mode": "frame0"},
       {"src": "mixamo.com.001", "out": "spell2", "reuse": "spell1"},
       {"src": "mixamo.com.002", "out": "hit",    "frame_start": 5, "frame_end": 40},
       {"src": "mixamo.com.003", "out": "dead"}
     ]
   }
   ```

   - `freeze_legs` only for a looping idle (holds the legs at their mean pose
     so the stance does not keep re-planting its feet); `ref_mode` `median`
     for a loop, `frame0` for a one-shot so switching animations never jumps.
   - `reuse` renders a shared take once and copies it under another name.
   - `frame_start` / `frame_end` trim a take; `keep_height` keeps a jump's
     height; `hide_from` hides a prop from a frame on.
   - `x_ref` picks what the grounding pins horizontally (`bbox`, `feet`,
     `p20_trim`, `auto`); `python tools/blender/x_ref.py --self-test` shows the
     decision.
   - A character split over several `.blend` files has one config per file,
     all with the same `out_dir`, `face_fix`, `frame_fill` and
     `cam_ref_action` (the idle), so every pass calibrates the same scale.
   - `"_note*"` and `"_comment"` keys are free-text notes and are ignored.

3. **Fit.** `--measure` reports every job's occupancy, but without the
   per-frame grounding the real render applies, so it can be wrong in both
   directions. Use it for a safe first `frame_fill` (about
   `0.88 * 92 / (worst * 1.15)`), render once, then check:

   ```bash
   blender -b --python tools/blender/render_character.py -- <config.json> --measure
   blender -b --python tools/blender/render_character.py -- <config.json>
   python tools/blender/check_clipping.py <out_dir>
   python tools/blender/solve_fill.py <out_dir> <the fill used>
   ```

   If `check_clipping` is clean, that render is the render. If it clipped,
   put `solve_fill`'s fill in the config and render again. A bone-parented
   prop is invisible to the occupancy check; measure it with
   `measure_props.py`.

The render writes `<out_dir>/{Back,Front}/<anim>/f_NNNN.png` and stamps what it
used into `<out_dir>/_render_meta.json`, which the packer cross-checks.
Re-rendering a single animation is fine, but the character is then repacked
whole: the crop box is the union of every animation and view.

### 2b. Skin mask

An elemental variant is recoloured by a shader at draw time
(`web/src/lib/combat/rampPipeline.js`), which cannot tell skin from cloth by
colour. So skin is painted on the model:

1. select the body mesh, Vertex Paint mode;
2. add a Color Attribute named exactly `skin`, filled black;
3. paint the skin white (face, neck, hands, bare limbs), save.

A prop that must keep its own colours is protected by object name in the
config instead (`"mask_protect": ["<mesh object>"]`); a name that matches no
mesh stops the render and lists the names that exist. The attribute means
"do not recolour", so a protected quiver is not skin but behaves the same.

Paint in the `.blend` that is rendered. When it was painted elsewhere, move it
with `copy_mask_attribute.py` rather than pointing `mask_blend` at the painted
file: a bone-parented prop's placement lives on the object and can differ
between files.

```bash
blender -b --python tools/blender/render_character.py -- <config.json> --mask
python tools/repack_sheets.py --char <char> --pack-mask
```

The mask pass reuses the colour pass's jobs, grounding and camera (so it cannot
drift) and writes `<out_dir>/_mask/` at half resolution; the packer refuses a
mask whose silhouette does not sit on the colour frame's. `mask_mode.py` holds
the mask materials, shared with `render_avatar.py`.

### 2c. Step paint (how much of a costume a variant recolours)

Optional second attribute. A variant recolours every part whose step is at or
below its `level` (`ElementalVariant.level` in `src/game/variants.ts`):

| step | part | hex to fill with |
|---|---|---|
| 1 | hair | `#1A1A1A` |
| 2 | eyes | `#333333` |
| 3 | beard | `#4D4D4D` |
| 4 | ornaments, bracelets, gems | `#666666` |
| 5 | trims and lines on clothing | `#808080` |
| 6 | the rest (anything unpainted) | none |

Paint one Color Attribute per part, named `step<N>_<anything>` and filled with
that step's grey by the Hex field (not the V slider, which is scene-linear).
Paint the part white; black takes a stroke back. Then fold the layers into the
single `elem_step` attribute the renderer reads:

```bash
blender -b <paint.blend> -P tools/blender/merge_step_paint.py -- --out <merged.blend> [--into <file that renders>] [--skip <layer,layer>] --dry-run
```

Read the dry run's output first: the step taken from each layer, layers whose
name and fill disagree (the name wins), and vertices painted into two parts
(the lower step wins). Re-folding after painting another part is the normal
case; previous `part_*` layers are folded again. The rules themselves are in
`step_paint.py`, which has no Blender dependency.

A painted line on a prop can be too thin to survive the downscale. Name the
prop in `"mask_snap"` with a `"mask_snap_threshold"`: the packer rounds the
step channel above that threshold up to a full step on that prop's pixels.
`mask_snap` and `mask_protect` on the same mesh is an error, and every config
of a split character must carry the same threshold. Measure the threshold per
prop: render the idle with the prop unpainted and unprotected, pack it, and
take the highest step value on the prop's pixels.

To check paint: in Blender, Solid shading with Color set to Attribute; in the
mask pass log, `MASK::steps::N of M meshes carry 'elem_step'`; in a battle or
Sprite Lab, a variant row with `level: 1` should recolour only the hair.

## 3. Pack

```bash
python tools/repack_sheets.py --char <char>                   # colour sheets
python tools/repack_sheets.py --char <char> --pack-mask       # recolour masks
python tools/repack_sheets.py --char <char> --pack-aura-shape # the elemental aura's shape
python tools/repack_sheets.py --verify-idle-sway              # non-zero if any idle sways > 1 px/s
python tools/sprite_webp/make_webp.py                         # lossless WebP beside every sheet
```

`repack_sheets.py` crops every animation of a character to one shared box,
anchors the animations to each other, removes idle sway and normalises the
standing height to `HERO_TARGET_PX`. Its per-character `EXPECTED_CROP` and
`EXPECTED_IDLE_MAX_H` guards stop a repack whose measurements moved; for a new
character, seed a placeholder, run once and paste in the measured value it
reports. There is no per-character size knob: on-screen size is derived.
The aura shape is required (a character packed without it has no aura), and
`web/src/lib/sheetFormat.test.ts` fails until `make_webp.py` has run.

`tools/make_spritesheets.py` is the lower-level packer for a raw render tree
(`--scale`, `--cols`, `--max-width`, `--anim-scale`). Solve `--scale` and
`--cols` against an 8192 px ceiling on both axes rather than picking a scale by
eye: for the longest animation (`n` frames, crop `w x h`) try `cols` around
`sqrt(n * h / w)` and its neighbours, and keep the one with the highest
`min(8192 / (cols * w), 8192 / (ceil(n / cols) * h))`. Short animations can be
packed at a higher `--anim-scale`, up to the native crop size. A character with
several textures per animation should load them lazily rather than shipping a
smaller scale.

Monsters with glowing eyes: `add_monster_eyes.py` adds the eyes to a copy of
the `.blend` (config in `configs/eyes/<id>.json`), and
`tools/pack_monster_eyes.py <id>` puts them into the packed sheets without a
full repack.

## 4. Head avatars and fronts

```bash
blender -b --python tools/blender/render_avatar.py -- <config.json> <out.png> --size 512 --center-face [options]
```

Renders a head (or, with `--full-body`, a full-body front) from the same
`.blend` and config, plus its recolour mask (`--mask`), into
`web/public/heroes/`. The camera, pose, light and finishing options are listed
in the script's docstring; the options used for each character are recorded in
that character's config notes. Always render from a copy of the base file.

Finishing a head:

- `skin_smooth.py` smooths the light on the skin (config `avatar_skin_smooth`);
- `colour_edit.py` applies a hand-marked colour retouch;
- `mask_edits/` holds hand-drawn 2D overlays for a mask
  (`<id>_mask_edit.png`), each drawn over the render and mask in
  `<id>_source/`. `mask_edits/convert_drawing.py` turns a drawing into an
  overlay, `mask_edits/retouch_from_export.py` turns a retouched export into a
  colour-edit layer, and `mask_shift.py` refuses an overlay when the face has
  moved more than `--mask-edit-tolerance` pixels since it was drawn;
- `monster_glow_mask.py` keeps a monster's glowing parts out of its recolour;
- `banshee_avatar_lips.py` / `banshee_avatar_retouch.py` are one character's
  avatar fixes.

Then run `npm run bake:variants` (see `tools/bake_variants/README.md`).

## 5. Adding a character to the game

Steps 1-4 are sequential. After them, each of these is independent:

1. `python tools/character.py emit-config <char> --diff` and paste the reported
   `HERO_SHEETS` block into `web/src/lib/heroAnims.ts`; it must report clean.
2. `web/src/lib/spriteLabCatalog.ts`: `HERO_CATALOG` (two-view heroes only)
   and `ENEMY_CATALOG` (always).
3. `web/src/lib/attackKind.ts`: `ATTACK_KIND_BY_ID` (melee or ranged).
4. `web/src/lib/characterFacing.ts`: `NO_FLIP` when mirroring changes how the
   silhouette reads.
5. Sprite Lab's `KNOWN_HERO_TEMPLATE_IDS` (anything with a `HeroTemplate`,
   monsters included).
6. `web/src/lib/heroArt.ts`: `ART_IDS`, and `FRONT_IDS` when a front exists.
7. `tools/make_avatars.py`: a `ROSTER` entry for the 2D figure.
8. Optional: a `CONTENT_OFFSET` row in `web/src/lib/combat/contentOffset.ts`
   when the HP bar sits visibly off the head in a real battle (the automatic
   offset is a starting point, not a measurement).
9. The `HeroTemplate`: `HEROES` in `src/game/config.ts` and the `HeroConfig`
   (element, stats, skills) in `src/fixtures/heroes.ts`.

`web/src/lib/characterCompleteness.test.ts` and the tests under
`tests/tools/` check that these tables agree.

## Scripts

| script | |
|---|---|
| `render_character.py` | config-driven sprite render, `--measure`, `--mask` |
| `render_avatar.py` | head avatar / full-body front and its mask |
| `sprite_cam_v6.py` | camera, lighting and grounding functions (exec'd, not run) |
| `render_opcam.py`, `measure_fit.py` | the original single-character render and fit check |
| `test_yaws.py` | facing stills per yaw |
| `check_clipping.py`, `solve_fill.py`, `measure_props.py` | fit checks after a render |
| `x_ref.py` | grounding reference choice (bpy-free, `--self-test`) |
| `mask_mode.py`, `copy_mask_attribute.py` | mask materials; move a painted attribute between files |
| `merge_step_paint.py`, `step_paint.py` | fold step-paint layers into `elem_step` |
| `skin_smooth.py`, `colour_edit.py`, `mask_shift.py` | avatar finishing (with `*_selftest.py`) |
| `add_monster_eyes.py`, `monster_glow_mask.py` | monster eyes and glow masks |
| `build_base*.py`, `place.py` | building a base `.blend` |
| `root_in_place.py`, `straighten_facing.py`, `cut_frames.py`, `bone_offset.py`, `prop_slide.py`, `gargoyle_tail_up.py` | take fixes, always on a copy |
