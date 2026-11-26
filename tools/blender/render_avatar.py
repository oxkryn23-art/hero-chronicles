"""render_avatar.py - a hero's head avatar, rendered from the character's own .blend.

    blender -b --python tools/blender/render_avatar.py -- <config.json> <out.png> [--size 512] [--action mixamo.com] [--frame-range 1 368]
        [--cam-yaw 0] [--cam-pitch 0] [--cam-height 0] [--head-yaw 0] [--persp 0]

THE CAMERA OPTIONS, all five defaulting to the shipped still BYTE FOR BYTE
(added 2026-09-25 to look at whether a view other than dead-on is worth
having). Every one of them adds to a quantity that is computed below, and
every default is an exact additive or multiplicative identity in floating
point - `x + radians(0.0)` is `x`, `cos(0.0)` is 1.0, `sin(0.0)` is 0.0 - so
a run with none of them passed does exactly the arithmetic it did before they
existed. Verified by rendering mesna both ways and comparing the PNGs.

  --cam-yaw D     orbit the camera around the head, degrees. 0 is square to
                  the chest, which is what "front" means here (see below).
                  POSITIVE swings the camera towards the character's own LEFT
                  shoulder, so the face turns to ITS right in the picture.
  --cam-pitch D   raise the camera and tilt it back down at the head.
                  POSITIVE looks DOWN from above; NEGATIVE looks UP from
                  below. THE HEAD DOES NOT FOLLOW IT - only the camera moves,
                  and the pose stays the one the solve found. It briefly did
                  follow, on 2026-09-25, and that was reverted: the head
                  turning to meet the camera swings the FOREHEAD into the key
                  sun (sprite_cam_v6.py's SPR_KEY, fixed at world rotation
                  58/0/-38) and lights a shine that is not in the level shot.
                  --head-pitch is how to tip the face down deliberately.
  --cam-height F  slide the framing square along the camera's own up axis, in
                  units of the square's SIDE. +0.1 raises the crop by a tenth
                  of a head-square, i.e. shows more chest. Framing only - the
                  camera does not move around the head.
  --head-yaw D    where the face points RELATIVE TO THE CAMERA, side to side.
                  0 is straight down the lens, which is what the head solve
                  has always aimed at. Give it -<cam-yaw> to leave the face
                  pointing where the body points while the camera orbits away
                  from it, and anything between for a partial turn.
  --head-pitch D  the face's own pitch, in degrees, POSITIVE looking up. It
                  is ABSOLUTE, not relative to the camera, and 0 is the level
                  face the solve has always produced. Use it to meet a dropped
                  camera part of the way: a third to a half of --cam-pitch
                  reads as looking at the lens without the forehead swinging
                  into the key light, which the whole angle does.
  --zoom Z        how TIGHT the square is. The crop is built from the head's
                  own measured height, so 1.0 is the framing the still has
                  always had (head 66% of the square, 10% of it as headroom
                  above the hair) and 1.2 is 20% closer in, with the headroom
                  shrinking with it - a zoom about the top of the hair, not a
                  different rule for where the crop goes.
  --hide-part O:N drop loose part N of mesh object O before rendering, by
                  CONNECTIVITY - the parts are numbered by vertex count,
                  largest first, ties by lowest vertex index, so the number
                  means the same thing on every run. flena's quiver is
                  `Meshy_Meshy_Model_mesh_node.001:0`: that object holds the
                  quiver and its arrows as 18 separate islands, and part 0 is
                  the 909-vertex tube. The arrows are the other 17 and stay.
                  The .blend is never saved, and the mask pass runs on the
                  same edited scene, so both squares lose it together.
  --hide-object O drop the WHOLE mesh object O before rendering (2026-10-03,
                  for the monsters). A prop held in front of the face that is
                  an object of its own - the witch's staff, the deathknight's
                  sword, both `Meshy_Meshy_Model_mesh_node` - goes with it
                  entirely, where --hide-part would take one island of it and
                  leave the rest (the staff is 164 of them). In memory only,
                  like --hide-part: the .blend is never saved.
  --center-face   put the FACE'S CENTRE LINE on the middle of the square
                  rather than the head band's alpha centroid. The centroid is
                  pulled sideways by whatever is in the band - hair, an ear, a
                  quiver - and at --cam-yaw -40 that is a visible offset. The
                  centre line is the head bone's own axis, taken at eye
                  height and projected, so it is geometry rather than a
                  silhouette average.
  --persp FOV     render through a PERSPECTIVE camera of that horizontal
                  field of view in degrees, instead of the orthographic one.
                  The camera is pulled back to whatever distance makes the
                  frame the same rectangle, so the crop does not move - only
                  the amount of foreshortening in the face changes. 0 (the
                  default) keeps the orthographic camera.

Reads the same per-character JSON config as render_character.py (base_blend,
camera_script, face_fix) and NEVER saves the .blend: the pose is changed in
memory for one still and the file is closed unsaved.

WHAT IT PRODUCES. A square RGBA PNG, transparent background, of the head alone
("K1"): 10% headroom above the hair, the chin about three quarters down, the
face centred. The element aura behind it is not in the file - it is painted at
runtime (web/src/lib/heroAvatarAura.ts), so one render serves every variant.

HOW THE HEAD IS MADE TO LOOK AT THE PLAYER (all measured on mesna, 2026-09-17):
  1. FRAME: the idle frame whose head pitches up the most. Mixamo idle takes
     carry the head DOWN - mesna's idle runs -5.5 to -16.6 degrees - and the
     rest pose is not an option (a T/A-pose has no attitude).
  2. POSE FROZEN: that frame is sampled into the bones and the action removed.
     A pose edit made while the action is still assigned is overwritten by the
     render, which re-evaluates the animation.
  3. HEAD LEVELLED: the Head bone is turned about the left-right axis until the
     face's pitch is 0. A camera from below would level the face too, but it
     shows the whole body from underneath.
  4. CHEST TO THE CAMERA: the camera is turned to square up to the shoulders,
     and the Head bone is turned with it so the face points straight at it
     (the developer's "variant 4"). Mesna's chest stands 32 degrees off the
     battle camera; his head only 7.

THE FRONT. The battle's front view is pivot yaw YAW_ENEMY + face_fix (see
sprite_cam_v6.py / render_character.py). Here the model is not rotated; the
camera goes the other way round it by the same angle.

Bone names are Mixamo's (mixamorig:Head, HeadTop_End, LeftArm, RightArm). The
chin is placed from the Head joint (+3.1% of the head's height), tuned by eye
on mesna only.
"""
import bpy, json, math, os, sys
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mask_mode  # noqa: E402  - the sheet pipeline's own mask materials
import mask_shift as _mask_shift  # noqa: E402  - is this the overlay's own frame
import colour_edit as _colour_edit  # noqa: E402  - the hand-marked retouch, numpy only
import skin_smooth as _skin_smooth  # noqa: E402  - the light on the skin, numpy only

argv = sys.argv[sys.argv.index("--") + 1:]
CONFIG, OUT_PNG = argv[0], os.path.abspath(argv[1])
def opt(name, default, n=1, cast=str):
    if name in argv:
        i = argv.index(name)
        vals = [cast(v) for v in argv[i + 1:i + 1 + n]]
        return vals if n > 1 else vals[0]
    return default
SIZE = opt("--size", 512, cast=int)
#: --action NAME: which take the pose comes from. ABSENT, it is read from the
#:   config - the `src` of the job whose `out` is "idle", which is the take
#:   render_character.py draws the character's idle sheet from - and only when
#:   the config names no idle job does it fall back to "mixamo.com".
#:
#:   WHY THE CONFIG AND NOT A CONSTANT. The constant was right for the first
#:   characters and silently wrong for the rest: a Mixamo import numbers its
#:   takes in the order they were dropped in, so "the idle" is `.003` on longbo,
#:   `.001` on grayet and lena, `.003` on mohan. longbo's avatar was drawn from a
#:   take whose chest yaw runs 50 to 97 degrees, when his own idle holds 0.7 to
#:   1.3 over all 306 frames - a man turned sideways, from a clip his sprite
#:   pipeline never uses. The config already says which take is the idle; this
#:   reads it rather than keeping a second opinion.
ACTION_ARG = opt("--action", "")
RANGE = opt("--frame-range", None, n=2, cast=int)
#: --pose-frame N: take the pose from THAT frame instead of searching the take
#: for the one whose head pitches up most. Absent keeps the search, which is
#: what every still so far was rendered with. The search exists because a
#: Mixamo idle carries the head DOWN and the rest pose has no attitude; a frame
#: the developer has picked by eye beats both, and this is how to say so.
POSE_FRAME = opt("--pose-frame", 0, cast=int)
CAM_YAW = opt("--cam-yaw", 0.0, cast=float)
CAM_PITCH = opt("--cam-pitch", 0.0, cast=float)
CAM_HEIGHT = opt("--cam-height", 0.0, cast=float)
HEAD_YAW = opt("--head-yaw", 0.0, cast=float)
HEAD_PITCH = opt("--head-pitch", 0.0, cast=float)
#: --head-roll D: tip the head sideways about the axis it is LOOKING along,
#:   degrees. 0 is today and runs no code at all.
#:
#:   PASS THE MEASURED LEAN, NOT ITS NEGATIVE. The renderer prints the lean it
#:   measured on every run ("AVATAR::head_roll::measured +4.3"), and giving that
#:   same number back is what levels the head - verified on grayet, whose +4.3
#:   goes to 0.0 at `--head-roll 4.3` and to +8.6 at `--head-roll -4.3`. The
#:   turn is about the head's own facing axis, which runs INTO the picture, so
#:   the rotation reads the opposite way round to the lean it cancels.
#:
#:   WHY IT IS A THIRD KNOB and not a fix to the other two. The solve sets
#:   the face's pitch and then its yaw, which is two of the three degrees a
#:   head has; the third - the sideways tilt - was never touched, so whatever
#:   lean the chosen frame happened to carry went straight into the portrait.
#:   Rotating about the facing axis is ORTHOGONAL to both: `pitch` and `yaw`
#:   are read off the head's own forward vector, which a rotation about
#:   itself leaves exactly where it was, so this can be solved last and
#:   cannot disturb what the first two settled.
HEAD_ROLL = opt("--head-roll", 0.0, cast=float)
#: --auto-head-roll: measure the lean and take it out, instead of being told
#:   the number. With --head-roll it levels to THAT lean rather than to
#:   upright, so the two compose. Off by default: a measured value and a
#:   chosen value are different claims, and the designer picks which one a
#:   character ships with.
AUTO_HEAD_ROLL = "--auto-head-roll" in argv
#: --keep-pose: draw the chosen frame EXACTLY as its take holds it - no head
#:   pitch, yaw or roll solve - and stand the camera square to the
#:   character's FRONT (the config's `views.front`, the sprites' own camera),
#:   not to its chest.
#:   Written for the bone golem (2026-10-09, the designer: "a frame of the idle
#:   with no deformation of the mesh"): his skull sits in his chest on a short
#:   neck, and turning his head bone to meet the camera dragged the chest under
#:   it into vertical streaks; his hunched spine also measures his chest 21.6
#:   degrees off his front, which swung the camera round to a three-quarter
#:   view. Use with --pose-frame (a frame picked by eye) and --cam-pitch.
KEEP_POSE = "--keep-pose" in argv
#: --cam-roll D: turn the CAMERA about its own line of sight, degrees, so a
#:   leaning figure stands upright in the square without a bone being turned
#:   (the bone golem, 2026-10-09: his skull is modelled ~2 degrees crooked
#:   against his chest, low on the picture's right, and 0.75 splits that lean
#:   between the two). POSITIVE turns the PICTURE counter-clockwise, i.e.
#:   lifts its right-hand side. 0 runs no code at all.
CAM_ROLL = opt("--cam-roll", 0.0, cast=float)
#: --center-on X,Y,Z: put this point EXACTLY on the middle of the square, both
#:   ways, instead of the face's centre line across and the hair line down. The
#:   point is in REST-pose world coordinates, as the .blend opens, and rides on
#:   the Head bone into the pose, so it names a spot on the skull rather than a
#:   spot in space. The square's size still comes from --zoom. Empty is today.
#:   The bone golem's skull is set in his chest under an arch, so neither the
#:   hair line nor the alpha's top edge is his head; his config names the
#:   point (`_note_avatar`).
CENTER_ON = opt("--center-on", "")
PERSP = opt("--persp", 0.0, cast=float)
ZOOM = opt("--zoom", 1.0, cast=float)
#: Where to write the avatar's MASK, or empty for no mask pass. The mask is
#: rendered LAST, after the head still, from the camera that still still was
#: drawn with - nothing about the framing is recomputed - so the two squares
#: line up pixel for pixel by construction rather than by agreement.
MASK_OUT = opt("--mask", "")
#: `<object>:<n>` - drop loose part n of that mesh before anything is drawn,
#: or empty to drop nothing. AVATAR ONLY: the sheets render from their own
#: entry point and never see this. Empty is the default and skips the code
#: entirely, so an unflagged run is the render it always was.
HIDE_PART = opt("--hide-part", "")
#: A mesh object to drop whole, or empty. Same rules as HIDE_PART.
HIDE_OBJECT = opt("--hide-object", "")
#: Put the face's own centre line on the middle of the square, instead of the
#: head band's alpha centroid. Off by default, which is today's framing.
CENTER_FACE = "--center-face" in argv
#: --full-body W,H: frame the WHOLE FIGURE instead of the head, on a W x H
#: canvas (2026-09-30, for the summon platform and the Heroes panel). The pose
#: is the avatar's own - the same frame, the chest squared to the camera, the
#: face looking down the lens - so the body and the head avatar beside it are
#: one moment. What changes is the crop, and it is fixed by construction:
#: the top of the HEAD - the HeadTop_End bone, not the highest pixel - sits
#: FULL_BODY_HEAD down the canvas, the SOLES sit FULL_BODY_MARGIN up from its
#: bottom, and the point between the feet is on the canvas's vertical centre
#: line. Every hero rendered this way is therefore the same height, feet on
#: the same pixel, whatever his hair or weapon does: a staff held up or a hand
#: raised over the head (grayet, lena, 2026-10-01) reaches into the room above
#: the head instead of shrinking the body under it, which framing by the
#: highest pixel did by a fifth. That room and the sideways reach are what the
#: canvas is for, and how far anything reaches past it is reported.
#: The mask pass reuses this camera, so the pair lines up pixel for pixel.
#: Empty is today: the head square, byte for byte.
FULL_BODY = opt("--full-body", "")
FULL_BODY_MARGIN = 0.04
FULL_BODY_HEAD = 0.20
if FULL_BODY:
    FB_W, FB_H = (int(v) for v in FULL_BODY.split(","))
