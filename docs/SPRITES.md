# Custom sprites

Officecraft draws every agent as a small procedural bot. You can replace it, agent by agent, with your own pixel art:
a folder of PNG strips, one per action, read live from disk. An agent with no folder keeps its procedural bot, and so does
any action your pack does not draw.

## Where the files go

```
<Hermes root>/officecraft-sprites/<profile>/
    manifest.json
    working_front.png
    working_back.png
    idle.png
    ...
```

- `<Hermes root>` is the folder that holds `profiles/` (for example `~/.hermes`, or `E:\CODE\Hermes`), **not** the home of one
  profile, whichever profile the plugin runs in.
- `<profile>` is the name of the agent as the office shows it (`jaguar`, `owl`, `default`...). Letters, digits, `_`, `-` and `.` only.
- The plugin only reads this folder. It never writes to it.

## A quick start

```bash
python tools/sprite_template.py ~/.hermes/officecraft-sprites/owl            # 32x48 frames
python tools/sprite_template.py ~/.hermes/officecraft-sprites/owl --w 40 --h 56
```

The tool writes a `manifest.json` and one guide strip per action and side: a faint frame around each cell, a red cross on the
anchor and the number of the frame. Paint over them and keep the names. The guides are drawn with an alpha under 128, so they
never show in the office, and a strip with nothing painted on it (no pixel with an alpha of 128 or more) is ignored: the action
falls back as if the file were not there, and the console says `nothing drawn`. Delete the strips you do not want to draw. An existing file is kept
unless you pass `--force`.

## The pictures

- A strip is one PNG, **horizontal**: the frames side by side, `frame.h` pixels tall and a whole number of `frame.w` pixels wide
  (the number of frames is the width divided by `frame.w`). A strip with another size is ignored, and the reason is logged in the
  browser console.
- A pixel with an alpha of 128 or more is drawn opaque, anything less is empty. There is no half transparency and **no automatic
  outline**: draw your own.
- Name: `<action>_front.png` (the bot faces you), `<action>_back.png` (you see its back) or `<action>.png` for both. If only one
  side exists, it serves the other. When both `<action>.png` and `<action>_front.png` exist, the side's file wins.

### The actions

A frame lasts `ticks` images of 260 ms (default 1). The scene's image counter wraps every 840 images (about 3 min 38 s): choose
`frames x ticks` that divides 840 (1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 15, 20, 21, 24, 28...), or the animation jumps once at the wrap.
The strips the template makes (1, 4, 12 and 14 frames) all do. The cycle is `frames x ticks x 260 ms`. The procedural bot's own cycles are the
"frames" below; use them if you want the same rhythm, or fewer frames with more ticks.

| Action | When | Sides | Frames | Cycle | Falls back to |
|---|---|---|---|---|---|
| `working` | a card runs: the bot types | front, back | 4 | 1040 ms | `idle` |
| `waiting` | a decision waits for you ("!" bubble) | front, back | 4 | 1040 ms | `idle` |
| `active` | in a session, no card running | front, back | 14 | 3640 ms | `idle` |
| `stale` | a running card went silent ("?" bubble) | front, back | 1 | | `idle` |
| `unknown` | no session data ("..." bubble) | front, back | 1 | | `idle` |
| `idle` | at rest, at its desk | front, back | 1 | | the procedural bot |
| `sleep` | at rest and sleepy, at its desk | front, back | 1 | | `idle` |
| `new` | never ran: its empty chair | front, back | 1 | | the procedural jacket |
| `queued` | its card waits for a colleague's (standing) | front, back | 1 | | `idle` |
| `walk` | walking in the common room (standing) | front, back | 4 per step | | `queued`, `idle` |
| `foosball` | playing foosball (standing) | front, back | 4 | 1040 ms | `queued`, `idle` |
| `coffee` | having a coffee (standing) | front, back | 12 | 3120 ms | `queued`, `idle` |
| `sofa` | at rest or queued, sitting on the sofa | front | 1 | | `idle` |
| `sit` | at rest, sitting on any other place of the common room | front, back | 1 | | `idle` |
| `nap` | napping | front, back | 1 | | `sleep`, `idle` |
| `doze` | dozing | front, back | 1 | | `sleep`, `idle` |
| `eat` | having a meal | front, back | 12 | 3120 ms | `idle` |
| `read` | reading | front, back | 12 | 3120 ms | `idle` |
| `board` | a board game | front, back | 12 | 3120 ms | `idle` |
| `console` | on the game console | front, back | 12 | 3120 ms | `idle` |
| `portrait` | the inspector and the labels (optional, one frame) | front | 1 | | `active`, `idle` (frame 1) |

