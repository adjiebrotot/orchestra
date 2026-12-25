# Fork features

Orchestra is a fork of [Pawchestra](https://github.com/qiao/pawchestra). This file lists each
feature that the fork adds or changes. Use it as the regression list: after each merge of
upstream, check each row in the app. A row names the code that holds the feature and the controls
that the user sees.

The fork tracks upstream with git merges. The first merge of upstream (December 2026) took the
monorepo layout (`apps/web`, `apps/server`, `packages/core`, `packages/render`,
`packages/audio`), the four venues, the new rigs, and the light of each venue.

## Site and brand

| Feature | Code | Check |
|---|---|---|
| The name "Orchestra" in the title, the page title, and the share tags | `apps/web/index.html`, `packages/core/src/contract/page-title.ts` | The tab and the title show "Orchestra". |
| GitHub Pages deploy at `orchestra.adjiebrotots.com` | `.github/workflows/pages.yml`, `apps/web/public/CNAME` | A push to `main` deploys the static build with no server. |
| No Vercel deploy and no Vercel Web Analytics | `package.json`, `apps/web/src/main.ts` | The build sends no analytics request. |
| No "Open source" link in the title | `apps/web/src/ui/title.ts` | The title has no GitHub mark. |
| The sticker style of the controls, with the warm stage colors and the gold accent | `apps/web/src/ui/ui.css` | The bar, the drawer, and the panels use the sticker shapes. |
| The tooltip knows its side and the x of its control | `apps/web/src/ui/tooltip.ts` | A tooltip at the edge of the bar stays on the screen. |

## Music

| Feature | Code | Check |
|---|---|---|
| Our own demo list: "Ode to Joy" (no upstream MIDI files) | `demos/demos.json`, `demos/src/ode-to-joy.mid`, `tools/write-ode-to-joy.ts` | The "Music" tab lists only our pieces. |
| Each anthem of the anthem site, full and chorus, loaded from that site | `demos/anthems.json`, `packages/core/src/contract/anthems.ts`, `tools/site/src/import-anthems.ts` | An anthem row plays its file from anthem.adjiebrotots.com. |
| The search field and the categories All, Full, and Chorus of the tab "Music" | `apps/web/src/ui/demo-list.ts` | "united" shows the rows of the United Kingdom and the United States. |
| An anthem row shows the flag and the country, then the title of the anthem | `apps/web/src/ui/demo-list.ts`, `apps/web/src/ui/flag-icon.ts` | Each anthem row has its flag. |
| The time signatures of the file stay in the score | `packages/core/src/score/types.ts`, `score.ts` | The sheets on the stands show the right bars. |
| The real part of each reader on the music stands | `packages/core/src/score/engrave.ts`, `packages/render/src/sheets.ts` | A close shot of a stand shows the notes of its seat. |

## Orchestra

| Feature | Code | Check |
|---|---|---|
| The panel "Orchestra": the rows of the seating and the players of each seat | `apps/web/src/ui/orchestra-panel.ts`, `apps/web/src/app/orchestra-store.ts` (key `orchestra-seating`) | A change of the rows moves the seats, and it stays after a reload. |
| A section count sets the players of each seat | `packages/core/src/score/players.ts` | A count of 3 shows three players. |
| The setting "No pig": a bear plays the horn | `packages/core/src/models/cast.ts`, the drawer | The horn seat shows a bear with a correct hold. |
| The deer harpist keeps its chest and right arm out of the harp | `packages/core/src/models/instruments/harp.ts`, the harp pose | The harp shows no clip. |

## Stage design

The panel "Stage design" (`apps/web/src/ui/stage-panel.ts`) holds these settings. The settings
are in `packages/render/src/backdrop-settings.ts` and stay in local storage (key
`orchestra-backdrop`, `apps/web/src/app/backdrop-store.ts`). The images stay in IndexedDB.

| Feature | Settings | Code |
|---|---|---|
| Stage style | Classic, Gala, Midnight, Festival, Modern: the deck boards, the edge, the skirt, the dressing colors | `stage-style.ts`, `packages/core/src/models/stage.ts` |
| Standing banners on poles | On, count, cut (point, swallowtail, straight, curved, round), aspect, arrangement (mirror, repeat, group), fix position, images | `backdrop.ts`, `prop-dressing.ts` |
| Hanging banners on a batten | The same settings as the standing banners, with their own fix position | `backdrop.ts` |
| A place for each item in each venue, with no collision | None: the venue sets the start spots, the turns, and the supports (cables, wall brackets, truss posts, screen legs). Each flag group takes the nearest free place in the wind, and an outdoor item moves to a free place. A hall item makes the smallest free move (out from its wall, down or up, along its wall) or gets smaller. An item with no free place does not show | `DRESSING_PLACES`, `dressingAnchors()`, `freeSpot()` of `backdrop.ts`, `clearance.ts`, `venue-triangles.ts` |
| Flags | On, stand (round, floor, fan, group, wall), groups, arrangement, limpness, fix position, flag images (a flag for each anthem of the tab "Music", with real emblems and vertical flags that keep text, arms, figures, and stars upright, and the Question Mark flag). Each flag and banner is a cloth in the wind. Hall wall poles fan out from the pilasters, and each floor group stands on the ground. The dressing casts shadows in the light of each venue | `backdrop.ts`, `cloth.ts`, `dressing-shade.ts`, `country-flags.ts`, `assets/flags/` |
| Wind | Strength (venue default: medium outdoors, light draft indoors), side, gusts. "Fix position" is a setting of each object (both edges of each cloth pinned). The stand banners sway a little, and the town snow drifts with it | `wind.ts`, `backdrop.ts`, `cloth.ts`, `prop-dressing.ts`, `christmas-town.ts` |
| Screen behind the orchestra | On, material (LED wall or cloth), aspect (follows the image or a fixed ratio), images and videos (a video plays in step with the song) | `backdrop.ts` |
| Stage text | On, text, place (floor or front edge), tone (light, dark, gold), font (serif, sans), size (fit to largest) | `stage-text.ts` |
| Stand banner on the desks | On, target (conductor, players, all), cloth color, fringe, fix position, image. A small sway in the wind | `prop-dressing.ts` |
| Folder logo on the choir folders | On, covers (front, both), image | `prop-dressing.ts` |
| Floor logo inlay | The logo in the stage floor | `stage.ts` |
| Image matte | A baked light or checkerboard background of an image becomes transparent | `apps/web/src/app/image-matte.ts` |
| Searchable image picker | Search the flags and the images by name | `apps/web/src/ui/combobox.ts` |

The place of each dressing item depends on the venue. Design 4.5 ("Stage dressing") gives the
anchors of each venue. After a merge of upstream, check that a change of a venue (a wall, the
tiers, the tree, the stalls) still leaves room for each item: the screen, each banner row, and
each flag group must show in the default view. The free-place search keeps each item clear of
the venue, so a change that fills the free floor leaves groups out.

## Light

| Feature | Settings | Code |
|---|---|---|
| Light setups | Concert, Front, Side, Top, Back, Cross, Low | `packages/render/src/light-rigs.ts` |
| The center light switch | On or off | `light-rigs.ts`, the stage panel |
| Light controls | Haze, beams, brightness, screen glow | `LIGHT_LIMITS` of `backdrop-settings.ts` |
| A lamp at the source of each visible beam | Always on with the beams. The halls hang the batten on cables, and the town and the island stand it on two truss towers | `beam-lamp.ts`, `packages/core/src/models/beam.ts` |
| A new bake of the stage after a new light setup | Automatic | `apps/web/src/app/app.ts` |

The light setups keep their key from above the stage in each venue, so that a custom camera view
never shows light with no source. The light of the venue (design 4.5) changes the color, the
haze, and the grade.

## Look

| Feature | Code | Check |
|---|---|---|
| The setting "Quality" has the tier "Studio" for a 4K screen and a 4K film | `packages/render/src/quality.ts` | The drawer shows Studio, and a capture on a desktop uses it. |
| Round outlines of the near players | `packages/core/src/models/refine.ts`, `packages/render/src/fine-bodies.ts` | A close shot shows no corners on an arm or an ear. |
| Fine strands on the fur, and fine folds on thick skin | `packages/render/src/fur-strands.ts`, `fur-tile.ts`, `tools/rig/fur-flow.py` | A close shot in 4K shows single strands. |
| The grain of each material on the instruments and the props | `packages/core/src/models/grain.ts`, `packages/render/src/surface-grain.ts` | A close shot of a violin shows the flames of the maple. |
| The wood figure of the floor boards and the podium | `packages/render/src/stage.ts` (`STAGE_FINISH`) | A close shot of a foot shows growth rings. |
| Chairs, music stands, and a podium with real joints and edges | `packages/core/src/models/props.ts`, `packages/core/src/models/stage.ts` | A close shot of a chair shows the slats and the rails. |
| A color grade in Oklab, with a warm white light | `packages/render/src/grade.ts`, `packages/render/src/lights.ts` | White fur stays near white, and the foxes stay orange. |

## Camera

| Feature | Code | Check |
|---|---|---|
| The camera director: a timeline of cues, each with a focus, a motion, and a cut | `packages/core/src/shots/directed.ts`, `apps/web/src/ui/director.ts` | Add cues, play, and see the cuts. |
| The automatic plan as cues | `directed.ts` | The director button "Automatic" fills the timeline. |
| Front views of the conductor, and the low view | `directed.ts`, design 5.6 | The "Conductor" group of the focus menu. |
| Scenic shots of the stage dressing | `packages/core/src/shots/scenic.ts` | The "Background" group of the focus menu. |
| A part view from behind each seat, and an insert of the part on the stand | `part-view.ts`, `inserts.ts` | The "Parts from behind" group. |
| The bow of the conductor at the end | `bow-shot.ts` | The last cue shows the bow. |

## Video and pictures

| Feature | Settings | Code |
|---|---|---|
| MP4 render of the whole piece | 720p, 1080p, and 4K; 16:9 full frame, 16:9 with 21:9 bars, ultrawide, vertical 9:16 and 4:5, at 30 or 60 fps; the bow; the title card | `apps/web/src/app/render-video.ts`, `file-parts.ts`, `render-formats.ts`, `render-titles.ts`, `apps/web/src/ui/render-panel.ts` (key `orchestra.render-options`) |
| The subject stays in the frame of a vertical render | Automatic | `packages/core/src/shots/` |
| The studio button "Capture" and the capture editor | Size, texts, text styles, fonts, flag stickers | `apps/web/src/app/capture-*.ts`, `apps/web/src/ui/capture-editor.ts` (key `orchestra.capture-options`) |