#: --- STYLISATION, all four off by default -----------------------------------
#: The avatar reads as a photograph beside the game's painted UI. These are the
#: four knobs that were tried against that, each on its own so the developer can
#: see which one does the work. Every default is the identity and the code path
#: is skipped entirely, so an unflagged run renders the still it always did.
#: FLATTEN: 0 keeps sprite_cam_v6's three suns as they are. Above 0 it walks
#: the KEY down and the FILL up by that fraction, which is what takes the hard
#: photographic shadow off a cheek. The lamps are edited HERE, after
#: `_lights()` has made them, so the shared camera script is untouched and
#: every sheet still renders with its own lighting.
FLATTEN = opt("--flat-light", 0.0, cast=float)
#: OUTLINE: Freestyle line thickness in pixels, 0 for no Freestyle at all.
OUTLINE = opt("--outline", 0.0, cast=float)
#: POSTERIZE: how many levels per channel the finished square is quantised to,
#: 0 for none. A post-process on the rendered PNG rather than a shader: the
#: mask pass must NOT be posterised (its bytes are a lookup, not a colour), and
#: keeping this after the render is what guarantees it never touches one.
POSTERIZE = opt("--posterize", 0, cast=int)
#: SATURATE: a multiplier on chroma in the finished square. 1.0 is unchanged.
SATURATE = opt("--saturate", 1.0, cast=float)
#: --fix-seams: even out the texture-atlas seams the config lists, in the
#: finished square. OFF by default and the code path is skipped entirely.
#:
#: WHY IT IS A LIST IN THE CONFIG AND NOT A DETECTOR. Four attempts at finding
#: these automatically found eyelashes, lips, a nostril and the rim of an ear -
#: every one of them a real feature that is darker and cooler than the skin
#: around it, exactly like a seam. A seam is a fact about one character's
#: texture at one camera, so it is written down per character, and the test
#: beside it checks the boxes still land on skin.
FIX_SEAMS = "--fix-seams" in argv
#: --- LIGHT AND RENDER, all off by default ---------------------------------
#: RIM: a thin light from behind and above, so hair and shoulders get an edge
#: and the figure lifts off the backdrop. 0 adds no lamp at all.
RIM = opt("--rim-light", 0.0, cast=float)
#: The rim's colour as `r,g,b` in 0..1. Neutral by default; a caller who wants
#: it tuned to the variant's element passes the element's own hex, converted.
RIM_COLOR = opt("--rim-color", "1,1,1")
#: AO: EEVEE Next has no ambient-occlusion strength dial - occlusion comes from
#: `use_raytracing`, and what a number buys is RAY COUNT, i.e. how clean it is.
#: So this is a switch whose value is the ray count. 0 leaves raytracing off,
#: which is what every avatar so far was rendered with.
AO = opt("--ao", 0, cast=int)
#: HDRI: light the head with one of Blender's own world .exr files instead of
#: only the three suns. Empty leaves the world alone. Nothing is downloaded -
#: the name is looked up in Blender's datafiles/studiolights/world.
HDRI = opt("--hdri", "")
HDRI_STRENGTH = opt("--hdri-strength", 1.0, cast=float)
#: SPECULAR: the Principled BSDF's `Specular IOR Level` on every material of
#: the head, as an ABSOLUTE value, for the colour render only. Absent (the
#: default) touches nothing, so a run without it renders the still it always
#: did. Measured on dagerna (2026-09-28): her body material ships at 1.0 -
#: twice Blender's own 0.5 - and the pale plates across her cheek and the white
#: blob on her nostril are that glint on the mesh's facets, not the texture
#: (her unlit albedo is clean there). A socket driven by a texture is left as
#: it is and reported, because overriding a map with one number is a different
#: change. The mask pass replaces every material and never sees this; the
#: sprite sheets are render_character.py's and are not reached from here.
#:
#: PER CHARACTER, FROM THE CONFIG: `avatar_specular` in tools/blender/configs/
#: <id>.json, resolved below once the config is read. An explicit --specular
#: wins over it. The key is `avatar_`-prefixed on purpose - render_character.py
#: reads the same file for the sprites and must never take this up.
SPECULAR_ARG = opt("--specular", "")
#: --- POST-PROCESS on the finished square, all off by default --------------
VIGNETTE = opt("--vignette", 0.0, cast=float)
BLOOM = opt("--bloom", 0.0, cast=float)
LOCAL_CONTRAST = opt("--local-contrast", 0.0, cast=float)
SHARPEN = opt("--sharpen", 0.0, cast=float)
#: A HAND-PAINTED 2D CORRECTION laid over the rendered mask.
#:
#: WHY IT HAS TO EXIST. The mask is painted per VERTEX, and the head's vertices
#: sit about 1.5 mm apart - measured, not guessed. A loose strand of hair lying
#: across a forehead is thinner than that, so there is no vertex to paint it
#: with: flena's temple took three rounds of vertex paint and never reached the
#: strands. A pixel can be painted at any size.
#:
#: WHERE IT LIVES: tools/blender/mask_edits/<id>_mask_edit.png, beside the
#: configs, NOT in web/public - it is a source, like a .blend. What ships is
#: the composited <id>_mask.png, so the game loads the mask exactly as before
#: and nothing downstream knows this happened.
#:
#: Found by convention from the mask's own filename, or named outright.
#: Absent is today: the rendered mask is written and nothing is laid over it.
MASK_EDIT = opt("--mask-edit", "")
#: How many whole pixels the face may have moved against the frame the overlay
#: was drawn for, before applying it is refused. See mask_shift.py - the pair
#: it measures against is mask_edits/<id>_source/mask.png, and the failure it
#: exists for was eighteen. 0 turns the check off, which is for looking at what
#: a misplaced overlay does, not for shipping one.
MASK_EDIT_TOLERANCE = opt("--mask-edit-tolerance", 3, cast=int)
#: WHICH PAIR the frame check measures against: a folder holding the mask.png
#: the overlay and the retouch were drawn over. Absent is today - found by
#: convention as mask_edits/<id>_source/. Named outright, it has to be there:
#: a head re-framed at a new camera (ryass, 2026-09-29, the trial angles in
#: mask_edits/ryass_source_yaw/) is drawn over a pair that is not <id>_source,
#: and without this the only way through was --mask-edit-tolerance 0, which
#: turns the check off instead of pointing it at the right frame.
FRAME_SOURCE = opt("--frame-source", "")
if FRAME_SOURCE and not os.path.exists(os.path.join(os.path.abspath(FRAME_SOURCE), "mask.png")):
    raise SystemExit(f"STOP: --frame-source {FRAME_SOURCE} holds no mask.png to check a frame against")


def frame_source_mask(hero):
    """The mask.png a hand-drawn layer's frame is checked against, and how to name
    it in a message: --frame-source's when given, else mask_edits/<id>_source/."""
    if FRAME_SOURCE:
        p = os.path.join(os.path.abspath(FRAME_SOURCE), "mask.png")
        return p, p.replace(os.sep, "/")
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mask_edits", f"{hero}_source", "mask.png")
    return p, f"mask_edits/{hero}_source/mask.png"


#: A HAND-MARKED RETOUCH of the COLOUR render - for what is wrong in the render
#: itself, which the mask cannot reach: a streak baked into the texture, a
#: crease in the mesh. tools/blender/mask_edits/<id>_colour_edit.png, found by
#: convention from the colour output's own filename (`<id>.png`), or named
#: outright. Only WHERE is read from it; the colour is recomputed from the skin
#: around it - colour_edit.py has how and why. Absent is today: nothing is
#: read, nothing is written. Checked against the same <id>_source/ frame as the
#: mask overlay, with the same tolerance, so it needs --mask.
COLOUR_EDIT = opt("--colour-edit", "")
#: SKIN SMOOTH: the light on the SKIN smoothed, the texture kept - for a mesh
#: whose faces show as hard-edged planes of light across the face (dagerna,
#: 2026-09-28). The value is the blur's sigma in px; skin_smooth.py has how and
#: why. It costs a second render, of the unlit albedo from the same camera,
#: and it needs --mask, because the mask is what says where the skin is and
#: nothing that is not skin may move. SKIN TONE: `brightness,warmth` on the
#: same skin weight.
#:
#: PER CHARACTER, FROM THE CONFIG, like avatar_specular: `avatar_skin_smooth`
#: (a number) and `avatar_skin_tone` ({"brightness": b, "warmth": w}). An
#: explicit flag wins over the config, and `--skin-smooth 0` / `--skin-tone
#: 1,0` switch a configured one off. Absent is today: no albedo pass, no
#: pixel read, nothing written.
SKIN_SMOOTH_ARG = opt("--skin-smooth", "")
SKIN_TONE_ARG = opt("--skin-tone", "")
#: FACE MESH SMOOTH: a Smooth modifier on the head's MESH, weighted to a ball
#: in the Head bone's own space and falling to 0 at its edge - for a mesh whose
#: face itself is broken, not only lit badly. Measured on ryass (2026-09-29):
#: his left cheek (the viewer's left) is a few huge flat triangles with strands
#: of hair fused into it as thin blades, a clay render shows it, and no 2D pass
#: can take a blade out of a cheek. The whole character is ONE connected mesh -
#: glasses, hair and face - so the ball is what keeps the glasses and the eyes
#: out of it: pick it so that they sit at its edge, where the weight is ~0.
#:
#: `--face-mesh-smooth N` is the repeat count (factor 1.0); 0 or absent is
#: today and runs no code. `--face-mesh-smooth-ball x,y,z,r` is the ball, in
#: metres, Head-bone space (x to the character's left = the viewer's right at
#: yaw 0, y up, z forward). Per character from the config as
#: `avatar_face_mesh_smooth: {"repeat": N, "ball": [x, y, z, r]}`; a flag wins.
#: The mesh changes for the colour AND the mask pass alike, in memory only - the
#: .blend on disk is never written.
FACE_MESH_SMOOTH_ARG = opt("--face-mesh-smooth", "")
FACE_MESH_BALL_ARG = opt("--face-mesh-smooth-ball", "")
#: FACE TEXTURE BLUR: the base-colour TEXTURE blurred on the faces inside the
#: face-mesh-smooth ball, for this render only. Smoothing the mesh takes the
#: blades of hair out of ryass's cheek as SHAPE; the texture still carries faint
#: streaks along the same blades, and they show as soon as the cheek is flat
#: (measured 2026-09-29, "FIX 2"). It needs the ball - the ball says where - and
#: it is weighted like the smoothing: full at the centre, nothing at the edge.
#: `--face-tex-blur S` or `S,W`: S is the sigma in TEXELS of the texture, W the
#: smallest ball weight a face needs to be blurred at all (default 0.15). Per
#: character from the config as `avatar_face_tex_blur: {"sigma": S, "min_weight":
#: W}`; a flag wins. Absent is today and runs no code. The image is changed in
#: memory only - neither the texture file nor the .blend is ever written.
FACE_TEX_BLUR_ARG = opt("--face-tex-blur", "")