A strip with more than one frame animates the scene when the bot shows it at its desk (its state, or what it falls back to). The
strips of the common room (`eat`, `read`, `coffee`...) move when something else already makes the scene animate, as the procedural
ones do.

`walk` shows frame `step mod frames`, where `step` counts the distance walked: one full cycle is a full step of the legs, whatever
the time. The other actions follow the clock.

How an action is chosen: first the pose of the bot (`walk`, `nap`, `doze`, `eat`, `read`, `board`, `console`, `foosball`, `coffee`),
else its state. If the strip is missing, the chain of the "Falls back to" column is tried, each time for the bot's side first and
then for the other one. A pack with nothing that applies draws the procedural bot. The bubbles are described below.

## The manifest

```json
{
  "version": 1,
  "frame": { "w": 32, "h": 48 },
  "anchor": [16, 46],
  "emissive": false,
  "bubble_y": -44,
  "animations": {
    "working.front": { "file": "typing.png", "frames": 4, "ticks": 2, "anchor": [16, 40] }
  }
}
```

| Key | Meaning |
|---|---|
| `version` | Always `1`. |
| `frame` | Size of one frame, at most 128 x 128. |
| `anchor` | The pixel of a frame that lands on the bot's place: the seat of a sitting bot, the floor under a standing one. Default: the middle of the bottom edge, `[w/2, h-1]`. |
| `emissive` | `true` draws the pack at full brightness, whatever the light of the room. Default `false`. |
| `bubble_y` | Where the signs go, as a y relative to the anchor (the top of the bubble). Default `-44` (`-59` over a standing action: as high above its feet as the procedural bot's). |
| `animations` | Optional. Changes one action, `"<action>.<front\|back>"` or `"<action>"` for both sides: `file`, `frames` (fewer than the strip holds), `ticks`, `anchor`. |

A bad optional entry is dropped, and the rest is kept. A manifest that is missing, is not JSON, or has a bad `version` or `frame`
disables the whole pack.

### The anchor, and sizes

The procedural bot is about 18 x 30 pixels sitting and 18 x 47 standing, and its anchor is the point where it sits or stands. It is
drawn on a pixel grid of the scene that is scaled up, so one pixel of your art is one pixel of the scene. A frame of **32 x 48**
with the anchor at `[16, 46]` suits a standing bot (feet on the anchor). For a sitting action, put the anchor at the seat: the
body is drawn above it and what lies under it (legs, chair) is hidden by the desk or the furniture. The template puts it a few
pixels higher for those actions (`animations.<action>.anchor`).

### The top-down plan office

The default view of the office (Settings → Plugins → Officecraft → **Office view** → *Top-down (floor plan)*) looks at the rooms from above, so the bots are
drawn differently from the isometric offices:

- A bot is seen **from the front** when it sits or stands, and **from the back only when it walks up the screen**. Nothing is mirrored: the left and right of
  your art are the left and right of the screen (the isometric offices turn a bot to the side, the plan never does).
- Keep the **content width at 22 pixels or less**: the desks of a cluster are 48 pixels apart, and a wider sprite is cut by the walls where it walks through a door.
- The seat heights are the same as in the isometric offices: **9** at a desk, **6** on a sofa, **7** on a chair or an armchair. The desk's top covers the lowest
  pixels of a sitting bot (about 4), as a real desk covers a lap.
- A standing anchor is at the **feet** (the point of the floor under the bot); a sitting anchor is at the seat. Nothing else changes: the same actions
  (`sit`, `eat`, `read`, `foosball`, `console`, `coffee`, …) are used, so a pack made for the isometric view works unchanged.

### Light, day and night

The scene lights every pixel of your art like the rest of the room: it darkens at night and takes the tint of the light. Set
`emissive` to `true` for art that should glow or that has its own lighting. A bot that is `new`, `stale` or `unknown` is
desaturated by the scene, as the procedural one is.

### Bubbles, crystals and halos

The state signs are drawn over your sprite, as for the procedural bot: the crystal (working, active), the "!", "?" and "..."
bubbles and the "zz" of a bot that naps or dozes, all at `bubble_y`. The glow on the floor is drawn by the scene. Do not paint
these into your art.

### Portraits

The inspector and the labels use `portrait.png` if there is one, drawn on a 28 x 30 window with the anchor at its bottom centre
(the template draws that window in green). Without one, they use the first frame of `active` or `idle` (front), and show the top of
it, centred.

## Live reload

The page looks at the folder every 30 seconds. A new, changed or deleted file, even a single pixel, is picked up without a
restart: the pack's revision is a hash of the names, sizes and modification times. A pack that fails to load leaves the
procedural bot, and says why in the browser console.

## Limits

At most 256 files per profile, 1 MiB per file, 128 x 128 per frame, 64 frames per strip, 24 MiB per pack. PNG only (and
`manifest.json`). Links that point outside the folder are not followed. The agent half answers these routes, both read only:

- `GET /api/plugins/hermes-officecraft/sprites`: the packs there are, with their revision, file names and errors (no pictures).
- `GET /api/plugins/hermes-officecraft/sprites/<profile>`: the validated manifest and the pictures, base64.

## Animal packs generator

`tools/animal-packs.mjs` writes complete packs of anthropomorphic animals, one per profile, by turning the procedural bot into its animal
(Node 20+, no dependency):

```bash
node tools/animal-packs.mjs ~/.hermes/officecraft-sprites                  # every species
node tools/animal-packs.mjs ~/.hermes/officecraft-sprites --only jaguar,owl  # some of them
node tools/animal-packs.mjs <dest> --force --preview <dir>                  # overwrite; previews elsewhere
```

For each profile it draws the procedural bot of the scene (`agentSprite` with `opt.bare`: the body alone, no head, no signs) for every action, side
and frame of the table above (except `new`, whose jacket stays procedural), then paints it as the animal: skin becomes fur, an animal head goes over the
head (placed as the pose sets it, eyes closed when it sleeps), and a tail, wings, fan or tentacles stand out of the silhouette. The clothes of the
role, the poses and the rhythm (`ticks: 1`, the procedural cycles) are the procedural bot's, and the anchors put each frame on the cells of the
procedural body: a sitting action at the seat (`[24, 50]` of a 48 x 64 frame), a standing one (`queued`, `walk`, `foosball`, `coffee`) on the floor
(`[24, 59]`, the seat + `SEAT_Z`). `queued` is the first step of the walk and `portrait` the head and shoulders at the top of the inspector's window.
The species are in `tools/animal-species.mjs` (palettes and one function per animal, drawn pixel by pixel): jaguar, owl, elephant, shark, octopus,
anteater, armadillo, chameleon, eagle, mole, monkey, parrot and peacock, plus a fox for `default`. An existing file is kept unless
`--force`. The previews (a contact sheet of every strip per profile, a sheet of key poses and `all.png`) go to `--preview` (default `<dest>/_preview`:
choose another folder to keep the plugin's own folder clean).

The role's clothes come from the name and the description of the profile (`description` in its `profile.yaml`, as in the species table), not from the
skills it has now, so an agent whose skills point to another role is dressed as the description says. The head gear of a role (glasses, headphones, a
cap) is not drawn. `tests/js/animal-packs.test.mjs` checks that every pack loads, that each frame covers the cells of the procedural body (the bot does
not move or float), that nothing is empty or left in human skin, and that two runs write the same bytes.

## Profile pictures from the packs

`node tools/animal-avatars.mjs <spritesRoot> <profilesRoot> [--only a,b] [--force] [--preview dir]` writes, for each pack that has a profile, the
`assets/avatar.png` that Hermes Desktop shows in a circle in its sidebar (what `profiles.set_asset` stores: PNG, under 2,000,000 bytes). It is the
head of the animal, cut from the `idle_front` frame of the pack around the head the generator places (`headSet`), scaled 10x with nearest neighbour
(24 x 26 frame pixels in 256 x 256, opaque) on a pastel colour per animal (`AVATAR_BG` in `tools/animal-species.mjs`). The profile `default` is
HERMES_HOME itself (the parent of `profiles/`, as `hermes_cli.profiles.get_profile_dir` resolves it), the others are `<profilesRoot>/<name>`. An
existing avatar is kept unless `--force`; a pack without a profile folder is skipped. `--preview` writes each avatar and an `all.png` that shows them
masked in circles at 64 and 256 px. `tests/js/animal-avatars.test.mjs` checks it with temporary folders.