cfg = json.load(open(CONFIG))
if SKIN_SMOOTH_ARG != "":
    SKIN_SMOOTH, SKIN_SMOOTH_FROM = float(SKIN_SMOOTH_ARG), "--skin-smooth"
elif cfg.get("avatar_skin_smooth") is not None:
    SKIN_SMOOTH, SKIN_SMOOTH_FROM = float(cfg["avatar_skin_smooth"]), "config avatar_skin_smooth"
else:
    SKIN_SMOOTH, SKIN_SMOOTH_FROM = 0.0, None
if SKIN_TONE_ARG != "":
    _b, _w = (float(v) for v in SKIN_TONE_ARG.split(","))
    SKIN_TONE, SKIN_TONE_FROM = {"brightness": _b, "warmth": _w}, "--skin-tone"
elif cfg.get("avatar_skin_tone") is not None:
    _t = cfg["avatar_skin_tone"]
    SKIN_TONE = {"brightness": float(_t.get("brightness", 1.0)), "warmth": float(_t.get("warmth", 0.0))}
    SKIN_TONE_FROM = "config avatar_skin_tone"
else:
    SKIN_TONE, SKIN_TONE_FROM = {"brightness": 1.0, "warmth": 0.0}, None
if SKIN_SMOOTH < 0:
    raise SystemExit(f"STOP: skin smooth {SKIN_SMOOTH} ({SKIN_SMOOTH_FROM}) is negative")
SKIN_ON = SKIN_SMOOTH > 0 or SKIN_TONE != {"brightness": 1.0, "warmth": 0.0}
if SKIN_ON and not MASK_OUT:
    raise SystemExit("STOP: skin smooth/tone needs --mask: the mask is what says where the skin is")
_fms = cfg.get("avatar_face_mesh_smooth") or {}
if FACE_MESH_SMOOTH_ARG != "":
    FACE_MESH_SMOOTH, FACE_MESH_FROM = int(float(FACE_MESH_SMOOTH_ARG)), "--face-mesh-smooth"
elif _fms:
    FACE_MESH_SMOOTH, FACE_MESH_FROM = int(_fms.get("repeat", 0)), "config avatar_face_mesh_smooth"
else:
    FACE_MESH_SMOOTH, FACE_MESH_FROM = 0, None
if FACE_MESH_BALL_ARG != "":
    FACE_MESH_BALL = [float(v) for v in FACE_MESH_BALL_ARG.split(",")]
else:
    FACE_MESH_BALL = [float(v) for v in (_fms.get("ball") or [])]
if FACE_MESH_SMOOTH < 0:
    raise SystemExit(f"STOP: face mesh smooth {FACE_MESH_SMOOTH} ({FACE_MESH_FROM}) is negative")
if FACE_MESH_SMOOTH and (len(FACE_MESH_BALL) != 4 or FACE_MESH_BALL[3] <= 0):
    raise SystemExit(f"STOP: face mesh smooth ({FACE_MESH_FROM}) needs a ball x,y,z,r with r > 0, "
                     f"got {FACE_MESH_BALL}: without one it would smooth the glasses and the eyes too")
_ftb = cfg.get("avatar_face_tex_blur") or {}
if FACE_TEX_BLUR_ARG != "":
    _v = [float(v) for v in FACE_TEX_BLUR_ARG.split(",")]
    FACE_TEX_BLUR, FACE_TEX_MIN, FACE_TEX_FROM = _v[0], (_v[1] if len(_v) > 1 else 0.15), "--face-tex-blur"
elif _ftb:
    FACE_TEX_BLUR, FACE_TEX_MIN = float(_ftb.get("sigma", 0.0)), float(_ftb.get("min_weight", 0.15))
    FACE_TEX_FROM = "config avatar_face_tex_blur"
else:
    FACE_TEX_BLUR, FACE_TEX_MIN, FACE_TEX_FROM = 0.0, 0.15, None
if FACE_TEX_BLUR < 0:
    raise SystemExit(f"STOP: face tex blur {FACE_TEX_BLUR} ({FACE_TEX_FROM}) is negative")
if FACE_TEX_BLUR and not FACE_MESH_SMOOTH:
    raise SystemExit(f"STOP: face tex blur ({FACE_TEX_FROM}) needs the face-mesh-smooth ball: "
                     f"the ball is what says which part of the texture")
if SPECULAR_ARG != "":
    SPECULAR, SPECULAR_FROM = float(SPECULAR_ARG), "--specular"
elif cfg.get("avatar_specular") is not None:
    SPECULAR, SPECULAR_FROM = float(cfg["avatar_specular"]), "config avatar_specular"
else:
    SPECULAR, SPECULAR_FROM = None, None
_idle_jobs = [j for j in (cfg.get("jobs") or []) if j.get("out") == "idle" and j.get("src")]
if ACTION_ARG:
    ACTION, ACTION_FROM = ACTION_ARG, "--action"
elif _idle_jobs:
    ACTION, ACTION_FROM = _idle_jobs[0]["src"], "config idle job"
else:
    ACTION, ACTION_FROM = "mixamo.com", "default (the config names no idle job)"
bpy.ops.wm.open_mainfile(filepath=cfg["base_blend"])
scn = bpy.context.scene
ns = {}
exec(compile(open(cfg["camera_script"]).read(), cfg["camera_script"], "exec"), ns)
ns["_lights"]()
if RIM:
    # A fourth SUN, behind and above, pointing back at the camera side. The
    # three in sprite_cam_v6 are left exactly as they are; this is an addition,
    # so turning it off is removing one object rather than restoring three.
    _rd = bpy.data.lights.new("SPR_RIM_EXTRA", type="SUN")
    _ro = bpy.data.objects.new("SPR_RIM_EXTRA", _rd)
    scn.collection.objects.link(_ro)
    _rd.energy = RIM
    _rd.angle = math.radians(6)
    _rd.color = tuple(float(v) for v in RIM_COLOR.split(","))
    _ro.rotation_euler = (math.radians(118), 0, math.radians(196))
    print(f"AVATAR::rim::energy {RIM} colour {RIM_COLOR}")

if AO:
    scn.eevee.use_raytracing = True
    try:
        scn.eevee.fast_gi_ray_count = max(1, AO)
    except Exception:
        pass
    print(f"AVATAR::ao::raytracing on, fast GI rays {AO}")

if HDRI:
    _wdir = os.path.join(bpy.utils.system_resource("DATAFILES"), "studiolights", "world")
    _wp = os.path.join(_wdir, HDRI if HDRI.endswith(".exr") else HDRI + ".exr")
    if not os.path.exists(_wp):
        raise SystemExit(f"STOP: --hdri {HDRI} is not in {_wdir}. Nothing is downloaded; "
                         f"available: {', '.join(sorted(f[:-4] for f in os.listdir(_wdir) if f.endswith('.exr')))}")
    _w = scn.world or bpy.data.worlds.new("AVATAR_WORLD")
    scn.world = _w
    _w.use_nodes = True
    _nt = _w.node_tree
    _nt.nodes.clear()
    _out = _nt.nodes.new("ShaderNodeOutputWorld")
    _bg = _nt.nodes.new("ShaderNodeBackground")
    _env = _nt.nodes.new("ShaderNodeTexEnvironment")
    _env.image = bpy.data.images.load(_wp)
    _bg.inputs["Strength"].default_value = HDRI_STRENGTH
    _nt.links.new(_env.outputs["Color"], _bg.inputs["Color"])
    _nt.links.new(_bg.outputs["Background"], _out.inputs["Surface"])
    print(f"AVATAR::hdri::{os.path.basename(_wp)} strength {HDRI_STRENGTH}")

if FLATTEN:
    # The three suns are SPR_KEY / SPR_FILL / SPR_RIM, made by the line above
    # at fixed world rotations. Flattening is a RATIO change, not a rotation:
    # the key comes down and the fill comes up, so the shape stays lit from the
    # same side and only the depth of the shadow moves.
    _key = bpy.data.objects.get("SPR_KEY")
    _fill = bpy.data.objects.get("SPR_FILL")
    if _key and _fill:
        _k0, _f0 = _key.data.energy, _fill.data.energy
        _key.data.energy = _k0 * (1.0 - 0.55 * FLATTEN)
        _fill.data.energy = _f0 + (_k0 - _f0) * 0.75 * FLATTEN
        print(f"AVATAR::flat_light::key {_k0:.2f}->{_key.data.energy:.2f}  "
              f"fill {_f0:.2f}->{_fill.data.energy:.2f}")

if SPECULAR is not None:
    # Every material on a rendered mesh, once each, whatever its slot count.
    _spec_seen = set()
    for _ob in bpy.data.objects:
        if _ob.type != "MESH" or _ob.hide_render:
            continue
        for _slot in _ob.material_slots:
            _m = _slot.material
            if _m is None or not _m.use_nodes or _m.name in _spec_seen:
                continue
            _spec_seen.add(_m.name)
            for _n in _m.node_tree.nodes:
                if _n.type != "BSDF_PRINCIPLED":
                    continue
                _s = _n.inputs["Specular IOR Level"]
                if _s.links:
                    print(f"AVATAR::specular::{_m.name} is driven by "
                          f"{_s.links[0].from_node.type}, left as it is")
                    continue
                print(f"AVATAR::specular::{_m.name} {_s.default_value:.2f} -> {SPECULAR:.2f} ({SPECULAR_FROM})")
                _s.default_value = SPECULAR
ns["_render_settings"]()
scn.render.film_transparent = True
bpy.context.view_layer.update()   # matrix_world is identity until the view layer is evaluated

def drop_loose_part(spec):
    """Delete one connected island of a mesh, in memory only.

    The parts are ordered by vertex count descending and then by their lowest
    vertex index, which is what makes `:0` a stable name for a thing rather
    than for whatever bmesh happened to walk first.
    """
    import bmesh
    name, _, which = spec.rpartition(":")
    ob = bpy.data.objects.get(name)
    if ob is None or ob.type != "MESH":
        raise SystemExit(f"STOP: --hide-part names {name!r}, which is not a mesh in this file")
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    seen, parts = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, comp = [v], []
        seen.add(v.index)
        while stack:
            u = stack.pop()
            comp.append(u.index)
            for e in u.link_edges:
                w = e.other_vert(u)
                if w.index not in seen:
                    seen.add(w.index)
                    stack.append(w)
        parts.append(sorted(comp))
    parts.sort(key=lambda c: (-len(c), c[0]))
    n = int(which)
    if not 0 <= n < len(parts):
        raise SystemExit(f"STOP: --hide-part asks for part {n} of {name}, which has {len(parts)}")
    doomed = set(parts[n])
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index in doomed], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    print(f"AVATAR::hide_part::{name} part {n} of {len(parts)}, {len(doomed)} vertices dropped")


if HIDE_PART:
    drop_loose_part(HIDE_PART)
    bpy.context.view_layer.update()

if HIDE_OBJECT:
    _ob = bpy.data.objects.get(HIDE_OBJECT)
    if _ob is None or _ob.type != "MESH":
        raise SystemExit(f"STOP: --hide-object names {HIDE_OBJECT!r}, which is not a mesh in this file")
    print(f"AVATAR::hide_object::{HIDE_OBJECT}, {len(_ob.data.vertices)} vertices")
    bpy.data.objects.remove(_ob, do_unlink=True)
    bpy.context.view_layer.update()

rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
P = rig.pose.bones
R = rig.matrix_world
if ACTION not in bpy.data.actions:
    raise SystemExit(
        f"STOP: the pose take is {ACTION!r} ({ACTION_FROM}) but this .blend has no such "
        f"action. It has: {', '.join(sorted(a.name for a in bpy.data.actions))}. "
        f"Pass --action with one of them.")
act = bpy.data.actions[ACTION]
print(f"AVATAR::action::{ACTION} ({ACTION_FROM})")
FRONT_YAW = -math.radians(float(ns["YAW_ENEMY"]) + float(cfg.get("face_fix", 0.0)))
TO_CAM = Matrix.Rotation(-FRONT_YAW, 3, "Z")     # world -> the battle-front frame (camera at -Y)


def W(bn):
    return R @ P[bn].head


def face_axis():
    m = R @ P["mixamorig:Head"].matrix
    return (TO_CAM @ Vector(m.col[2][:3])).normalized()


def pitch():
    return math.degrees(math.asin(max(-1.0, min(1.0, face_axis().z))))


def yaw():
    f = face_axis()
    return math.degrees(math.atan2(f.x, -f.y))


def head_up():
    """The head's own up axis, in the camera's frame.

    Column 1 and not column 2: col[2] is what `face_axis` reads as the
    direction the face looks, so col[1] is the one that runs up the skull.
    """
    m = R @ P["mixamorig:Head"].matrix
    return (TO_CAM @ Vector(m.col[1][:3])).normalized()


def head_fwd_world():
    """The same facing direction as `face_axis`, but left in WORLD space -
    `turn` rotates about a world axis, and rolling means rotating about the
    axis the head is looking along."""
    m = R @ P["mixamorig:Head"].matrix
    return Vector(m.col[2][:3]).normalized()


def roll():
    """How far the head leans sideways, degrees, positive with the crown to the
    RIGHT of the picture.

    Measured in the picture's own plane: the head's up axis with its towards-
    the-camera component dropped, against the screen's up (+Z). A head that is
    level reads 0 whatever its pitch and yaw are, which is what makes this the
    third knob rather than a correction to the other two.
    """
    u = head_up()
    return math.degrees(math.atan2(u.x, u.z))


def chest_yaw():
    s = TO_CAM @ (W("mixamorig:LeftArm") - W("mixamorig:RightArm"))
    # positive when the LEFT shoulder is nearer the camera, i.e. the chest faces -X
    return -math.degrees(math.atan2(-s.y, s.x))


def turn(bn, axis_world, deg):
    h = W(bn)
    pb = P[bn]
    world = R @ pb.matrix
    rot = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, axis_world) @ Matrix.Translation(-h)
    pb.matrix = R.inverted() @ (rot @ world)
    bpy.context.view_layer.update()


def solve(measure, target, bn, axis_world):
    sign = 1.0
    for _ in range(8):
        err = target - measure()
        if abs(err) < 0.05:
            break
        turn(bn, axis_world, sign * err)
        if abs(target - measure()) > abs(err):
            turn(bn, axis_world, -2 * sign * err)
            sign = -sign
    return measure()


# 1. the frame whose head is highest
rig.animation_data.action = act
if act.slots:
    rig.animation_data.action_slot = act.slots[0]
f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
if RANGE:
    f0, f1 = max(f0, RANGE[0]), min(f1, RANGE[1])
if POSE_FRAME:
    if not f0 <= POSE_FRAME <= f1:
        raise SystemExit(f"STOP: --pose-frame {POSE_FRAME} is outside the action's {f0}..{f1}")
    scn.frame_set(POSE_FRAME)
    frame, frame_pitch = POSE_FRAME, pitch()
    print(f"AVATAR::pose_frame::{POSE_FRAME} chosen by hand, head pitch {frame_pitch:.1f}")
else:
    best = None
    for f in range(f0, f1 + 1):
        scn.frame_set(f)
        p = pitch()
        if best is None or p > best[1]:
            best = (f, p)
    frame, frame_pitch = best
# 2. freeze it
scn.frame_set(frame)
bpy.context.view_layer.update()
basis = {pb.name: pb.matrix_basis.copy() for pb in P}
rig.animation_data.action = None
for pb in P:
    pb.matrix_basis = basis[pb.name]
bpy.context.view_layer.update()
side_axis = Matrix.Rotation(FRONT_YAW, 3, "Z") @ Vector((1, 0, 0))
up_axis = Vector((0, 0, 1))
# 3. set the face's pitch
#    HEAD_PITCH alone, which defaults to 0 - the level face this step has
#    always solved for. The camera's own pitch is deliberately NOT in here;
#    see --cam-pitch's note about the key light.
FACE_PITCH = HEAD_PITCH
if not KEEP_POSE:
    solve(pitch, FACE_PITCH, "mixamorig:Head", side_axis)
# 4. square the camera to the chest, and the face to the camera
#    CAM_YAW orbits the camera off that square-on position and HEAD_YAW says
#    where the face should point relative to wherever the camera ended up, so
#    the two are independent: the camera can walk round a face that keeps
#    looking at it, or round one that keeps looking where the body points.
# --keep-pose stands the camera where the config's own FRONT view renders the
# sprites (`views.front`, 0 for a monster), not at YAW_ENEMY's 340, which is 20
# degrees round from it and only ever looked square because the chest solve
# turned the camera back
cam_rel = (math.degrees(-math.radians(float((cfg.get("views") or {}).get("front", ns["YAW_ENEMY"])) + float(cfg.get("face_fix", 0.0))) - FRONT_YAW)
           if KEEP_POSE else chest_yaw())
if not KEEP_POSE:
    solve(yaw, cam_rel + CAM_YAW + HEAD_YAW, "mixamorig:Head", up_axis)
    solve(pitch, FACE_PITCH, "mixamorig:Head", side_axis)
# 5. take the sideways lean out, LAST, about the axis the face looks along -
#    which leaves the pitch and the yaw above exactly where they were.
roll_before = roll()
if KEEP_POSE:
    print(f"AVATAR::keep_pose::frame {frame} as its take holds it - head pitch {pitch():+.1f}, roll {roll_before:+.1f}")
elif AUTO_HEAD_ROLL:
    solve(roll, HEAD_ROLL, "mixamorig:Head", head_fwd_world())
    print(f"AVATAR::head_roll::auto {roll_before:+.1f} -> {roll():+.1f} (target {HEAD_ROLL:+.1f})")
elif HEAD_ROLL:
    turn("mixamorig:Head", head_fwd_world(), HEAD_ROLL)
    print(f"AVATAR::head_roll::by hand {roll_before:+.1f} -> {roll():+.1f} ({HEAD_ROLL:+.1f} degrees)")
else:
    print(f"AVATAR::head_roll::measured {roll_before:+.1f}, not corrected")

face_mesh_report = None
if FACE_MESH_SMOOTH:
    # AFTER THE POSE, so the ball is measured on the head as it will be drawn,
    # and BEFORE the framing probe, so the square is fitted to the smoothed head.
    _Hi = (rig.matrix_world @ rig.pose.bones["mixamorig:Head"].matrix).inverted()
    _c = Vector(FACE_MESH_BALL[:3])
    _r = FACE_MESH_BALL[3]
    _dg = bpy.context.evaluated_depsgraph_get()
    face_mesh_report = {"repeat": FACE_MESH_SMOOTH, "ball": FACE_MESH_BALL, "from": FACE_MESH_FROM, "meshes": {}}
    for _ob in [o for o in scn.objects if o.type == "MESH" and not o.hide_render]:
        _ev = _ob.evaluated_get(_dg).to_mesh()
        _w = {}
        for _v in _ev.vertices:
            _d = ((_Hi @ (_ob.matrix_world @ _v.co)) - _c).length
            if _d < _r:
                _w[_v.index] = (1.0 - _d / _r) ** 2
        _ob.evaluated_get(_dg).to_mesh_clear()
        if not _w:
            continue
        _vg = _ob.vertex_groups.new(name="AVATAR_FACE_MESH_SMOOTH")
        for _i, _wt in _w.items():
            _vg.add([_i], _wt, "REPLACE")
        _m = _ob.modifiers.new("AVATAR_FACE_MESH_SMOOTH", "SMOOTH")
        _m.factor, _m.iterations, _m.vertex_group = 1.0, FACE_MESH_SMOOTH, _vg.name
        face_mesh_report["meshes"][_ob.name] = len(_w)
    if not face_mesh_report["meshes"]:
        raise SystemExit(f"STOP: face mesh smooth ball {FACE_MESH_BALL} holds no vertex of any mesh - "
                         f"it is not on this head")
    bpy.context.view_layer.update()
    print(f"AVATAR::face_mesh_smooth::x{FACE_MESH_SMOOTH} ball {FACE_MESH_BALL} ({FACE_MESH_FROM}): "
          + ", ".join(f"{k} {n} verts" for k, n in face_mesh_report["meshes"].items()))

#: The bytes a mask may hold, and what each one means. The mask's GREEN is the
#: step, and the shader reads it as `g > 0.05 ? floor(g*10+0.5) : 6`, so each
#: step is a BAND and the value below is the middle of it. RED is the skin
#: flag. Anything else in an overlay is a mistake that would render as some
#: other step, silently, so it is refused rather than rounded.
MASK_EDIT_COLOURS = {
    (0, 26, 0): "step 1 - hair",
    (0, 51, 0): "step 2 - eyes",
    (0, 77, 0): "step 3 - beard",
    (0, 102, 0): "step 4 - ornaments",
    (0, 128, 0): "step 5 - trims",
    (0, 0, 0): "step 6 - the costume proper, the default",
    (255, 0, 0): "skin - never recolour",
    (255, 255, 0): "a protected prop",
    (0, 179, 0): "glasses frames - step 7, drawn on their own stops by rampCanvas.ts (FRAME_MASK)",
}


def apply_mask_edit(mask_png, edit_png):
    """Lay the hand-painted overlay over the rendered mask, in place.

    Only the overlay's OPAQUE pixels win; everything transparent leaves the
    render alone. The result is written back to the mask's own path, so what
    ships is one file and the game is unchanged.
    """
    import numpy as _np
    m = bpy.data.images.load(mask_png)
    e = bpy.data.images.load(edit_png)
    for _i in (m, e):
        try:
            _i.colorspace_settings.name = "Non-Color"
        except Exception:
            pass
    if tuple(e.size) != tuple(m.size):
        raise SystemExit(
            f"STOP: {os.path.basename(edit_png)} is {e.size[0]}x{e.size[1]} but the mask is "
            f"{m.size[0]}x{m.size[1]}. An overlay is pixel-for-pixel over one render; a "
            f"different size would slide the correction across the face.")
    w, h = m.size
    ma = _np.array(m.pixels[:], dtype=_np.float32).reshape(h, w, 4)
    ea = _np.array(e.pixels[:], dtype=_np.float32).reshape(h, w, 4)
    hit = ea[..., 3] > 0.5

    # IS THIS EVEN THE RIGHT FRAME. The overlay carries no face of its own, so
    # it cannot be checked against directly; what CAN be checked is the mask
    # under it against the mask the overlay was drawn over, which is recorded
    # as mask_edits/<id>_source/mask.png. Both are the same camera or they are
    # not. See mask_shift.py for why this reads the skin channel and not the
    # silhouette; the failure it exists for reported success and put two irises
    # on a brow.
    _base = os.path.basename(mask_png)
    _hero = _base[:-len("_mask.png")] if _base.endswith("_mask.png") else os.path.splitext(_base)[0]
    _source_mask, _source_label = frame_source_mask(_hero)
    if MASK_EDIT_TOLERANCE and os.path.exists(_source_mask):
        _r = bpy.data.images.load(_source_mask)
        try:
            _r.colorspace_settings.name = "Non-Color"
        except Exception:
            pass
        if tuple(_r.size) != (w, h):
            raise SystemExit(
                f"STOP: {_source_mask} is {_r.size[0]}x{_r.size[1]} but this render is {w}x{h}.")
        _ra = _np.array(_r.pixels[:], dtype=_np.float32).reshape(h, w, 4)
        bpy.data.images.remove(_r)
        # [::-1] BECAUSE BLENDER'S PIXELS ARE BOTTOM-UP. Row 0 of `image.pixels`
        # is the bottom of the picture, so a correlation done on them straight
        # returns a dy whose sign is upside down - and the message says "higher"
        # and "lower" out loud, which makes that a wrong instruction rather than
        # a wrong number. Flipping both puts dy back in picture coordinates,
        # where it agrees with mask_shift's own selftest and with what the
        # developer sees.
        _to8 = lambda x: _np.rint(_np.clip(x[::-1], 0.0, 1.0) * 255.0).astype(_np.uint8)
        _dx, _dy, _sharp = _mask_shift.check(
            _to8(ma), _to8(_ra), _source_label,
            tolerance=MASK_EDIT_TOLERANCE)
        print(f"AVATAR::mask_frame::matches its source pair, offset {_dx:+d},{_dy:+d} px "
              f"(tolerance {MASK_EDIT_TOLERANCE}, peak {_sharp:.0f} sigma)")
    # NO COLOUR MANAGEMENT, either way. A mask byte is a NUMBER - the step -
    # not a colour anybody looks at, so both images are read as Non-Color and
    # the bytes come back as they were painted. Reading the overlay as sRGB and
    # converting was the first version of this, and #001A00 came back as
    # #005A00: the conversion was applied to a value that had never been
    # converted, and the guard below caught it.
    rgb = _np.rint(_np.clip(ea[..., :3], 0.0, 1.0) * 255.0).astype(_np.int32)
    used = set(map(tuple, rgb[hit].reshape(-1, 3).tolist()))
    bad = sorted(used - set(MASK_EDIT_COLOURS))
    if bad:
        legend = (chr(10) + "  ").join(
            "#%02X%02X%02X  %s" % (r, g, b, n) for (r, g, b), n in MASK_EDIT_COLOURS.items())
        raise SystemExit(
            "STOP: %s paints %d colour(s) that are not a step: %s%s."
            % (os.path.basename(edit_png), len(bad),
               ", ".join("#%02X%02X%02X" % c for c in bad[:6]),
               " ..." if len(bad) > 6 else "")
            + chr(10) + "A mask byte IS the step, so a colour that is nearly right is a "
              "different part of the costume. Allowed:" + chr(10) + "  " + legend)
    ma[hit, :3] = ea[hit, :3]
    ma[hit, 3] = 1.0
    m.pixels = ma.reshape(-1).tolist()
    m.file_format = "PNG"
    m.filepath_raw = mask_png
    m.save()
    bpy.data.images.remove(m)
    bpy.data.images.remove(e)
    print(f"AVATAR::mask_edit::{os.path.basename(edit_png)} laid over {int(hit.sum())} pixels")
    return int(hit.sum())


cam_data = bpy.data.cameras.new("AVATAR_CAM")
cam_data.type = "ORTHO"
cam = bpy.data.objects.new("AVATAR_CAM", cam_data)
scn.collection.objects.link(cam)
scn.camera = cam
cam_yaw = FRONT_YAW + math.radians(cam_rel) + math.radians(CAM_YAW)
cam_pitch = math.radians(CAM_PITCH)
# The width of the frame AT THE HEAD, whatever kind of camera is drawing it.
# For the orthographic camera that is ortho_scale and it is exact everywhere;
# for a perspective one it is exact at the plane the camera was aimed at, and
# to_px is only ever asked about bones inside the head, so that is the plane.
frame_w = 0.0
#: How far `place` last stood the camera back from what it was aiming at. It
#: was the constant 3.0 while the camera was always orthographic; a
#: perspective one is set back by whatever its own field of view needs, and it
#: differs between the probe pass and the final one because their frames do.
cam_dist = 0.0


def eye_dir():
    """Unit vector from the head TOWARDS the camera."""
    return Vector((math.sin(cam_yaw) * math.cos(cam_pitch),
                   -math.cos(cam_yaw) * math.cos(cam_pitch),
                   math.sin(cam_pitch)))


def place(centre, scale, res, res_y=None):
    global frame_w, cam_dist
    frame_w = scale
    # A non-square frame is sized by its WIDTH: sensor_fit HORIZONTAL makes
    # ortho_scale (and the lens's angle) span resolution_x, whichever side is
    # longer. The square path never sets it, so it renders as it always did.
    if res_y is not None:
        cam_data.sensor_fit = "HORIZONTAL"
    # A perspective camera is pulled back to the distance that makes its frame
    # the same rectangle the orthographic one would have drawn, so switching
    # lenses re-frames nothing and only changes the foreshortening.
    if PERSP:
        cam_data.type = "PERSP"
        cam_data.sensor_fit = "HORIZONTAL"
        cam_data.angle = math.radians(PERSP)
        dist = scale / (2.0 * math.tan(cam_data.angle / 2.0))
    else:
        cam_data.ortho_scale = scale
        dist = 3.0
    cam_dist = dist
    cam.location = centre + eye_dir() * dist
    cam.rotation_euler = (math.radians(90) - cam_pitch, 0, cam_yaw)
    if CAM_ROLL:
        # about the camera's own Z, which is its line of sight; turning the
        # camera clockwise turns the picture counter-clockwise, hence the minus
        bpy.context.view_layer.update()
        cam.matrix_world = cam.matrix_world @ Matrix.Rotation(-math.radians(CAM_ROLL), 4, "Z")
    scn.render.resolution_x = res
    scn.render.resolution_y = res if res_y is None else res_y
    scn.render.resolution_percentage = 100
    bpy.context.view_layer.update()


def to_px(p, res):
    M = cam.matrix_world
    right, up = Vector(M.col[0][:3]), Vector(M.col[1][:3])
    s = frame_w
    d = p - cam.location
    return (d.dot(right) / s + 0.5) * res, (0.5 - d.dot(up) / s) * res


full_body_report = None
if not FULL_BODY:
    # pass 1: a generous framing, only to find the hair's top edge and the face's centre in the alpha
    top_b, head_j = W("mixamorig:HeadTop_End"), W("mixamorig:Head")
    PROBE = 768
    place(Vector((head_j.x, head_j.y, (top_b.z + head_j.z) / 2)), 0.62 * (top_b - head_j).length / 0.26, PROBE)
    probe_path = os.path.splitext(OUT_PNG)[0] + ".__probe.png"
    scn.render.filepath = probe_path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(probe_path)
    px = list(img.pixels)
    alpha = lambda x, y: px[((PROBE - 1 - y) * PROBE + x) * 4 + 3]
    hx, _ = to_px(top_b, PROBE)
    jx, jy = to_px(head_j, PROBE)
    hair_top = next(y for y in range(PROBE) if any(alpha(x, y) > 0.5 for x in range(max(0, int(hx) - 60), min(PROBE, int(hx) + 60))))
    chin = jy + 0.031 * (jy - hair_top)
    cols = [x for y in range(hair_top, int(chin), 3) for x in range(PROBE) if alpha(x, y) > 0.5]
    face_cx = sorted(cols)[len(cols) // 2]
    if CENTER_FACE:
        # The head bone runs up the middle of the skull, so a point on it projects
        # onto the face's own centre line whatever the camera is doing. Taken at
        # 45% of the way from the joint to the hair's top, which is about eye
        # height - the line is not vertical on screen once the camera has yaw, so
        # WHERE on it is sampled matters.
        eye_h = head_j + (top_b - head_j) * 0.45
        face_cx = to_px(eye_h, PROBE)[0]
        print(f"AVATAR::center_face::centroid {sorted(cols)[len(cols) // 2]} -> centre line {face_cx:.1f}")
    bpy.data.images.remove(img)
    os.remove(probe_path)
    # pass 2: exactly the K1 square, rendered at its final size (no resampling afterwards)
    M = cam.matrix_world
    right, up = Vector(M.col[0][:3]), Vector(M.col[1][:3])
    units_per_px = frame_w / PROBE
    head_h = chin - hair_top
    # 0.66 is the share of the square the head takes, and ZOOM divides into it, so
    # 1.0 leaves the arithmetic exactly as it was (0.66 * 1.0 is 0.66 in IEEE).
    side = head_h / (0.66 * ZOOM)
    top = hair_top - 0.10 * side
    # CAM_HEIGHT slides the square along the camera's up axis, in units of its own
    # side; pixel y grows downward, so raising the crop subtracts. Framing only -
    # the camera keeps pointing at the same place from the same place.
    centre_px = (face_cx, top + side / 2 - CAM_HEIGHT * side)
    if CENTER_ON:
        _hb = P["mixamorig:Head"]
        _rest = Vector(tuple(float(v) for v in CENTER_ON.split(",")))
        _posed = R @ _hb.matrix @ _hb.bone.matrix_local.inverted() @ R.inverted() @ _rest
        centre_px = to_px(_posed, PROBE)
        print(f"AVATAR::center_on::{CENTER_ON} -> probe px ({centre_px[0]:.1f}, {centre_px[1]:.1f})")
    centre = cam.location + right * (centre_px[0] - PROBE / 2) * units_per_px - up * (centre_px[1] - PROBE / 2) * units_per_px
    # ...which is a point on the camera's own image plane, so step back off it by
    # exactly what `place` stepped forward - not by the old hard-coded 3.0, which
    # stopped being the answer the moment a lens could choose its own distance.
    centre = centre - eye_dir() * cam_dist
    place(centre, side * units_per_px, SIZE)
else:
    # FULL BODY. A probe square around the whole figure finds its top, the
    # soles under its feet and the feet's own centre line; the final frame is
    # then placed so those land where FULL_BODY promises.
    import numpy as _np
    _feet = [W(b) for b in ("mixamorig:LeftToeBase", "mixamorig:RightToeBase") if b in P] \
        or [W(b) for b in ("mixamorig:LeftFoot", "mixamorig:RightFoot") if b in P]
    if not _feet:
        raise SystemExit("STOP: --full-body needs the feet: no mixamorig ToeBase or Foot bones in this rig")
    _top_b = W("mixamorig:HeadTop_End")
    _low = min(f.z for f in _feet)
    _mid = sum(_feet, Vector()) / len(_feet)
    PROBE = 1024
    place(Vector((_mid.x, _mid.y, (_top_b.z + _low) / 2)), 1.7 * (_top_b.z - _low), PROBE)
    probe_path = os.path.splitext(OUT_PNG)[0] + ".__probe.png"
    scn.render.filepath = probe_path
    bpy.ops.render.render(write_still=True)
    _img = bpy.data.images.load(probe_path)
    _a = _np.array(_img.pixels[:], dtype=_np.float32).reshape(PROBE, PROBE, 4)[::-1, :, 3] > 0.5
    bpy.data.images.remove(_img)
    os.remove(probe_path)
    _ys, _xs = _np.nonzero(_a)
    if not len(_ys):
        raise SystemExit("STOP: --full-body probe drew nothing - the figure is not in front of the camera")
    _fx, _ = to_px(_mid, PROBE)
    _fig_top = int(_ys.min())
    # the SOLES: the lowest drawn row under the FEET, not under anything else -
    # a cape or a staff can hang lower than the feet and must not set the
    # floor. Looked for in a window round EACH foot's own projection: the
    # columns between two planted feet hold only a coat hem or the inner legs,
    # and on flena and ryass that put the "soles" at the knee.
    _half = max(8, int(0.06 * (_ys.max() - _fig_top)))
    _sole = 0
    for _f in _feet:
        _x = int(to_px(_f, PROBE)[0])
        _cols = _a[:, max(0, _x - _half):min(PROBE, _x + _half)]
        _rows = _np.nonzero(_cols.any(axis=1))[0]
        if len(_rows):
            _sole = max(_sole, int(_rows.max()))
    units_per_px = frame_w / PROBE
    _head = to_px(_top_b, PROBE)[1]
    _u = (_sole - _head) * units_per_px / (FB_H * (1 - FULL_BODY_MARGIN - FULL_BODY_HEAD))
    M = cam.matrix_world
    right, up = Vector(M.col[0][:3]), Vector(M.col[1][:3])
    # the canvas centre in probe pixels: the head line and the soles land
    # where the constants put them, so the centre sits between them by those
    _cy = _head + (0.5 - FULL_BODY_HEAD) * (_sole - _head) / (1 - FULL_BODY_MARGIN - FULL_BODY_HEAD)
    centre = cam.location + right * (_fx - PROBE / 2) * units_per_px - up * (_cy - PROBE / 2) * units_per_px
    centre = centre - eye_dir() * cam_dist
    place(centre, FB_W * _u, FB_W, FB_H)
    # how far the figure reaches past the canvas, in final pixels, per side
    _k = units_per_px / _u
    _reach = {
        "left": round((_fx - _xs.min()) * _k - FB_W / 2, 1),
        "right": round((_xs.max() - _fx) * _k - FB_W / 2, 1),
        "below_soles": round((_ys.max() - _sole) * _k - FB_H * FULL_BODY_MARGIN, 1),
        "above": round((_head - _fig_top) * _k - FB_H * FULL_BODY_HEAD, 1),
    }
    full_body_report = {
        "size": [FB_W, FB_H],
        "feet": [FB_W / 2, round(FB_H * (1 - FULL_BODY_MARGIN), 1)],
        "head": round(FB_H * FULL_BODY_HEAD, 1),
        "top_px": round(FB_H * FULL_BODY_HEAD - (_head - _fig_top) * _k, 1),
        "overflow_px": {k: v for k, v in _reach.items() if v > 0},
    }
    if full_body_report["overflow_px"]:
        print(f"AVATAR::full_body::WARNING the figure reaches past the canvas: {full_body_report['overflow_px']}")
    print(f"AVATAR::full_body::{json.dumps(full_body_report)}")
if OUTLINE:
    # Freestyle rather than an inverted hull: the hull wants a duplicate of a
    # 155k-vertex mesh with flipped normals, and it has to be undone before the
    # mask pass or the mask gets an outline too. Freestyle is a render setting,
    # so turning it off again is one flag.
    scn.render.use_freestyle = True
    vl = bpy.context.view_layer
    vl.use_freestyle = True
    fs = vl.freestyle_settings
    for _ls in list(fs.linesets):
        fs.linesets.remove(_ls)
    ls = fs.linesets.new("AVATAR_OUTLINE")
    # SILHOUETTE and BORDER only. Creases and edge marks would draw the folds
    # of the costume as well, which is a different picture - this is a line
    # round the figure, not an ink pass over it.
    ls.select_silhouette = True
    ls.select_border = True
    ls.select_crease = False
    ls.select_edge_mark = False
    ls.linestyle.color = (0.02, 0.02, 0.03)
    ls.linestyle.thickness = OUTLINE
    print(f"AVATAR::outline::freestyle silhouette+border at {OUTLINE}px")

face_tex_report = None
if FACE_TEX_BLUR:
    # JUST BEFORE THE COLOUR RENDER, on the mesh as it will be drawn - posed and
    # with the smoothing modifier on - so a face's weight is its distance from
    # the ball's centre in the picture that is about to be taken.
    import numpy as _np
    _Hi = (rig.matrix_world @ rig.pose.bones["mixamorig:Head"].matrix).inverted()
    _c = Vector(FACE_MESH_BALL[:3])
    _r = FACE_MESH_BALL[3]
    _dg = bpy.context.evaluated_depsgraph_get()
    face_tex_report = {"sigma": FACE_TEX_BLUR, "min_weight": FACE_TEX_MIN, "from": FACE_TEX_FROM, "images": {}}
    for _ob in [o for o in scn.objects if o.type == "MESH" and not o.hide_render
                and o.name in face_mesh_report["meshes"]]:
        _me = _ob.data
        _ev = _ob.evaluated_get(_dg).to_mesh()
        _vw = [max(0.0, 1 - ((_Hi @ (_ob.matrix_world @ _v.co)) - _c).length / _r) ** 2 for _v in _ev.vertices]
        _ob.evaluated_get(_dg).to_mesh_clear()
        _img = next((n.image for m in _me.materials if m and m.node_tree
                     for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image), None)
        if _img is None or _me.uv_layers.active is None:
            raise SystemExit(f"STOP: face tex blur: {_ob.name} has no image texture or no UV map to blur")
        _W, _H = _img.size
        _uv = _me.uv_layers.active.data
        _mask = _np.zeros((_H, _W), _np.float32)
        _nfaces = 0
        for _p in _me.polygons:
            _ws = [_vw[i] for i in _p.vertices]
            if max(_ws) < FACE_TEX_MIN:
                continue
            _nfaces += 1
            _pts = [(_uv[li].uv[0] * _W, _uv[li].uv[1] * _H) for li in _p.loop_indices]
            for _k in range(1, len(_pts) - 1):
                _tri = [_pts[0], _pts[_k], _pts[_k + 1]]
                _tw = [_ws[0], _ws[_k], _ws[_k + 1]]
                _x0, _x1 = int(max(0, min(q[0] for q in _tri))), int(min(_W - 1, max(q[0] for q in _tri)) + 1)
                _y0, _y1 = int(max(0, min(q[1] for q in _tri))), int(min(_H - 1, max(q[1] for q in _tri)) + 1)
                if _x1 <= _x0 or _y1 <= _y0:
                    continue
                _yy, _xx = _np.mgrid[_y0:_y1, _x0:_x1] + 0.5
                (_ax, _ay), (_bx, _by), (_cx, _cy) = _tri
                _den = (_by - _cy) * (_ax - _cx) + (_cx - _bx) * (_ay - _cy)
                if abs(_den) < 1e-9:
                    continue
                _l1 = ((_by - _cy) * (_xx - _cx) + (_cx - _bx) * (_yy - _cy)) / _den
                _l2 = ((_cy - _ay) * (_xx - _cx) + (_ax - _cx) * (_yy - _cy)) / _den
                _l3 = 1 - _l1 - _l2
                _in = (_l1 >= -0.01) & (_l2 >= -0.01) & (_l3 >= -0.01)
                _val = _l1 * _tw[0] + _l2 * _tw[1] + _l3 * _tw[2]
                _sub = _mask[_y0:_y1, _x0:_x1]
                _sub[_in] = _np.maximum(_sub[_in], _np.clip(_val[_in], 0, 1))
        if not _nfaces:
            raise SystemExit(f"STOP: face tex blur: no face of {_ob.name} reaches weight {FACE_TEX_MIN} in the ball")
        _px = _np.array(_img.pixels[:], dtype=_np.float32).reshape(_H, _W, 4)
        # only the part of the image the faces cover is blurred - a 4096 texture
        # blurred whole takes minutes and changes nothing outside the ball
        _ys, _xs = _np.nonzero(_mask > 0)
        _pad = int(4 * FACE_TEX_BLUR) + 2
        _Y0, _Y1 = max(0, _ys.min() - _pad), min(_H, _ys.max() + _pad)
        _X0, _X1 = max(0, _xs.min() - _pad), min(_W, _xs.max() + _pad)
        _reg = _px[_Y0:_Y1, _X0:_X1, :3].astype(_np.float64)
        _m = _skin_smooth.blur(_mask[_Y0:_Y1, _X0:_X1].astype(_np.float64), 1.5)[..., None]
        _bl = _skin_smooth.blur(_reg, FACE_TEX_BLUR)
        _px[_Y0:_Y1, _X0:_X1, :3] = (_reg * (1 - _m) + _bl * _m).astype(_np.float32)
        _img.pixels = _px.reshape(-1).tolist()
        face_tex_report["images"][_img.name] = {"faces": _nfaces, "texels": int((_mask > 0).sum())}
    if not face_tex_report["images"]:
        raise SystemExit("STOP: face tex blur found no mesh inside the ball to blur")
    print(f"AVATAR::face_tex_blur::sigma {FACE_TEX_BLUR} px, min weight {FACE_TEX_MIN} ({FACE_TEX_FROM}): "
          + ", ".join(f"{k} {v['faces']} faces {v['texels']} texels" for k, v in face_tex_report["images"].items()))

scn.render.filepath = OUT_PNG
bpy.ops.render.render(write_still=True)

if OUTLINE:
    # OFF AGAIN BEFORE THE MASK. The mask's bytes are a lookup - a black line
    # drawn across them reads as step 6 on the silhouette and would unpick the
    # recolour exactly at the edge, where it shows most.
    scn.render.use_freestyle = False
    bpy.context.view_layer.use_freestyle = False

ALBEDO_PNG = os.path.splitext(OUT_PNG)[0] + ".__albedo.png"


def render_albedo(path):
    """The head UNLIT, from the colour render's camera: every material swapped
    for an emission of its own base colour - the image that feeds its
    Principled `Base Color`, or that socket's own value when nothing does -
    under the Standard view transform, so the pixels are the texture's. Every
    material, the view settings and the output path are put back afterwards,
    so the mask pass after this renders what it would have.

    Per MATERIAL, not per object: an object with a face material and a hair
    material gets each its own albedo."""
    vs = scn.view_settings
    old_vs = (vs.view_transform, vs.look, vs.exposure, vs.gamma)
    old_path = scn.render.filepath
    meshes = [o for o in scn.objects if o.type == "MESH" and not o.hide_render]
    saved = {o.name: [s.material for s in o.material_slots] for o in meshes}
    made = {}

    def emit(m):
        if m is None:
            return None
        if m.name in made:
            return made[m.name]
        e = bpy.data.materials.new("AVATAR_ALBEDO_" + m.name)
        e.use_nodes = True
        nt = e.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        em = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        src = "none"
        bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m.use_nodes else None
        if bsdf is not None:
            bc = bsdf.inputs["Base Color"]
            if bc.links and bc.links[0].from_node.type == "TEX_IMAGE":
                t = nt.nodes.new("ShaderNodeTexImage")
                t.image = bc.links[0].from_node.image
                t.interpolation = bc.links[0].from_node.interpolation
                nt.links.new(t.outputs["Color"], em.inputs["Color"])
                src = "image " + (t.image.name if t.image else "?")
            else:
                em.inputs["Color"].default_value = tuple(bc.default_value)
                src = "value" if not bc.links else f"value (linked to {bc.links[0].from_node.type}, not followed)"
        print(f"AVATAR::albedo::{m.name} <- {src}")
        made[m.name] = e
        return e

    vs.view_transform, vs.look, vs.exposure, vs.gamma = "Standard", "None", 0.0, 1.0
    try:
        for o in meshes:
            for s in o.material_slots:
                s.material = emit(s.material)
        scn.render.filepath = path
        bpy.ops.render.render(write_still=True)
    finally:
        for o in meshes:
            for s, mat in zip(o.material_slots, saved[o.name]):
                s.material = mat
        for e in made.values():
            bpy.data.materials.remove(e)
        vs.view_transform, vs.look, vs.exposure, vs.gamma = old_vs
        scn.render.filepath = old_path


if SKIN_ON:
    render_albedo(ALBEDO_PNG)

# THE MASK, from the same camera, at the same size. The sheet pipeline halves
# its mask's resolution; this one does not. A packed sheet's mask is one of
# thousands of frames and is thresholded after a downscale anyway, while this
# is a single 512 square whose green channel the canvas painter samples per
# pixel - so the reason to halve it is not present and the cost of not halving
# it is a quarter of a megabyte.
mask_report = None
#: The config's `mask_blend`: the .blend the developer PAINTED the mask in, when
#: that is not the file the character is rendered from. render_character.py
#: reads it for the sprite sheets; this used to ignore it, which drew dagerna's
#: head from a file with no `elem_step` at all - no element recoloured, and no
#: error either, because an unpainted character is a legal character.
MASK_BLEND = cfg.get("mask_blend") or ""


def read_mask_paint(path):
    """Bring the mask's paint - `skin` and `elem_step` - in from `path`, onto the
    meshes of THIS scene, before the mask pass renders.

    WHY NOT OPEN IT, the way render_character.py does. The sheet pipeline renders
    its mask as a separate run and re-poses the character there from the same
    action and frame. A head avatar's pose is solved per run - the chosen frame,
    the head levelled and turned to the lens, the roll, the hidden parts, the
    camera fitted to the head it measured - and a mask rendered from a second
    file would have to repeat every step and land on the same pixel. Reading the
    paint onto the geometry that was just rendered makes the mask and the colour
    one scene, so they cannot disagree; the paint is what differs between the
    two files, and the paint is all that is taken.

    GUARDED LIKE copy_mask_attribute.py: per mesh, the same vertex count and the
    same sha1 over every coordinate in order, or STOP. A per-vertex attribute
    copied onto a different vertex order does not look broken - it looks like a
    face painted onto a leg. Objects are matched by the name they have IN THAT
    FILE, which an append renames to `.001`; the names are read from the
    library before the append so the pairing survives it.
    """
    import hashlib, struct
    if not os.path.exists(path):
        raise SystemExit(f"STOP: the config's mask_blend {path} does not exist")

    def co_sha(me):
        h = hashlib.sha1()
        for v in me.vertices:
            h.update(struct.pack("<3f", *v.co))
        return h.hexdigest()[:16]

    before = set(bpy.data.objects)
    before_me = set(bpy.data.meshes)
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        # A COPY of the names, not the list itself: Blender fills `dst.objects`
        # in place with the loaded datablocks when the block exits, and a list
        # shared between the two would lose the names the pairing needs.
        names = [str(n) for n in src.objects]
        dst.objects = list(names)
    moved = []
    try:
        for name, sob in zip(names, dst.objects):
            if sob is None or sob.type != "MESH":
                continue
            # The scene's OWN object of that name - the appended one is `.001`
            # when the name was taken, and is not in `before` when it was not.
            tob = bpy.data.objects.get(name)
            if tob is None or tob not in before or tob.type != "MESH":
                continue
            smesh, tmesh = sob.data, tob.data
            for attr in ("skin", "elem_step"):
                sa = smesh.color_attributes.get(attr)
                if sa is None:
                    continue
                if len(smesh.vertices) != len(tmesh.vertices):
                    raise SystemExit(f"STOP: mask_blend {name} has {len(smesh.vertices)} vertices, "
                                     f"the render has {len(tmesh.vertices)} - not the same mesh")
                if co_sha(smesh) != co_sha(tmesh):
                    raise SystemExit(f"STOP: mask_blend {name} has the same vertex count but "
                                     f"different coordinates ({co_sha(smesh)} vs {co_sha(tmesh)})")
                old = tmesh.color_attributes.get(attr)
                if old is not None:
                    tmesh.color_attributes.remove(old)
                ta = tmesh.color_attributes.new(attr, sa.data_type, "POINT")
                for d, s_ in zip(ta.data, sa.data):
                    d.color = s_.color
                moved.append(f"{name}/{attr}")
    finally:
        for o in set(bpy.data.objects) - before:
            bpy.data.objects.remove(o, do_unlink=True)
        for m in set(bpy.data.meshes) - before_me:
            bpy.data.meshes.remove(m)
    if not moved:
        raise SystemExit(f"STOP: mask_blend {path} carries no `skin` or `elem_step` on any "
                         f"mesh this render has - it is not where the paint is")
    print(f"AVATAR::mask_blend::{os.path.basename(path)} -> " + ", ".join(moved))
    return moved


if MASK_OUT:
    if MASK_BLEND:
        read_mask_paint(MASK_BLEND)
    painted = mask_mode.enter_mask_mode(set(cfg.get("mask_protect") or []),
                                        set(cfg.get("mask_snap") or []),
                                        int(cfg.get("mask_snap_threshold") or 0))
    if painted == 0:
        # The same call render_character.py makes: a clothed character with
        # nothing painted and nothing protected has no mask to render, and
        # saying so beats writing a black square that looks like an asset.
        print("AVATAR::MASK_SKIPPED::nothing painted and nothing protected")
    else:
        # Standard view transform, or the emission white comes back through
        # Filmic/AgX as mid-grey and the mask stops being a mask.
        scn.view_settings.view_transform = "Standard"
        scn.view_settings.look = "None"
        scn.view_settings.exposure = 0.0
        scn.view_settings.gamma = 1.0
        scn.render.image_settings.file_format = "PNG"
        scn.render.image_settings.color_mode = "RGBA"
        scn.render.filepath = os.path.abspath(MASK_OUT)
        bpy.ops.render.render(write_still=True)
        mask_report = {"out": os.path.abspath(MASK_OUT), "painted_or_protected": painted}
        edit = MASK_EDIT
        if not edit:
            base = os.path.basename(MASK_OUT)
            hero = base[:-len("_mask.png")] if base.endswith("_mask.png") else os.path.splitext(base)[0]
            edit = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                "mask_edits", f"{hero}_mask_edit.png")
        if os.path.exists(edit):
            n = apply_mask_edit(os.path.abspath(MASK_OUT), edit)
            mask_report["edit"] = {"file": edit, "pixels": n}

skin_report = None
if SKIN_ON:
    # AFTER THE MASK, because the mask - overlay included - is what says where
    # the skin is; BEFORE the seams and the retouch, so both of them work on
    # the smoothed light and a retouch mark is filled from smoothed skin.
    import numpy as _np
    if not mask_report:
        raise SystemExit(f"STOP: skin smooth/tone ({SKIN_SMOOTH_FROM or SKIN_TONE_FROM}) needs the mask "
                         f"pass (--mask): without the skin it cannot keep off the hair")

    def _load_u8(path):
        _i = bpy.data.images.load(path)
        try:
            _i.colorspace_settings.name = "Non-Color"
        except Exception:
            pass
        _w, _h = _i.size
        _a = _np.array(_i.pixels[:], dtype=_np.float32).reshape(_h, _w, 4)[::-1]
        return _i, _np.rint(_np.clip(_a, 0.0, 1.0) * 255.0).astype(_np.uint8)

    _si, _col = _load_u8(OUT_PNG)
    _ai, _alb = _load_u8(ALBEDO_PNG)
    _mi, _msk = _load_u8(mask_report["out"])
    for _x in (_ai, _mi):
        bpy.data.images.remove(_x)
    _skin = (_msk[..., 0] > 127) & (_msk[..., 3] > 0)
    _out, skin_report = _skin_smooth.apply(_col, _alb, _skin, SKIN_SMOOTH,
                                           SKIN_TONE["brightness"], SKIN_TONE["warmth"])
    if skin_report["off_skin_changed"]:
        raise SystemExit(f"STOP: skin smooth moved {skin_report['off_skin_changed']} px that are not skin")
    _si.pixels = (_out[::-1].astype(_np.float32) / 255.0).reshape(-1).tolist()
    _si.file_format = "PNG"
    _si.filepath_raw = OUT_PNG
    _si.save()
    bpy.data.images.remove(_si)
    os.remove(ALBEDO_PNG)
    skin_report.update(sigma=SKIN_SMOOTH, sigma_from=SKIN_SMOOTH_FROM, tone=SKIN_TONE, tone_from=SKIN_TONE_FROM)
    print(f"AVATAR::skin_smooth::sigma {SKIN_SMOOTH} ({SKIN_SMOOTH_FROM}), tone {SKIN_TONE} ({SKIN_TONE_FROM}): "
          f"skin {skin_report['skin_px']} px, changed {skin_report['changed_px']}, "
          f"shading edges {skin_report['edges_before']} -> {skin_report['edges_after']}")

if FIX_SEAMS:
    _boxes = cfg.get("avatar_seams") or []
    if not _boxes:
        raise SystemExit("STOP: --fix-seams but the config has no `avatar_seams`")
    _img = bpy.data.images.load(OUT_PNG)
    _w, _h = _img.size
    _px = list(_img.pixels)
    # THE MASK DECIDES WHAT COUNTS AS SKIN. The first version of this took its
    # reference from whatever sat beside the box, and beside flena's neck sits
    # HAIR - so the per-row correction swung with the hairline and came out as
    # horizontal banding. Only skin may be a reference, and only skin is
    # corrected; the mask already knows which is which.
    _mimg = bpy.data.images.load(mask_report["out"]) if mask_report else None
    _mpx = list(_mimg.pixels) if _mimg else None

    def _is_skin(x, y):
        if _mpx is None:
            return True
        _o = ((_h - 1 - y) * _w + x) * 4
        return _mpx[_o + 3] > 0.5 and _mpx[_o] > 0.5 and _mpx[_o + 1] <= 0.78

    def _at(x, y):
        _o = ((_h - 1 - y) * _w + x) * 4
        return _px[_o], _px[_o + 1], _px[_o + 2], _px[_o + 3]

    def _set(x, y, r, g, b):
        _o = ((_h - 1 - y) * _w + x) * 4
        _px[_o], _px[_o + 1], _px[_o + 2] = r, g, b

    for _bx in _boxes:
        x0, y0, x1, y1 = (int(v) for v in _bx["box"])
        _feather = int(_bx.get("feather", 10))
        # THE REFERENCE IS A RING JUST OUTSIDE THE BOX, on the same rows, so the
        # correction is the local skin rather than one average for the face.
        # Per row: the median of the opaque pixels immediately left and right.
        for y in range(max(0, y0), min(_h, y1)):
            ref = []
            for x in list(range(max(0, x0 - _feather - 6), max(0, x0))) +                      list(range(min(_w, x1), min(_w, x1 + _feather + 6))):
                r, g, b, al = _at(x, y)
                if al > 0.5 and _is_skin(x, y):
                    ref.append((r, g, b))
            if len(ref) < 6:
                continue
            ref.sort(key=lambda c: c[0] + c[1] + c[2])
            mr, mg, mb = ref[len(ref) // 2]
            # the patch's own median on this row, to get the OFFSET
            inside = []
            for x in range(max(0, x0), min(_w, x1)):
                r, g, b, al = _at(x, y)
                if al > 0.5 and _is_skin(x, y):
                    inside.append((r, g, b))
            if len(inside) < 4:
                continue
            inside.sort(key=lambda c: c[0] + c[1] + c[2])
            ir, ig, ib = inside[len(inside) // 2]
            dr, dg, db = mr - ir, mg - ig, mb - ib
            # ADD THE OFFSET, never replace the pixel: the grain and the shading
            # inside the patch are kept exactly, only its level moves. A blur or
            # a fill would be the smear this is trying not to be.
            for x in range(max(0, x0), min(_w, x1)):
                r, g, b, al = _at(x, y)
                if al <= 0.5 or not _is_skin(x, y):
                    continue
                # cosine falloff to zero at the box edge, so nothing steps
                ex = min(x - x0, x1 - 1 - x, _feather) / float(max(_feather, 1))
                ey = min(y - y0, y1 - 1 - y, _feather) / float(max(_feather, 1))
                t = min(1.0, max(0.0, ex)) * min(1.0, max(0.0, ey))
                t = t * t * (3.0 - 2.0 * t)
                _set(x, y, r + dr * t, g + dg * t, b + db * t)
        print(f"AVATAR::fix_seam::{_bx.get('name', '?')} box {x0},{y0},{x1},{y1} feather {_feather}")
    _img.pixels = _px
    _img.file_format = "PNG"
    _img.filepath_raw = OUT_PNG
    _img.save()
    bpy.data.images.remove(_img)
    if _mimg:
        bpy.data.images.remove(_mimg)

colour_edit_report = None
if COLOUR_EDIT and not os.path.exists(COLOUR_EDIT):
    raise SystemExit(f"STOP: --colour-edit {COLOUR_EDIT} does not exist")
_cedit = COLOUR_EDIT or os.path.join(os.path.dirname(os.path.abspath(__file__)), "mask_edits",
                                     os.path.splitext(os.path.basename(OUT_PNG))[0] + "_colour_edit.png")
if os.path.exists(_cedit):
    import numpy as _np

    def _load8(path):
        """An image's bytes, top row first. Non-Color, so nothing is converted
        on the way in or back out - the same reason apply_mask_edit reads its
        files that way."""
        _i = bpy.data.images.load(path)
        try:
            _i.colorspace_settings.name = "Non-Color"
        except Exception:
            pass
        _w, _h = _i.size
        _a = _np.array(_i.pixels[:], dtype=_np.float32).reshape(_h, _w, 4)[::-1]
        return _i, _np.rint(_np.clip(_a, 0.0, 1.0) * 255.0).astype(_np.uint8)

    _hero = os.path.splitext(os.path.basename(OUT_PNG))[0]
    if not mask_report:
        raise SystemExit(
            f"STOP: {os.path.basename(_cedit)} needs the mask pass (--mask): the retouch only "
            f"learns from SKIN, and the frame check measures the mask's skin against "
            f"mask_edits/{_hero}_source/mask.png.")
    _ci, _col = _load8(OUT_PNG)
    _ei, _edt = _load8(_cedit)
    _mi, _msk = _load8(mask_report["out"])
    for _x in (_ei, _mi):
        bpy.data.images.remove(_x)
    if _edt.shape != _col.shape:
        raise SystemExit(f"STOP: {os.path.basename(_cedit)} is {_edt.shape[1]}x{_edt.shape[0]}, "
                         f"the render is {_col.shape[1]}x{_col.shape[0]}.")
    # THE SAME FRAME CHECK as the mask overlay: the retouch is pixels over one
    # camera, and a moved face would put it on the brow, in silence.
    _src, _src_label = frame_source_mask(_hero)
    if MASK_EDIT_TOLERANCE:
        if not os.path.exists(_src):
            raise SystemExit(f"STOP: no {_src} to check {os.path.basename(_cedit)}'s frame against. "
                             f"--mask-edit-tolerance 0 skips the check, for looking, not shipping.")
        _ri, _ref = _load8(_src)
        bpy.data.images.remove(_ri)
        _dx, _dy, _sharp = _mask_shift.check(
            _msk, _ref, _src_label, tolerance=MASK_EDIT_TOLERANCE)
        print(f"AVATAR::colour_frame::matches its source pair, offset {_dx:+d},{_dy:+d} px "
              f"(tolerance {MASK_EDIT_TOLERANCE}, peak {_sharp:.0f} sigma)")
    _skin = (_msk[..., 0] > 127) & (_msk[..., 3] > 0)
    _out, colour_edit_report = _colour_edit.apply(_col, _edt, _skin)
    _ci.pixels = (_out[::-1].astype(_np.float32) / 255.0).reshape(-1).tolist()
    _ci.file_format = "PNG"
    _ci.filepath_raw = OUT_PNG
    _ci.save()
    bpy.data.images.remove(_ci)
    colour_edit_report["file"] = _cedit
    print(f"AVATAR::colour_edit::{os.path.basename(_cedit)} marked {colour_edit_report['marked_px']} px, "
          f"changed {colour_edit_report['changed_px']}")

if VIGNETTE or BLOOM or LOCAL_CONTRAST or SHARPEN:
    # numpy, not a Python loop: these need convolutions, and 512x512x4 one
    # pixel at a time is minutes. Blender ships numpy, so this costs nothing.
    #
    # ALL OF IT RUNS ON THE COLOUR SQUARE ONLY. The mask is written after this
    # and from its own render; nothing here opens it.
    import numpy as _np

    def _box1(a, k, axis):
        """One box pass along `axis`, size 2k+1, edges extended.

        The running sum needs a zero in front of it or the first window is
        short by one, which is what made the first version of this return an
        array WIDER than its input - and the shapes then failed to broadcast,
        after the colour render had already been written. Written out with the
        prepended zero and a shape assert, because that failure looked exactly
        like "the effect does nothing".
        """
        n = a.shape[axis]
        pad = [(0, 0)] * a.ndim
        pad[axis] = (k, k)
        q = _np.pad(a, pad, mode="edge")
        zero = _np.zeros_like(_np.take(q, [0], axis=axis))
        c = _np.cumsum(_np.concatenate([zero, q], axis=axis), axis=axis)
        hi = _np.take(c, _np.arange(2 * k + 1, 2 * k + 1 + n), axis=axis)
        lo = _np.take(c, _np.arange(0, n), axis=axis)
        out = (hi - lo) / float(2 * k + 1)
        assert out.shape == a.shape, (out.shape, a.shape)
        return out

    def _blur(a, r):
        """A separable box blur run twice - close enough to a gaussian for a
        glow and for a local-contrast base, and it needs no scipy."""
        k = int(max(1, r))
        out = a
        for _ in range(2):
            out = _box1(_box1(out, k, 0), k, 1)
        return out

    _img = bpy.data.images.load(OUT_PNG)
    _w, _h = _img.size
    _a = _np.array(_img.pixels[:], dtype=_np.float32).reshape(_h, _w, 4)
    _rgb = _a[..., :3]
    _alpha = _a[..., 3:4]

    if LOCAL_CONTRAST:
        # unsharp on a WIDE radius: it opens up the midtones without drawing a
        # halo at the silhouette, which a small radius does at 110 px.
        base = _blur(_rgb, 12)
        _rgb = _np.clip(_rgb + (_rgb - base) * LOCAL_CONTRAST, 0.0, None)
    if SHARPEN:
        base = _blur(_rgb, 2)
        _rgb = _np.clip(_rgb + (_rgb - base) * SHARPEN, 0.0, None)
    if BLOOM:
        # only what is already bright blooms, and it is ADDED, so nothing that
        # was dark gets lifted.
        lum = 0.2126 * _rgb[..., 0] + 0.7152 * _rgb[..., 1] + 0.0722 * _rgb[..., 2]
        # 0.35 LINEAR, not 0.75: the pixels are linear here, and 0.75 linear
        # is about 0.9 in sRGB - almost nothing on this render reaches it, so
        # the first threshold made bloom a no-op.
        hi = _np.clip(lum - 0.35, 0.0, None)[..., None] * _rgb
        _rgb = _rgb + _blur(hi * _alpha, 10) * BLOOM * 4.0
    if VIGNETTE:
        yy, xx = _np.mgrid[0:_h, 0:_w]
        d = _np.sqrt(((xx - _w / 2) / (_w / 2)) ** 2 + ((yy - _h / 2) / (_h / 2)) ** 2)
        fall = _np.clip(1.0 - VIGNETTE * _np.clip((d - 0.55) / 0.75, 0.0, 1.0) ** 2, 0.0, 1.0)
        _rgb = _rgb * fall[..., None]

    _a[..., :3] = _rgb
    _img.pixels = _a.reshape(-1).tolist()
    _img.file_format = "PNG"
    _img.filepath_raw = OUT_PNG
    _img.save()
    bpy.data.images.remove(_img)
    print(f"AVATAR::post2::vignette={VIGNETTE} bloom={BLOOM} local={LOCAL_CONTRAST} sharpen={SHARPEN}")

if POSTERIZE or SATURATE != 1.0:
    # A post-process on the FINISHED square, read back through Blender's own
    # image API so this needs no extra dependency. It runs after the colour
    # render and before the mask is written, and it only ever opens OUT_PNG -
    # the mask is untouched by construction, not by remembering to skip it.
    _img = bpy.data.images.load(OUT_PNG)
    _px = list(_img.pixels)                       # RGBA, linear, 0..1
    _n = len(_px) // 4
    for _i in range(_n):
        _o = _i * 4
        _r, _g, _b = _px[_o], _px[_o + 1], _px[_o + 2]
        if SATURATE != 1.0:
            # Chroma about the pixel's own luma, so nothing changes lightness.
            _l = 0.2126 * _r + 0.7152 * _g + 0.0722 * _b
            _r = _l + (_r - _l) * SATURATE
            _g = _l + (_g - _l) * SATURATE
            _b = _l + (_b - _l) * SATURATE
        if POSTERIZE:
            _s = float(POSTERIZE - 1)
            _r = round(min(max(_r, 0.0), 1.0) * _s) / _s
            _g = round(min(max(_g, 0.0), 1.0) * _s) / _s
            _b = round(min(max(_b, 0.0), 1.0) * _s) / _s
        _px[_o], _px[_o + 1], _px[_o + 2] = _r, _g, _b
    _img.pixels = _px
    _img.file_format = "PNG"
    _img.filepath_raw = OUT_PNG
    _img.save()
    bpy.data.images.remove(_img)
    print(f"AVATAR::post::posterize={POSTERIZE} saturate={SATURATE}")

print("AVATAR::" + json.dumps({"out": OUT_PNG, "size": SIZE, "action": ACTION, "action_from": ACTION_FROM, "frame": frame,
      "frame_head_pitch": round(frame_pitch, 1), "chest_yaw_to_camera": round(cam_rel, 1),
      "cam_yaw": CAM_YAW, "cam_pitch": CAM_PITCH, "cam_height": CAM_HEIGHT,
      "head_yaw": HEAD_YAW, "head_pitch": HEAD_PITCH, "persp_fov": PERSP, "zoom": ZOOM,
      # The square's side in Blender units. It is what --zoom actually moves,
      # and the alpha cannot be measured for it - the shoulders fill the frame
      # at every zoom - so the number is reported rather than inferred.
      "frame_units": round(frame_w, 5), "mask": mask_report, "full_body": full_body_report,
      "hide_part": HIDE_PART or None, "hide_object": HIDE_OBJECT or None, "mask_blend": MASK_BLEND or None, "center_face": CENTER_FACE,
      "flat_light": FLATTEN, "outline": OUTLINE, "posterize": POSTERIZE, "saturate": SATURATE,
      "fix_seams": FIX_SEAMS, "pose_frame": POSE_FRAME or None, "keep_pose": KEEP_POSE, "cam_roll": CAM_ROLL, "center_on": CENTER_ON or None,
      "rim": RIM, "ao": AO, "hdri": HDRI or None, "specular": SPECULAR, "specular_from": SPECULAR_FROM, "colour_edit": colour_edit_report,
      "skin_smooth": skin_report, "face_mesh_smooth": face_mesh_report, "frame_source": FRAME_SOURCE or None, "face_tex_blur": face_tex_report,
      "vignette": VIGNETTE, "bloom": BLOOM, "local_contrast": LOCAL_CONTRAST, "sharpen": SHARPEN,
      "head_roll_before": round(roll_before, 2), "head_roll": round(roll(), 2),
      "head_roll_arg": HEAD_ROLL, "auto_head_roll": AUTO_HEAD_ROLL,
      "final_head_pitch": round(pitch(), 2), "final_head_yaw_vs_camera": round(yaw() - cam_rel, 2),
      "final_head_pitch_vs_camera": round(pitch() - CAM_PITCH, 2)}))
