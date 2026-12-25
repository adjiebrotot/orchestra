# 4. Stage, cast, and look

## 4.1 Look

- Animal bodies from Tripo source meshes, each with a color map, a normal map, and glossy eyes
  with blink lids (4.4). The fur is matte, with a sheen and fine strands, and it shades smooth.
  Only the polar bear keeps its larger edges (`crease` of its body). The props and the plain parts
  of the instruments keep flat faces. The glossy parts of the instruments shade soft (4.5,
  materials).
- A cinematic stage light. The key light goes from the front of the stage to the back, so the
  shadows fall back. Rim lights behind the stage light the heads. Lamps hidden in the ceiling
  over the audience, in mirror pairs about the middle line, give soft visible beams in the haze,
  with dust motes (4.5, light and render).
- A warm shoebox concert hall: a tall rectangular room with cream and gold walls, the stage at one
  end, and rows of small warm lamps along the walls (4.5, Hall and venues). The low row of wall
  lamps has a gap behind the stage, so that no lamp floats above the orchestra. Settings also
  offers a Nordic Christmas town at night and a tropical island on a sunny day, in the same style.
- A square stage of glossy walnut planks with cut corners, a raised lip, and no steps, as in
  `orchestra-latest.png`. Yellow chairs and black music stands.
- Post effects make the image of a film: a bloom, a depth of field that is shallow in the close
  shots and slight in the far views, a thin haze in the hall, a warm color grade, a vignette, and
  a fine grain (4.5, post effects).
- The bear conductor stands on a podium at the front center. A chamber group has no conductor
  and no podium (4.2).

These product choices apply to each area:

- **Reference images first.** The reference images win over the values in the code. The values
  that 4.5 to 4.7 name describe the current models, and they are no targets. Design 1 says which
  image wins where two images differ. A newer product choice wins over an image, and its section
  names it.
- **Happy faces.** Each animal has a happy face. A face rule of the rig removes a sad look, such
  as raised inner brows or a crease that goes down over the eyes (4.4). The faces have no blush.
- **Natural balance.** A body that stands, or that plays with no chair, keeps its center of mass
  over the middle of its soles, where a real stance is most stable (4.4, seat).
- **Fur by shading only.** A body with a color map gets a sheen and strand normals on its fur
  faces (4.5, materials). The strands are only in the maps and the shading of the fur (4.5, "Added
  strands", "Fine strands"). The material has no shells, tufts, fins, or hair cards, in each shot
  and on each tier. Reason: shell fur put dark fuzz on the paws and noise on a close face, so one
  animal had two looks in the close and the wide shots.

## 4.2 Layout

The sections go into arcs in the standard order, with no gaps between the used sections. The
stage size follows the player count. Thus a string quartet sits close together on a small stage.

The standard order is the American seating of a professional orchestra, with the contrabasses
in a line at the back, as the Vienna Philharmonic seats them. The diagram shows it from above.

```text
                          back of the stage
┌──────────────────────────────────────────────────────────────────┐
│                        choir (on risers)                         │
│ back row 3:  percussion  contrabasses  timpani  trombones  tuba  │
│ back row 2:       horns   clarinets | bassoons   trumpets        │
│ back row 1:  keyboard  harp   flutes | oboes                     │
│ desk rows 1 and up: 1st violins  2nd violins | violas  cellos    │
│ desk row 0:   1st violins  2nd violins | violas  cellos          │
│     soloist (piano)        [bear on the podium]                  │
└──────────────────────────────────────────────────────────────────┘
                        front of the stage
```

- The strings sit in wedges, as in a real orchestra (seating plan, below). Desk row 0 holds only
  the first desk of each section, next to the podium. The other desks fill the desk rows behind
  it, so a large section has more rows. The rows spread to the side edges, as in the reference
  image (4.5, seat geometry).
- A harpsichord that is not the soloist of 3.8 plays the continuo. It stands on the center line
  (0°) of the first row behind the strings, with its tip toward the audience, so that its player
  faces the conductor over the case. The fit does not move it along the row (4.5, seat
  geometry). The contrabasses leave the back row and stand at its two sides: the first half,
  rounded up, at its left, and the rest at its right. This is the plan of Quantz for a concert in
  a hall (*Versuch einer Anweisung die Flöte traversiere zu spielen*, 1752, chapter XVII,
  section 1, §14). Reason: with the tip to the front, the audience sees only the narrow end of
  the case, and the case hides no string player.
- Another keyboard of the orchestra (a celesta or an organ that is not the soloist of 3.8) sits at
  the place of the piano soloist when the score has no soloist, as the piano of
  `orchestra-latest.png`. In a back row, its case and its open lid hide the conductor from the
  players behind it. With a soloist, it sits at the left of the harp, as the celesta of a
  professional orchestra. With no harp and no woodwinds, it then sits in the middle behind the
  strings.
- The instrument rows stand on the stage floor. Only the choir stands on risers. The layout
  clears the sight lines by the seat places only (4.5, seat geometry, lanes). A back desk of the
  strings looks through the gap between the two players of the desk in front of it. The winds,
  the brass, and the percussion look through the gap of the conductor between the second violins
  and the violas. A few players behind the strings stay blocked.
- The vocal soloists of 3.8 stand in front of the choir, on the lowest level of the risers,
  because a place beside the conductor covers the first violins or the cellos.
- The soloist of 3.8 stands or sits at the front left of the conductor, as in a concerto. A
  piano seat is always the soloist (3.8), so the piano stands there. Another soloist leaves its
  section row and stands next to the podium (4.5, seat geometry). It has no music stand, because
  a soloist plays from memory.
- **Chamber group.** A score with at most `CHAMBER_PLAYERS` players has no conductor and no
  podium, because a conductor for one pianist looks wrong. The players sit in a small arc at the
  stage center and face each other a little, as a real chamber group does. A score with no
  players keeps the conductor, so that the stage is not empty. `seatingFormOf()` of
  `seating/form.ts` gives one of three forms:

  ```text
     solo              recital                  chamber (a string quartet)
                    ┌───────────────┐
                    │ (P)    piano   )                  (V2)  (Va)
      (X)           └──────────────(  )            (V1)            (Vc)
                               (S)
   ────────────────────────────── audience ──────────────────────────────
   X: the player alone, P: the pianist, S: the partner in the crook of the piano,
   V1, V2, Va, Vc: the first violin, the second violin, the viola, and the cello
  ```

  - **Solo.** One player at the stage center faces the audience, with no music stand.
  - **Recital.** A pianist and a partner in the crook of the piano, as in a recital.
  - **Chamber.** Two to five players in one arc, in the order of the rows, so a string quartet sits
    in the classic half circle. The players of an arc sit.
  - No player leaves the group as a soloist. A player alone and the partner of a pianist stand
    when their instrument stands as a soloist (4.5, supports).

- Larger species sit farther back, so that a big animal hides no smaller animal. In the default
  view, a large species hides less than 10% of the head of each smaller animal.
- The joint search of the seats reads the footprint, the eye height, and the mesh of each body
  (4.5, lanes). A body that replaces the body of a species thus keeps the eye height of the old
  body (4.4, hand rig). The form of its footprint and of its mesh can still move the seats of
  other rows.

### Seating plan

The module `seating/` answers one question: where does each player sit? It is pure (the hard rules
of `AGENTS.md`), and it knows no animal, no mesh, and no score. `layoutScene()` then fits the real
animals into its rows (4.5, seat geometry).

```text
 Score ──> orchestraOf() ──> Orchestra ──> planSeating() ──> SeatingPlan ──> layoutScene()
 (score/)  models/orchestra.ts  (parts and     (seating/)      (form, rows,     (models/: fits
                                player counts)                 seats, stage)    the animals)
```

- **Input.** An `Orchestra`: the parts of the score, each with its instrument (a General MIDI
  family name), its player count, and the role `soloist` or `continuo`.
- **Output.** A `SeatingPlan`: the form of the group, the rows from the podium outward, one seat
  for each player, and the stage size. A seat holds the area, the row, the riser level, the
  position, and the facing. `seating/types.ts` gives the exact types.
- **Form.** `seatingFormOf()` gives `solo`, `recital`, `chamber`, or `orchestra` (chamber group,
  above).
- **Areas.** A soloist part stands at the place of the soloist. With no soloist part, player 0 of
  the first keyboard that does not play the continuo takes this place. The choir stands on the
  risers, and its vocal soloists stand on the lowest level. Each other player sits in a row.
- **Violins.** The first half of the violin parts, rounded up, are the first violins. The other
  violin parts are the second violins. Thus the ripieno parts of a Vivaldi concerto fill both
  wedges.
- **Desk rows.** `deskRowsOfSide()` gives the desk rows of each side: the violins on the left, and
  the violas and the cellos on the right. The first desk of each section sits in desk row 0. The
  other desks use the fewest rows whose arcs hold them (`desksInRow()`). In each row, each section
  with desks left gets one desk, and the rest of the row goes to the sections in proportion to
  their desks left. Thus the first part of a section sits in front of its later parts.
- **Back rows.** `BACK_ROWS` gives the rows behind the strings. With a harpsichord of the
  continuo, the double basses stand at its two sides (`backRowsOf()`). A group that a row lists
  twice splits its players: the first half, rounded up, at its first place (`playersOfRow()`).
  The harpsichord is the center seat of its row (`SeatingRow.centerSeat`), and the players at its
  sides pack outward from it. Another back row is centered as a group.
- **Positions.** Each row stands at least `ROW_GEOMETRY.rowStep` behind the row in front, on an
  arc around the podium center. It moves back until its players fit with the standard room of
  their instruments (`SEAT_ROOM`). The scene keeps the rows and their order, and calculates its
  own positions from the meshes.

The terms of the module:

- **Part.** One seat of the score: one line of the music, with its player count.
- **Section.** All string players of one group in the desk rows: the first violins, the second
  violins, the violas, or the cellos. One section can hold several parts.
- **Desk.** Two players of one part who share one music stand: players 0 and 1, then 2 and 3.
- **First desk.** The first desk of a section. Its outside player leads the section.
- **Back desk.** A desk of a section behind its first desk.
- **Desk row.** One arc of the strings around the podium. Desk row 0 is nearest to the podium.
- **Wedge.** The desks of one section in all desk rows, from the podium outward.
- **Back row.** A row behind the desk rows: the keyboards, the harp, the winds, the brass, the
  percussion, and the double basses.
- **Podium.** The box of the conductor. The plan measures each position from its center.
- **Riser.** A level above the stage floor. Only the choir stands on risers.

`docs/reference/orchestra-seating.md` gives the facts of a real orchestra, with their sources.

## 4.3 Species

Each species has one `SpeciesParams` in `SPECIES` of `models/species.ts`, and each species has a
body of its own (4.4). The table gives the species of each section.

| Section             | Species                                       | Section  | Species                    |
| ------------------- | --------------------------------------------- | -------- | -------------------------- |
| Violin, first seat  | rabbit (reference)                            | Flute    | fox, light tan (reference) |
| Violin, second seat | fox, red-orange with a white face (reference) | Oboe     | mouse                      |
| Viola               | cat                                           | Clarinet | wolf                       |
| Cello               | dog                                           | Bassoon  | beaver                     |
| Contrabass          | hippo                                         | Horn     | pig                        |
| Harp                | deer                                          | Trumpet  | monkey                     |
| Piano               | polar bear                                    | Trombone | panda                      |
| Timpani             | elephant                                      | Tuba     | rhino                      |
| Percussion          | badger                                        | Choir    | penguin                    |
| Conductor           | bear (reference)                              |          |                            |

- The fox plays in two sections, in the two colors of the reference image (`fox-red` and
  `fox-tan`). The two foxes share one mesh and one rig. The tan fox takes another palette of the
  same faces (`palette`) and, on a body with a color map, the color map of that palette.
- The polar bear plays the piano and each keyboard seat of 3.8. The penguins look like a choir in
  robes.
- The mouse, the beaver, and the monkey play with no chair (`noChair`), as a real mouse, beaver,
  or monkey stands on its hind legs (4.4, seat).
- Further seats of a section alternate their species variants: a third violin seat uses rabbits
  again.
- With the setting "No pig" (2.8), `NO_PIG_SPECIES` (the bear) takes each seat of the pig. It
  plays the horn with the shared hold of the horn (5.3), because the own hold of the pig fits only
  the pig body. The sound does not change.

```typescript
/** The parameters of one species (`SPECIES` of `models/species.ts`). */
interface SpeciesParams {
  /** The head height `H` of the body, in meters. */
  headHeight: number;
  /** The height of the seat above the floor, in H: the length of the seated legs. */
  seatHeight: number;
  /** The fur, the belly, and the accent colors (4.5). The UI seat dots read them. */
  colors: SpeciesColors;
  /** The body of the species (4.4): `'rabbit'`, `'fox'`, and so on. */
  body: BodyName;
  /** Another palette of the faces of the body (`Body.palettes`): the tan fox. */
  palette?: BodyPalette;
  /**
   * The scale of an instrument of `SCALED_INSTRUMENTS` for the species (4.6), 1 by default.
   * Also `violaScale`, `celloScale`, `bassScale`, `fluteScale`, `oboeScale`,
   * `clarinetScale`, `bassoonScale`, `trumpetScale`, `tromboneScale`, `cymbalScale`, and
   * `harpScale`.
   */
  violinScale?: number;
  /** `'suspended'` for a species whose arms cannot hold hand cymbals (4.6). */
  cymbalForm?: CymbalForm;
  /** The lengths of the longer lead pipe of the tuba, back and left, in meters (4.6). */
  tubaPipe?: readonly [back: number, left: number];
  /** True for a species that plays with no chair (4.4, seat). */
  noChair?: true;
  /** The place and the turn of the bow stick in the right paw (4.6). */
  bowGrip?: BowGrip;
  /** A seated tail that does not sway (5.1): the cat, whose tail hangs behind its chair. */
  seatedTail?: 'curl';
  /** Ears that hang beside the head, and do not twitch (5.1): the dog. */
  hangingEars?: true;
}
```

The head height `H` is the unit of the body. The head height and the seat height of a species
come from its body (`Body.headHeight`, `Body.seatHeight`). The bear has no body seat, so it uses
the fixed `seatHeight` of its species entry. The holds of 4.6 and the pose holds of 5.3 give each
value that follows the body in `H`, so one hold serves the species of different sizes, and a body
size change needs no hold edit (5.3, "Units").

## 4.4 Models

Code builds the instruments and the props as meshes with vertex colors. Each species
has a body: a source mesh, rigged into the body format. The app reads only the modules
of `packages/core/src/models/bodies/`, and the tools make them from the meshes:

```text
source FBX + chain (tools/rig/blender/hand/<a>/)  ->  build.py (headless Blender)  ->  <a>.blend
  ->  pnpm rig-export <a> (headless Blender)  ->  <a>.rig.glb
  ->  pnpm body-module <a> (no Blender)  ->  packages/core/src/models/bodies/<a>.ts and <a>-uvs.ts (the app reads only these)
```

The simple route makes the `.blend` of a new body with one script ("Simple route"), and a person
can also make it by hand ("Hand rig"). The test mannequin keeps a fixed rig file.

Each source mesh has its arms apart from the trunk, so no rig cuts an arm free. A chain changes
the form of its source only with point edits: pure maps of points in `redits.py` (or in the
shared `redits_lib.py` of `tools/rig/blender/hand/`), with their values in `edits` of `params.json`.
`build.py` moves the mesh with the maps, and `make_config.py` moves the joints with the same
maps, so that the bones fit the edited mesh. Reason: a map moves
each vertex and each joint by one rule, and a run gives the same bytes again. The `README.md` of
`assets/models/<a>/` gives the source, the steps, and the reason of each file.
[`docs/agents/rigging.md`](../agents/rigging.md) gives the details and the traps of the rig.

### Source meshes

- **Fidelity.** A source mesh stays as it is. The rig adds no stretch of a limb, unless a
  product choice sets an arm or a leg factor. The props and the instruments fit the body: each
  chair fits the legs, and a species with short arms plays a smaller instrument (4.6). Each edit
  is a point edit of the chain of the body (`redits.py` and `edits` of `params.json` in
  `tools/rig/blender/hand/<s>/`), which `build.py` applies to a copy of the source FBX. Thus the
  source file stays unchanged, and a run gives the same bytes again.
- **Replacing body.** A new body of a species keeps three things of its old body in the app view:
  the chair, the seat height, and the leg length. The source mesh sets the head, the face, the
  girths of the arms and the legs, the paws, and the tail. Reason: rules that copied the old body
  made the cat differ from its own mesh, and its paws then looked too large. A point edit can
  stretch the legs to the old seat (the edit `legs` of a chain), and the leg turns of the seat
  (`bind.legTurns`) keep the knees of the old body. `pnpm body-shape` measures the trunk and the
  limbs of the seated bind.
- **Colors.** The texture shows as one color for each face. A color rule of the rig can move the
  fur toward the color of the species in the reference images. The faces near a color edge of the
  texture take mixed colors, and the color blend of the render (`colorBlend`) spreads each such
  face into a smudge.
- **Color edges.** A large face across a sharp color edge gives a saw-tooth edge. A script cuts
  such faces along the edge in a copy (`colors.split`), and each new vertex lies on an old face.
  The rig takes the weights of the mesh before the cut. The cut adds few and large faces, because
  where the weights change fast, the skin moves a new vertex off its old edge and a small new face
  turns over. On a noisy texture, the cut follows the zero line of a smoothed side field
  (`assets/models/penguin/README.md`).
- **Intake spec.** A new mesh comes with its arms apart from the trunk and with clean quad rings,
  as the table below gives, so that the rig keeps its faces and adds only the arm segments and the
  weights.
- **Triangle budget.** `BODY_BUDGET` of `models/test-body-budgets.ts` gives the most triangles
  and the largest gzip size of the packed mesh of a body. `pnpm body-module` stops above it and
  writes no module. The rhino and the bear have budgets of their own (`BODY_BUDGET_EXCEPTIONS`),
  because their Tripo sources have more faces. The first download (7.2) and the frame time (9.7)
  stay the limits. The whole scene has no triangle limit of its own.
- **Licenses.** The project author made the meshes with Meshy or Tripo on a paid plan, and holds
  their rights. The files of `assets/models/` and `packages/core/src/models/bodies/` are under
  CC BY-NC 4.0 (the `README.md` of the repository), with no entry in the third-party license file
  (7.3).
- **Test mannequin.** `tools/rig/blender/mannequin.py` makes an original test body for the rig
  chain and for the Mixamo route (`assets/models/mannequin/README.md`). The preset `human` has the
  proportions of an adult, and the preset `animal` the mean proportions of the wolf and the
  rabbit. A band and a front stripe on each limb show a twist, and the palm and the back of the
  hand have two colors. The species `mannequin` has the animal preset as its body, from a fixed
  rig file. No section or piece casts it, so the app does not load it (7.2). The role tools test
  it with a recast role, such as `violinist@mannequin`.

| Intake point | Target | Reason |
| --- | --- | --- |
| Pose | An A-pose: each upper arm 30° to 45° below the horizontal. | A hanging arm and a raised arm then bend the shoulder about the same angle from the bind. |
| Arm gap | Each arm is free of the trunk from a shoulder line near the top of the upper arm, and stays clear of the trunk and the legs. | An arm that touches the trunk needs a cut with a flat cap, and bone heat then spreads the arm weights into the trunk. Both give flaps at the armpit. |
| Limb rings | Each arm and leg is a quad tube. Its rings have 16 vertices, stand at a right angle to the bone, and lie about 0.45 to 0.5 radii apart. | Close rings keep each turn step small and the faces between them from a spiral fold. A ring of fewer vertices shows a flat side when the arm twists. |
| Joint rings | At least 3 rings within one radius of each elbow and knee, and 2 of each wrist. | The helper bone of a joint spans these rings, so that the bend spreads over several faces. |
| Color edges | Each color edge of the texture lies on a ring or another edge, and no arm face crosses one. | Each face takes one color, so a face across a color edge gives a saw-tooth edge. |
| Faces | Most of the triangles in quads, and at most the triangles of `BODY_BUDGET` after the rig. | A triangle stops an edge ring. The budget keeps the download and the frame time. |

A GLB file holds only triangles. The glTF exporter writes the two triangles of a quad one after
the other, so the simple route joins each such pair into a quad again (`join_quads()` of
`simple_rig.py`).

### Rules of each body

- The animal faces -z, with its left side at -x. The mouth is near the middle plane, below the
  eyes. The bones have the names of 4.7, so that the pose code of section 5 drives each body.
- Each player is one `SkinnedMesh`: the body, the instrument, and the bow merge into one mesh,
  with one draw call, because one `Mesh` for each part gives too many draw calls for an integrated
  GPU. The static props merge into a few meshes.

### Export

`pnpm body-module <animal>` reads the rigged GLB file with no Blender and writes the module. The
entry of the animal in `ANIMALS` of `tools/rig/src/body-module.ts` gives its settings. A hand rig
holds the facts of its body in its `.blend` ("Hand rig").

- It turns the animal to face -z and scales it. It drops the props and the clips of the GLB file,
  because the app keeps its own, and it joins the digits of a paw into one `fingers` bone.
- It drops the eyes of the mesh, and puts the bead eyes of the app on eye bones of their own, so
  that they blink. A hand rig gives its eyes with objects of its `.blend` ("Hand rig"). A hand rig
  with no eye objects keeps the eyes of its mesh (`eyes` is `null`): each eye bone lies at the
  middle of the sphere that fits the eye faces of its side (`ownEyesOf()`), and the app adds no
  bead eyes. A lid on each eye blinks over them (`Body.lids`). Each eye bends to the head surface
  (`eyeBend()`), so its rim lies at the fur. `eyePush()` tests a coarse oval with no turn
  (`PUSH_OVAL`), so that the faces of the oval of the app do not move the eye places.
- A notch of the fur in a bead eye, or a crease beside it, comes from a few faces of the old eye
  socket. A body fixes it with a point edit of its chain.
- A bead eye is an oval of `EYE_SEGMENTS` faces around its long axis and `EYE_RINGS` steps up, and
  its light has the faces of `LIGHT_BALL`. Each oval turns in the plane of its eye so that it is
  upright in the front view (`uprightRoll()` of `models/eyes.ts`), because a bend on a sloped
  cheek leaned the tops of the two eyes toward each other, a sad look. Both lights stand at one
  place on the two eyes, to the upper left in the front view, as the reflection of one lamp does
  (`lightAcross()`).
- The tip of the nose comes from the vertices near the middle plane (`NOSE_PLANE`), or below a
  horn (`noseTop`). The head measures leave out a long nose, the whiskers, and the antlers
  (`headFloor`, `headCeiling`), because the holds in `H` start at the head.
- The mouth lies `MOUTH_DROP` below the tip of the nose. A body whose nose is far in front of its
  mouth, such as the pig, gives the height of its mouth line (`mouthHeight`), and its mouth is then
  the front of the lips on the middle plane at that height (`mouthOf()`, `Body.mouth`). Reason: a
  real player rests the mouthpiece on the lips (winds 2.1, 2.2). A new mouth point moves the
  instrument of the bind pose, and thus the seats (4.2). A hold can move the mouthpiece to the lips
  in place of it (`WindHold.lipShift`, 5.3).
- **Scale.** The scale keeps a landmark that the scene depends on: the shoulders of the bear for
  the conductor stand, and the shoulders, the ear tips, or the head top at the chosen size for
  each other body. A longer leg raises the landmark, so the trunk, the head, and the arms keep
  their size in meters.

### Rig file

The rig file `<s>.rig.glb` (`pnpm rig-export <s>`) holds one mesh of faces with one color each,
the skeleton of a body (`BODY_BONES`), a skin of up to four bones for each vertex, and up to
`RAISE_LIMIT` corrective shapes (`Body.raises`). A hand chain fits each shape in the pose of a
hold (`raise_key()` of `tools/rig/blender/hand/build_lib.py`). A shape of a paw can take its
weight from the turn of the paw (`BodyRaise.bone`), so that it follows the finger curl of a wind
hold. The rig config of a chain (`tools/rig/mesh-rigs/simple/<s>-tripo.json`) gives the joints
and the rules, each with a note. The rig file holds only the animal, so that other tools can read
it, and a role-neutral body holds no prop of a role. The seat of the config goes into the extras
of the asset as numbers ("Seat"), and only the preview images show a chair.

| Group | Config keys | Purpose |
| --- | --- | --- |
| Seat | `bind.legTurns`, `sit`, `bind.trunk`, `chair.front` | Bind a seated role in its pose of 5.2, with the haunch on the seat. |
| Arms | `armSegments`, `bind.bindSupination`, `bind.bindArms`, `bind.straightArms` | Spread the roll of an arm along the arm, so the skin does not twist. |
| Colors | `colors.tone`, `colors.dark` | Move the face colors toward the reference, and keep the black borders clean. |
| Face | `eyeShell` | Give the bead eyes their shells. |
| Tail | `bind.tailBind` | Lay a tail on the seat or the floor. |

**Arms.** A hold with the elbow out and level rolls the upper arm far, and the linear blend at
the shoulder then twists the skin and squeezes the arm flat. So a body takes arm segments with a
helper bone at the elbow and at the wrist (`armSegments`). The bind paw sets the zero of the paw
twist, so the rig turns it toward supination where a hold supinates far (`bind.bindSupination`).

**Straight bind.** A bind that bends a thick elbow or paw (`bind.bindArms`) makes the rest shape
a linear blend of that bend, and each pose blends its own bend on top of it. That gave a dark slit
at a bent wrist that no weight rule removed. So a body binds its arms as straight as the source
(`bind.straightArms`), and the skin blends one time, from the source. A straight arm has no elbow
plane, so the body gives the elbow axis of each arm (`Body.hinges`). The axis is the axis of the
bent bind of `bind.bindArms`, so that the upper arms and the paws keep their world turns in each
pose. A fold-free inner elbow needs a turn ramp about as long as the elbow radius times the bend
angle, and the same rule holds for a deep finger curl (`rows.knuckle` of a hand chain). A `raise`
shape of a bent elbow relaxes the faces that turn over in the pose of its rule.

**Role-neutral bind.** Each body of the app has a bind that fits no single role: straight bind
arms, and one bind supination of each paw for all roles. Reason: a bind bent for one hold gives a
rest shape that fits only that hold. So a body takes a new role with no new rig, which is the way
to one skeleton for each species and each instrument (Cast matrix). A body with `raise` shapes
fits each shape against all its roles, because a shape fits only the poses near its hold. A pose
gives the bend of a paw off its forearm as an angle (`pawBendR`), so that a new bind keeps the paw
in the world.

The bind supination of each paw is the value that makes the largest paw twist p95 of any role
smallest, over the roles of the cast matrix (`CAST_ROLES`) and the own roles of the body, each on
the sample of the matrix (`CAST_SAMPLE`). `pnpm bind-supination <species>` gives it from the
signed twists of one rig. A twist that passes 180° on the probed rig flips, so a value from such a
rig is a first value: the body rigs it, and a probe of the new rig gives the change that remains.
When the value of a side harms the own role of the body in the concert, the own role wins, because
the concert plays the own role and a recast role is only a test.

**Arm gate.** A fold count does not see a twisted or a flat arm. So `pnpm arm-check` reads all
arm measures of each arm against one table of limits (`ARM_LIMITS`). A change of a pose, a hold,
or a body runs it on request (9.8). The paw twist, the paw swing, and the flat share measure the
skin, so they count from the bind. The grip turn asks if the paw holds its prop in the accepted
way of the role (`ACCEPTED_GRIPS`). So it reads the twist of the paw in the frame of the posed
forearm (`GripFrames`), with the hanging arm and the palm inward as the zero. A new bind of the
same pose then keeps each grip, and one entry of a role holds for each body. A paw that faces its
tube in a shared wind hold with the elbow rule (the flute, the clarinet, and the right paw of the
trumpet, 5.3) has the palm turn in place of the grip turn: the angle between its palm and the palm
of the accepted player of the role, in the axes of the instrument (`ACCEPTED_PALMS`). Reason: a
real player keeps the turn of the hand on the instrument with any build of the arm.

A new bind of the same bone pose moves the zero of the lines that count from the bind
(`BIND_MEASURES`). So the gate keys the bind of each body. When the key differs from the base,
these lines take only their limits, `REBIND` marks a line that the margin alone fails, and the
gate compares the elbow and wrist ring widths in meters. A rebind must keep the pose of the bones,
so `pnpm arm-check --world --base` compares the posed arm joints and palms of the two trees.

A value over its limit fails when the base is within the limit. A value that is worse than the
base by its margin fails only past `NEAR_LIMIT` of its limit. Inside that share, it is `WORSE`
with exit code 0. The move twist is the value of one worst sample, so it takes only its limit. A
role with no entry in `ACCEPTED_GRIPS` has an `OPEN` grip until an entry comes from accepted
crops.

```typescript
/** The bind frames of the grip of one arm (`tools/rig/src/arm-check.ts`). */
interface GripFrames {
  /** The turn from the frame of the player (down, +x) to the bind forearm and its elbow axis. */
  readonly fore: Quaternion;
  /** The turn from the frame of the player (down, inward palm) to the bind paw and its palm. */
  readonly paw: Quaternion;
}
```

**Cast matrix.** The goal is one skeleton with which each species can play each instrument.
`pnpm cast-matrix` recasts each species into each role (a recast role, see "Retarget and
render"), and runs the arm gate and the clearance sweep on the shortest demo of the role. A recast
pair plays the shared hold of the instrument, because an own hold would hide a fault of the body.
A recast bowed string or wind takes the size rule of its instrument (4.6), and each other
instrument keeps the size of the app. The recast roles of `pnpm arm-check`, `pnpm pose-depth`,
and `pnpm close-views` take the same size (`tools/rig/src/recast-scale.ts`). `--quick` takes a
coarse sample, and `--set` and `--variant` change the holds in memory. A value over its limit
fails, unless the own pair of the role has the same open item. Run the matrix after a change of a
shared hold, a bind rule, or the skeleton, and compare the counts of each verdict. A body has few
shapes (`RAISE_LIMIT`), so a shape goes to the recast holds with the most folds.

### Hand rig

A body can also come from a rig that a person or an agent makes by hand in Blender, saved as
`assets/models/<s>/tripo-hand/<s>.blend`. `pnpm rig-export <s>` (`tools/rig/blender/export_rig.py`,
headless Blender) reads it and writes `<s>.rig.glb` in the format of "Rig file". Thus
`pnpm body-module`, the app, and the gates (`arm-check`, `cast-matrix`, `pose-depth`,
`close-views`) do not change. Reason: a rig that a program calculates again from the source on
each run moves vertices that a rule was not written for. A fix by hand or by a point edit is
local, and it shows in Blender before the export. A pose in Blender skins from the T-pose and the
app from the bind, so `pnpm pose-preview` and `tools/rig/blender/body_preview.py` show the app
pose of each moment on an export of the open `.blend`, with the bind as its rest.

Each species except the mannequin has the hand rig of a Tripo P2 mesh. A script chain in
`tools/rig/blender/hand/<s>/` makes each one: `params.json` and `base-config.json` hold its
values, `make_config.py` writes its rig config `tools/rig/mesh-rigs/simple/<s>-tripo.json`, and
`build.py` writes its `.blend` in headless Blender. `pnpm hand-chain <s>` runs the chain,
`rig-export`, and `body-module`. For such a body, the chain is the source of truth, and the
`.blend` is an output. Reason: git keeps the chain, so each worktree and each later round can make
the body again byte for byte. `pnpm hand-chain --all --check` runs each chain on a copy in
`scratch/` and compares each output except the `.blend` with the committed file. The mannequin
keeps a fixed rig file.

Rules of the weights of a chain:

- A long muzzle that lies as far from the head bone as from the ear bones takes face rows after
  the ear rows (`faceRows` of the params of the rhino), and each other share of the muzzle goes to
  the head. Reason: bone heat gave the muzzle shares of the ears, so it moved with the ears.
- In the arm rows, the elbow helper share rises from 0 to 1 at the elbow joint and falls to 0 on
  each side (`rows.control` of the params), so that the bend share grows linearly over the elbow.
  A jump of the bend share at the joint gives a crease and a point on the bent elbow.
- Each paw of the polar bear has one digit bone for each claw (`DIGIT_BONES`, `digit1` at the
  thumb side to `digit5`), a child of the fingers with its head at the base of its claw. Each claw
  spike follows its digit. The paw vertices follow the paw and the fingers, and the wrist helper
  only its own ring, so that the paw turns the full hand turn and one claw can press a key alone.

A trial of a hand rig keeps its files outside `tripo-hand/`, such as in `scratch/trials/` of
`pnpm rig-trial`, and exports only by path (`pnpm rig-export <s> --blend <file> --out <file>`),
so that no tool takes it for the body of the app.

```text
source mesh  ->  edits by hand in Blender (loop edges, smoothed vertices)  ->  mesh of <s>.blend
  ->  add_surface(..., eye_fans=False) of tools/rig/blender/body_armature.py (face colors, gloss nose)
  ->  armature, weights, bind, and shape keys by hand (body_armature.py can start them)
  ->  eye objects (place_eyes() of tools/rig/blender/body_eyes.py), or eye faces of the mesh
  ->  pnpm rig-export <s>  ->  <s>.rig.glb + <s>.rig.json (a text summary for diffs)
  ->  pnpm body-module <s>  ->  packages/core/src/models/bodies/<s>.ts and <s>-uvs.ts
```

`add_surface()` runs one time on the mesh: each face takes the color of the base color texture of
the source through the UVs of the mesh, by the color rules of "Rig file" (`polygon_colors()`,
`palette()`). The faces of the old eyes take the fur color, and with `eye_fans=False` the mesh
gets no gloss fan on them. The export reads the colors only from the face attribute `color`. A
hand rig can also show the color map of its source in place of the face colors (4.5,
materials): the mesh keeps the UV map of the source, and each new face gets UVs that sample the
fur next to it. The new band faces of a paw turn keep the UVs of the old band, and the maps tool
paints their texels as a fade from the forearm fur to the turned paw fur (`bandFade` of the
params, `tools/rig/band_fade.py`), so that no ring line with a step of tone shows. The export
calculates only the measures, with the functions of `tools/rig/blender/body_lib.py`, so that each
measure has one definition. It checks each point of the layout below, and stops with the name of
the first fault.

Each value of a hand rig, such as the bind, the joints, the weights, the keys, the bead eyes, and
the facts of the body, lives only in its `.blend`. The facts of the body (`BODY_FACTS` of
`tools/rig/src/body-module.ts`), such as the scale, the crease angle, and the width of the chair,
are custom properties of the armature, so that each fact has one place beside the rig that it
fits. `ANIMALS` keeps only the settings of the app: the role, the constant, and the GLB file. A
tool reads each value from the export (`<s>.rig.glb` or its summary `<s>.rig.json`), never from
the rig config of its chain.

| GLB item | Hand rig |
| --- | --- |
| Joints and parents | The bones of the armature, in the order of `BODY_BONES`, with the parents of `BODY_PARENTS`. |
| Bind nodes, inverse bind matrices | The world frames of the bones in the Action `bind`. |
| `POSITION` | The mesh in the bind: the basis and the shape keys `bind*`, moved by the linear blend of the bones. |
| `JOINTS_0`, `WEIGHTS_0` | The vertex groups. |
| `COLOR_0`, `COLOR_1` | The face attributes `color` and `color_base`, in linear RGB. |
| Materials `fur` and `gloss` | The material slots. |
| Targets `arm_raise_*` | The shape keys of these names: the move of the bind mesh from the key at 0 to the key at 1. |
| Targets `arm_down_*`, `legs_straight_*` | Calculated: the moves that give the source back in the pose of the sheet (`correctives()`, `split_shapes()`). |
| Clip `reference` | The rest pose of the armature: the pose of the sheet. |
| `seat` | The custom property `seat` of the armature. The export measures the top (`seat_masks()`). |
| `raise` | The custom property of the mesh that has the name of each key `arm_raise_*`. |
| `hinges` | The custom property `hinges` of the armature. |
| `eyes` | The eye objects `eye_L` and `eye_R` in the bind: the middle, the unit direction, and the size of each eye (`eyes_of()`). |
| `ownEyes` | With no eye objects: the middle of the sphere that fits the faces with the boolean face attribute `eye` and no `plain` on each side, in the bind (`own_eyes_of()`), and the triangles of all eye faces of the side (`faces`). Each eye vertex follows only `head`. |
| `lids` | With eye faces and the custom property `lids` of the armature: the turn from open to closed, the hinge axis of each side turned by the head into the bind, and the triangles with the boolean face attribute `lid` of each side (`lids_of()`). Each lid vertex follows only `head`, and lies farther from the middle of its eye than each vertex of the ball. |
| `body` | The custom properties of the armature that hold the facts of the body (`BODY_FACTS`). |
| `rim` | The boolean face attribute `rim`. |
| `TEXCOORD_0`, `texture` | With the custom property `texture` of the mesh object (the web copy of the color map): the active UV map, with v from the top edge. A gloss face and a face with the boolean face attribute `plain`, such as a whisker, take (-1, -1). |
| `trunk` | Calculated: the largest turn of a trunk bone from the pose of the sheet to the bind. |
| `headShift` | The custom property `headShift` of the armature, in the body axes. `pnpm body-module` adds it to the head center of the holds, so that a nose that moves from the slot `gloss` to the slot `fur` moves no hold. |
| `headFactor` | The custom property `headFactor` of the armature, for a rig that scales the head about the neck joint. `pnpm body-module` measures H and the head center before the factor, so no hold moves. |
| `neckFactor` | None. The mesh holds the form. |

The layout of the `.blend`:

- **Units and axes.** One Blender unit is one unit of the body: the T-pose source is 1 unit from
  the soles to the top (`import_source()`), with the soles at z = 0. The animal faces -Y, with its
  left side at +X. A form change in the mesh, such as longer legs, keeps the units, so that the
  facts in units, such as `headFloor`, keep their meaning. The mesh and the armature have no
  transform.
- **Objects.** One mesh, one armature, and the eye objects `eye_L` and `eye_R`, or no eye objects
  for a mesh with eye faces. The export skips the objects of other types. The custom properties
  of the armature are on the armature object, and the export also reads them from the armature
  data.
- **Armature.** The rest is the T-pose of the source. The bones are the bones of `BODY_BONES`
  with no eye bones: the body bones, the optional `tail_tip` and `jaw`, and all or none of
  `ARM_SEGMENT_BONES`. The Z axis of each bone points to its hint, at a right angle to the bone,
  as `frame()` of `body_lib.py` does: up (+Z) for `root`, the feet, the toes, the tail, and the
  jaw, the palm for the arm bones and their segments and helpers, and forward (-Y) for the other
  bones. Each bone has one B-Bone segment, the quaternion rotation mode, and no constraint.
- **Bind.** The Action `bind` holds the seated, role-neutral bind ("Role-neutral bind") at its
  first frame. A bone with no key keeps its rest, and no bone scales. The arm segments and the
  helpers turn by the rule of the app (`driven_turns()`): the helper keys them, and the export
  checks them.
- **Mesh.** The material slots are `fur` and `gloss`. The mesh has no gloss faces of an eye, and
  `pnpm body-module` stops for a file with eye fans. The nose has gloss faces on the head bone
  alone ("Export"), or fur faces with the color map. Reason: flat gloss facets in one color showed
  a light square in the key light and no painted nostrils. A mesh with no gloss face writes no
  gloss primitive. The face attribute `color` gives one color to each face. Each vertex has 1 to
  `BODY_INFLUENCES` weights that add up to 1. The mesh has one Armature modifier, with no
  envelopes and no preserve volume, and no other modifier. A face can have more than three
  corners, and the export divides it as Blender does.
- **Eyes.** Each eye object is a mesh with the bone `head` as its parent. In the bind, its origin
  is the middle of the eye, its Z axis the direction in which the eye faces, its Y axis up along
  the plane of the eye (the turn of `addEye()`), and its even scale the head height `H` of the
  eye. Both eyes have one size. The mesh of the object is a preview of the eye of the app, and the
  export reads only the transform. `pnpm body-module` measures the bend where the axis of the eye
  meets the head surface, and it reports a front of an eye that the head covers (`eyePush()`).
- **Eyes of the mesh.** A mesh whose color map paints its eyes, such as the eyeballs of a Tripo
  mesh, keeps them in place of the eye objects: their faces have the face attribute `eye`, the fur
  slot, and the UVs of the source, and each of their vertices has the weight row `head` 1. Reason:
  a blink of an eye bone flattens a ball and opens its socket into the head. The export refuses
  eye objects and eye faces in one file. `pnpm body-module` gives the eye faces the wet finish
  `eye` (`EYEBALL_FINISH`), or the `eyeFinish` of the body, and lists them as `Body.eyeballs`.
  Each ball shades smooth (`bodyNormals()`). The eye light of the players (4.5) gives each eyeball
  its highlight, so the ball carries no catchlight mesh. The sphere fit of the eye middle skips the
  eye faces with `plain`.
- **Lids.** Such a mesh can have a lid on each eye: a part of a sphere around the middle of the
  ball, a little larger than the ball, with the face attribute `lid`, the fur slot, the face
  colors of the fur next to the eye, and UVs of a clean fur patch of the color map. The file holds
  the open lid, turned up into the head about its hinge axis, and each lid vertex has the weight
  row `head` 1. `pnpm body-module` moves each lid vertex onto the eye bone of its side, and the
  blink turns the eye bone about the hinge axis by up to the angle of `lids` (5.1). Reason: a turn
  about the middle keeps the lid outside the ball, so the ball keeps its form and the socket stays
  closed. The lid reaches past the dark inner lining of the socket, and each edge stays under the
  head surface when the lid is open or closed. A strip at the lower edge turns in toward the ball,
  so the moving edge shows no gap.
- **Shape keys.** `Basis` is the T-pose source. A key `bind*`, such as `bind_sit`, is a fix of the
  bind at the weight 1, such as the haunch on the seat or a crease. A key `arm_raise_<side>`, then
  `arm_raise_<side>2`, is a corrective shape of "Rig file", at most `BODY_RAISES`, in the order of
  the keys.

`tools/rig/src/body-module.ts` gives the types of the extras that the export writes
(`SeatExtras`, `EyeExtras`, `OwnEyeExtras`, `LidExtras`). The custom properties of the `.blend`
have no TypeScript type, so their shapes follow:

```typescript
/** The custom properties of the armature object of a hand rig (`tools/rig/blender/export_rig.py`). */
interface HandRigArmature {
  /** The palm hint of the left arm bones, in Blender axes. The right side mirrors it. */
  readonly palm: Vec3;
  /** `SeatExtras` with no top, in the units and the axes of the body. */
  readonly seat: Omit<SeatExtras, 'top'>;
  /** The unit elbow axes of straight bind arms, in Blender axes (`Body.hinges`). */
  readonly hinges?: Readonly<Record<Side, Vec3>>;
  /** The height of the landmark in the app, in meters: it sets the scale. */
  readonly height: number;
  /** The crease angle of the fur, in degrees. */
  readonly crease: number;
  /**
   * The lids of the eyes of the mesh: the turn from open to closed in radians, and the hinge axis
   * of each side in Blender axes, in the rest. A positive turn closes the lid.
   */
  readonly lids?: { readonly angle: number; readonly L: Vec3; readonly R: Vec3 };
  /** The width of the seat of the chair, in meters. Each other fact of `BODY_FACTS` is optional. */
  readonly seatWidth?: number;
  /** The room behind the back on the chair, in meters. */
  readonly backRoom?: number;
  /** The lowest height of the head measures, in units. */
  readonly headFloor?: number;
  /** The largest turn of the head to each side in a cue of the conductor, in degrees (5.4). */
  readonly cueHeadLeft?: number;
  readonly cueHeadRight?: number;
  /** The angle up of the left hand at the cue point of the conductor, in degrees (5.4). */
  readonly cueLift?: number;
}

/** The custom property of the mesh for each key `arm_raise_*`, under the name of the key. */
interface HandRigRaise {
  readonly side: Side;
  readonly bone?: 'forearm' | 'hand';
  /** `BodyRaise.turn` as w, x, y, z, in Blender axes. */
  readonly turn: readonly [number, number, number, number];
  /** `BodyRaise.fade`, in degrees. */
  readonly fade: readonly [full: number, none: number];
}
```

The rest of the armature is the T-pose, and the app blends each pose from the bind. So a pose in
Blender differs from the same pose in the app where a vertex has bones with different turns. An
import of the GLB file into Blender shows the skin of the app, because its rest is the bind.

### Simple route

A clean quad mesh with the arms apart from the trunk, such as a Tripo mesh in a T-pose, can take
the simple route: `tools/rig/blender/simple_rig.py` with a config of
`tools/rig/mesh-rigs/simple/`. It makes no cut, no cap, no remesh, and no rebuild, so the body
keeps the form of its source. It writes the `.blend` of a hand rig, and `pnpm rig-export` and
`pnpm body-module` follow ("Hand rig"). The simple route takes no mesh whose arms join the trunk
(the intake table of "Source meshes").

```text
source (FBX with quads, or GLB) + base color  ->  weld, face colors (add_surface())
  ->  limb factors (limbs)  ->  edge ring splits on the arms (rings.subdivide)
  ->  armature and seated bind of the config  ->  bone heat, weight smooth, roll split
  ->  bead eyes and facts  ->  <a>.blend  ->  pnpm rig-export  ->  pnpm body-module
```

- **Quads.** An FBX source keeps its quads, and a GLB source holds only triangles. The join of a
  GLB into quads (`joinQuads`) is a guess, so a quad source comes as an FBX file.
- **Limbs.** An arm factor gives the reach of the role, and a shin and a thigh factor give the seat
  of the old body (`limbs`). Each factor is a plain stretch along the bone or the height.
- **Rings.** A new ring halfway between two arm rings splits each edge of the quad edge ring
  between them at its middle (`rings.subdivide`), so that each roll segment has about two rings and
  each elbow the joint rings of the intake table. Reason: a plane cut goes through the faces at any
  angle and leaves slivers, and a new ring on the quads follows them. An edge ring that holds a
  triangle or a pole takes no split.
- **Roll split.** Each vertex keeps its weight on the roll segments of its arm part, and the
  segments share it by the place of the vertex along the bone (`rollSplit`). Reason: bone heat
  gives each segment its weights by distance, so the roll gathered in bands at the segment
  borders, and the faces twisted into a spiral.
- **Loose parts.** Each part other than the body, such as an eyeball or a whisker strip, takes the
  head bone alone, because bone heat gives a loose part no sure weights.

**Rules of the Tripo bodies.** Each body of the app is the hand rig of a Tripo P2 mesh that a
chain makes (`tools/rig/blender/hand/<s>/`). The `README.md` of `assets/models/<s>/` gives the
source, each point edit with its values and its reason, and the scale of the body. These rules
hold for all of them:

- **Look target.** The source FBX is the target of the look of its body. The color map keeps the
  colors and the eye paint of the source (`tools/rig/tripo-maps.py`), and the crease angle is 180°,
  as the smooth shading of an FBX viewer. A map tool of the species (`tools/rig/<s>-maps.py`) can
  move the fur toward the reference images or add fur strands (`STRANDS`), and its README gives
  the reason. The red fox takes a darker, redder fur (`RED_STEP` of `tools/rig/fox-maps.py`), a
  product choice.
- **Scale.** A body that replaces a body keeps the eye height or the crown of the old body
  (`metersPerUnit` of its chain), so that the layout and the camera framing stay (4.2). A body
  that must read larger than its neighbor takes a larger scale for that product reason, and its
  README gives it (the dog, the monkey, the deer).
- **Eyes.** A mesh keeps the eyeballs of its source, with a blink lid on each eye ("Hand rig").
  A source with no eyeball gives the faces of each painted eye the face attribute `eye`. An eye
  whose map paints a light takes the finish `varnish` and no eye light. The build of the player
  gives such an eye the sharper gloss of `lacquer` (`wetEyes()`), because the wide highlight of
  `varnish` lays a haze over the pupil. An eye with no painted
  light takes the finish `eye` and the eye light (4.5). An eye that reads too large, or that shows
  white above the iris in the play view, gets a smaller ball, and its upper lid turns down a
  little (`lidLower`).
- **Paws.** A front paw that reads too large on its arm gets smaller past the wrist joint (the
  point edit `paw`). The edit scales about the wrist joint after an arm stretch, so the forearm
  keeps its girth up to the joint. The bear keeps the paws of its source.
- **Reach.** A body whose arms cannot reach the grips of its role takes longer upper arms and
  forearms (the point edit `armStretch`), and its paws keep their size. The edit moves each point
  of the arm and the paw fully along the arm, so each ring keeps its form. A species with short
  arms can also play a smaller instrument (4.6).
- **Paw turns.** A paw turns about its forearm by whole steps of a closed wrist ring, and each
  elbow axis turns, so that each part of each arm takes at most about 45° of roll or twist in the
  moments of its role. The turn takes each vertex that the edges join to the far ring of the
  turned band, and the part past that ring fades to its turned form over `turnFit`. Where the arm
  loops stop at poles, a bridge of new quads joins the ring again (`turn_hooves()`). Where an elbow
  band holds a triangle or a pole, one edge ring cut halves each band (`seed_rings()`).
- **Weights.** The first arm row starts near the clavicle share that bone heat gives the armpit
  (`rows.control`), and the key `bind_pit` keeps the bind mesh of the earlier rows. An arm that
  points forward in the source takes rows by the place along the rest arm (`rows.axial`). A
  muzzle, a trunk, or a low ear lobe that bone heat gives shares of the chest or the shoulders
  takes the head bone, with a share of the neck bone toward the tip of a trunk.
- **Folds.** A small fold of the source surface that the app shades as a dark triangle gets a
  relax (`fold_relax()`), because the app makes its normals from the form and not from the custom
  normals of the file.
- **Stance.** A body with no chair (4.3), and a body that stands in the pose of its source, such
  as the hippo and the penguin, keep the legs of the source in the bind.
- **Tails.** A long tail of a seated body goes back over the back edge of the seat and hangs
  behind the chair (`bind.tailBind`, the key `bind_tail`), and its rows start at the root loop of
  the tail. Reason: a tail on the seat went through the seat, or made the chair deeper. A round
  tail is a bump of the haunch, and it moves with the hips.
- **Beak.** The beak of the penguin opens: the build cuts the closed beak along the mouth plane, a
  dark cap closes each part, and the lower beak follows the jaw bone (`jaw`), which turns at the
  back of the slit, as the jaw of a real bird does.

### Seat

- A seated role binds its mesh seated. The export puts the soles on the floor and the haunch on
  the seat. The chair fits the body (`Body.seatHeight`, `chairDepth`, `chairWidth`,
  `backRoom`), so the feet touch the floor. The seat is level, and it ends where the thighs leave
  it at the haunch (`chair.front`).
- The rig writes the seat of its config into the extras of the asset (`seat`, `SeatExtras` below),
  and the export fits the seat of the app to it.
- The sit lowers the underside of the haunch onto the seat.
- A hand chain has no sit step of the rig config. The seat top is the lowest body point over the
  seat, so a round haunch can hang over the seat with a gap. A key `bind_sit` (`sit_move()` of
  `tools/rig/blender/bind_edit.py`, `sit` of `params.json`) then moves the haunch underside behind
  the hip joints down onto the plane of the thigh underside, and the seat height does not change.
  Each slice across the seat moves as one (`across`), so the cross section of the haunch keeps its
  round form.
- A seated bind of a round belly can take a key `bind_belly`, which relaxes the belly that the
  seated thighs pull back into a ridge. The key fades out under the arms, so that the upper arms
  keep their room.
- A seated body keeps the legs of its mesh, and its chair fits them. It sits as a real player
  does: the thighs slope a little down, the seat carries most of each thigh, and the shins stand
  near vertical. A body with a wide haunch takes a wider chair (`seatWidth`), and a body with a
  round back takes more room behind the back (`backRoom`). A long tail hangs behind the chair
  (4.4, simple route).
- The polar bear is the largest player, as a real polar bear is larger than the other animals of
  the cast. The piano grows only a little with it (`PIANO_SCALE`), because a larger piano hides
  the players behind it. It stands on longer legs (`PIANO_LIFT`) with its lid on the short prop
  stick (`PIANO.lidAngle`), so that the keys stand at the height that the upright trunk of the
  bear needs, and the faces of the players behind it show over the lid.
- The polar bear sits on a bench that fits its haunch and legs (`benchFitOf()`), as a real
  pianist sits on the front half of the bench: the whole haunch sits on the seat, the thighs slope
  a little down from the hips to the knees, the shins stand near vertical, and the feet stand
  flat. Only the slope of the thighs in the bind sets the height of the bench. The thighs slope
  down at most about 25°, because a steeper slope puts the haunch on the front edge of the bench,
  and the bear looks as if it stands up. The bench reaches back from the front edge of its fit to
  at least `PIANO_BENCH.bodyDepth`. The deer sits on the stool of the harp.
- The mouse, the beaver, and the monkey have no chair (`noChair`). Each binds standing on the legs
  of its source, and its seat top is the lowest point of the body between the legs. The monkey
  stands erect, as a brass player does: its hips stand over its feet, its knees bend a little, and
  its shoulders stay over its hips, so its center of mass stays over the middle of its soles. It
  plays a smaller trumpet (`trumpetScale`), and its head stays upright (5.3), because with the
  trumpet of the app its arms reached the valves only with the trumpet far below the level.
- The hippo, the elephant, the badger, the rhino, and the penguin stand to play, in the standing
  pose of their meshes. The seat height of the badger and of the elephant is a point of the body
  between or behind the legs, and the app builds no chair under it. The rhino stands as a real
  tubist on a strap does.
- A seated body that also stands as a soloist (`soloist` of `ANIMALS`) keeps the leg shapes of
  its sheet pose (`standingBody()` of `models/body-rig.ts`).

```typescript
/** The seat of a rig in the extras of its GLB file, in the units of the body (`body-module.ts`). */
interface SeatExtras {
  /** The seat of the app that takes its place: `chair`, or `bench` for the piano bench. */
  readonly prop: string;
  /** The height of the seat top: the lowest point of the body over the seat. */
  readonly top: number;
  /** The z of the front edge and of the back edge of the seat. */
  readonly front: number;
  readonly back: number;
  /** The half width of the seat on x, around the middle plane. */
  readonly halfWidth: number;
}
```

### Retarget and render

```text
 packages/core/src/models/bodies/<a>.ts: Body (packed mesh, heads, palms, sheet arms)
        | bodyRig() (models/body-rig.ts)
        v
 BodyRig: the skeleton of the player (arms straight down), the constants of the arms
        |                                   |
 buildBody(): the body in the         poseAt() pose of the player (5.1), each frame
 bind pose of the player, two bones of          |
 the player for each corner (footprints,        v
 hanging arms, tests)                       poseBodyBones(): the body bones from the
                                            bones of the player, the corrective weights
                                                |
                                                v
                                            the scene: one SkinnedMesh, 4 bones and morph
                                            targets (packages/render/src/player.ts)
```

- **Retarget.** The app keeps its own motion (5.3, 5.4), so it drives the body bones from the
  pose of the player in each frame. The skeleton of the player has each arm straight down,
  because the pose code reads a hanging arm in the bind pose (5.2). Each paw turns toward the
  forearm up to `PAW_TURN`, because the skin bends well only near its clips. A pose can give a
  paw its own turn (`pawTurnL`, `pawTurnR`, `pawBendR`). Each shape takes its weight from the pose
  alone (`raiseWeight()`), so the rule of stateless poses holds.
- **Render.** The fur gets smooth normals within the crease angle of the body (`crease`,
  `bodyNormals()`). A body can also blend its face colors (`colorBlend`), and no body of the app
  takes it. A corrective shape changes the normals of the corners near its moved vertices only, so
  `bodyCorrectiveNormalsSteps()` calculates these corners again for each shape, and no other.
- **Fine bodies.** The outline of a body shows the corners of its triangles in a close shot. So the
  high tier shows a fine body for each player that is large in the picture (`fineBodyPixels` of
  2.6). `refineMeshSteps()` of `models/refine.ts` cuts each triangle into four and keeps the old
  vertices. Each new vertex lies on a smooth curve between the two ends of its edge
  (`LARGEST_BEND` limits the curve), so an elbow and a paw show round outlines. The instrument
  keeps its triangles. The build runs in slices after the first frame (`fine-bodies.ts`), so the
  first frame does not wait for it. The wireframe view shows the coarse bodies.
- **Bind mesh.** `buildBody()` gives the mesh in the bind pose of the player, with two bones for
  each corner, for the footprints, the budgets, and the tests.
- **Recast role.** A role tool tests a body in a role that is not its own with a recast role
  `<role>@<species>` (`recastScene()` of `pose/test-scene.ts`). The species takes the seats and
  the instrument of the role in the test scenes only, and the cast of the app does not change.

### Clips

A clip of a person, such as a Mixamo animation, can move a player in a moment with no play: a
walk on, a bow, applause, or an idle. A clip cannot follow the notes, so the concert keeps
`poseAt()` (5.1). Only the gallery plays a clip now (`clip`, 7.1). Design 8.1 gives the license
rule of the Mixamo files.

```text
 Mixamo FBX or GLB file (outside git, 8.1)
   | pnpm mixamo-import (headless Blender: no prefix, meters, one animation for each take)
   v
 <dir>/<name>.glb --> readSourceFile() (models/source-clips.ts): the rest pose and the keys
   | retargetClip() (pose/retarget.ts), one time for each body, on clipTarget()
   v
 PlayerClip: the rotations of BONE_NAMES and the root offset at CLIP_RATE frames a second
   | clipPoseAt() (pose/clip-pose.ts), in each frame, with no state
   v
 AnimalPose --> poseBodyBones()
```

```typescript
/** A clip on the skeleton of a player: plain data that the clip layer reads with no state. */
interface PlayerClip {
  readonly name: string;
  /** The frames for each second (`CLIP_RATE`). */
  readonly rate: number;
  readonly frames: number;
  /** One quaternion for each bone of `BONE_NAMES` in each frame, relative to the parent. */
  readonly rotations: Float32Array;
  /** The offset of the root bone in each frame, in meters, in the model axes. */
  readonly rootOffsets: Float32Array;
  /** The depth of the lowest sole under the floor before the floor rule, in `H`. */
  readonly floorDepths: Float32Array;
}
```

- **Bone map.** `MIXAMO_BONES` gives the bone of the player of each Mixamo bone, or none. Of
  several bones that drive one bone, the last bone of the chain gives the turn: `spine` takes
  `Spine1`, and `chest` takes `Spine2`, which carries the arms and the neck. The roll of a Mixamo
  forearm turns its hand, and the turn of the hand reaches the twist bone (`TWIST_SHARE`). The
  four long fingers give one curl of the `fingers` block (`FINGER_CURL_SHARE`).
- **World turns.** A clip stores each turn relative to the T-pose of the source, so a rename of
  the bones alone does not work. The retarget reads the world turn of each source bone from its
  rest pose. Thus the rolls of the source bones do not matter.
- **Rest compensation.** Each limb bone of the player first turns from its bind pose to the
  direction of its source bone in the rest pose of the source: the hanging arm goes to the T-pose
  with the palm down, and a seated thigh goes down. The trunk, the head, and the feet keep their
  bind form, because both rest poses stand upright with the head forward and the feet flat. Thus
  each animal keeps its own lean.
- **Axes and size.** The left side of the source goes to -x, and its up to +y. The up of the
  source is the axis of the file nearest to the line from the hips to the head, because that line
  leans forward a little, and the floor rule then reads a forward walk as a rise. The source has
  no chin, so its `H` is its height over `HUMAN_HEADS`, the canon of figure drawing.
- **Hanging arm rule.** A human arm that hangs at the side goes straight down into the round
  trunk of an animal. Thus each arm bone blends its rest compensation toward the turn to the side
  arm of the body, by the share of the source arm that hangs (`HANG_FADE`, the angle of the line
  from the shoulder to the wrist). The side arm is the arm of `hangingArm()` (5.2) with no forward
  swing and no elbow bend: the smallest angle out to the side at which it clears the torso and
  the legs. The source gives the swing and the elbow bend, so the arms hang along the sides. A
  raised arm, a clap, and a T-pose keep the plain retarget.
- **Meeting paw rule.** The shoulders of an animal are wider in `H`, so the paws of a human clap
  stay apart. Thus a wrist near the middle plane of the source chest (`MEET_FADE`) keeps its
  distance from the plane in `H`, by a two-bone swing of the arm (`meetPaws()`).
- **Clearance rule.** The large head of an animal fills the place of a raised human hand, and its
  round trunk the place of a clap. Arms that reach in front of the chest (`FRONT_FADE`) first
  lift together about the side axis of the chest, up to `LIFT_LIMIT` (`liftArms()`). This turn
  keeps the distance of each wrist from the middle plane, so the paws of a clap meet above a round
  belly. Then each upper arm that is still in the body turns about the shoulder joint by the
  smallest turn that moves the deepest arm point out (`clearArms()`). The forearm and the paw keep
  their turns, so a wave still waves beside the head. The body of the rule is a stack of
  horizontal slices of each body bone (`clipBody()`), one time for each body.
- **Walk rule.** A standing foot moves back under the hips by the turns of the leg, and these
  scale with the leg length. Thus the hips move across the floor by the ratio of the leg lengths,
  from the hip joint over the knee to the ankle, and a standing foot keeps its place.
- **Floor rule.** The legs of an animal are shorter in `H` than human legs, so a move of the hips
  puts the soles under the floor or in the air. Thus the lowest sole of the player keeps the
  height of the lowest sole of the source, in `H` (`solePoints()`). A foot on the floor of the
  source stays on the floor, and a jump stays a jump.
- **Gallery.** The animals of a clip stand, and the bones of the instrument hide, because a clip
  cannot hold an instrument. The dev and preview servers serve the clip files from a local folder
  (`PAWCHESTRA_CLIPS`, `scratch/clips/` by default), so `dist/` gets no Mixamo file (8.1).
  `pnpm clip-views` shows a clip from the four sides, and measures the floor depth and the depth
  of each arm part in the body.

## 4.5 Visual values

One world unit is one meter. The code files that each block names hold the values. The colors
come from samples of the reference images. Tune the light first, and change a base color only
when no light value can match the lit pixels of the reference.

**Colors**

- **Scene colors.** `SCENE_COLORS` of `models/colors.ts` (chairs, stands, sheets), `STAGE_COLORS`
  of `models/props.ts` (stage, risers, podium), and `HALL_COLORS` of `packages/render/src/hall/hall.ts`.
  The hall is a room of warm cream plaster, deep red brown wood, gold, and red cloth under an amber
  light (`HALL_LIGHT`). The wood of the walls, the organ case, and the skirt of the stage is a deep
  red brown with no green and no gray in it, as in `hall-target.webp`. The ivory has a little pink
  in it, so that it does not read as khaki in a dim light. The boards of the stage get a red tint in
  the hall only (`HALL_WOOD.stageTint`). The room above the stage is darker than the stage. The
  stage is an amber wood with a tone for each plank and dark seams, and a baked light
  (`SIDE_GLOW`) keeps its sides from black. The chairs are a honey wood. The music stands are
  black with a neutral gray desk, because black desks were the largest shapes of some close shots.
- **Species colors.** `SPECIES_COLORS` gives each species the fur, the belly, and the accent color.
  A body keeps the face colors of its rig (4.4). The UI seat dots read the fur color, and a
  color rule of a rig can move the fur toward it. All bead eyes are black with a light. A body that
  shows the eyes of its mesh takes the eye colors of its color map (4.4, "Hand rig").
- **Instrument colors.** `INSTRUMENT_COLORS`. The bowed strings are varnished wood with a lighter
  top and darker edges, ebony fittings, a rosewood chin rest, and a dark gray shoulder rest. The
  clarinet and the oboe are black lacquer with silver keys, the bassoon is a dark red wood, the
  flutes are silver, and the brass is gold with lit bells and nickel silver trim. The piano is a
  black polish with a gold plate, light steel strings, and copper bass strings in its open case
  (`PIANO_INSIDE`). The harp is a pale varnished wood with a lighter soundboard, gilded parts, and red C
  strings and dark blue F strings. The timpani are a deep red-brown copper in a black frame with
  chrome lugs (`kettle`), because a lighter copper read as a peach plastic in the hall light. The
  heads of the timpani and the drums are a warm cream (`drumHead`), because a white head clipped
  to white. Each timpani head uses the `drumhead` finish. Its outer rim darkens toward the hoop
  (`KETTLE.headRim`) for a soft shade. The drums are a red lacquered wood with chrome or wood
  hoops, the cymbals are bronze with darker lathe rings, and the xylophone is rosewood over
  aluminum tubes.

**Materials**

All meshes share the values of one `MeshStandardMaterial` with vertex colors and crease normals
(`models/shading.ts`), so each player has one material and one draw call. Each program variant
of the players (skin, morph count) gets its own copy of the material and a depth material
(`packages/render/src/variants.ts`), and the scene pass draws the players of one copy together. A
pass draws a player only when its camera sees the sphere of the pose
(`packages/render/src/bounds.ts`). A frame poses only the players whose cull sphere or whose shadow
meets the view of the camera (`packages/render/src/pose-cull.ts`, 9.7). The corners with the same
values share one vertex, and the depth passes and the shadow maps draw a depth geometry with only
the positions, the skin, and the morph positions (`packages/render/src/shared-corners.ts`), so the
GPU skins each vertex one time. The bone matrices of a player are the matrices of its pose in the
axes of the mesh, and the mesh uses the detached bind mode of three.js with the identity bind matrix
(`FrameSkeleton` of `packages/render/src/player.ts`). Each triangle has a finish (`FINISHES` of
`models/mesh.ts`):

| Finish    | Parts                                                     | Intent                                                                |
| --------- | --------------------------------------------------------- | --------------------------------------------------------------------- |
| `matte`   | Cloth, raw wood, the stage, the sheets, and the bodies.   | No gloss. A body smooths the angles below its crease angle.    |
| `satin`   | The waxed wood of the chairs and the stools, and the painted steel of the stands. | A soft highlight on each round edge, with smooth normals. |
| `varnish` | The varnished wood of the bowed strings, the harp, the bassoon, the drums, and the xylophone. | A soft gloss.                                                         |
| `lacquer` | The black lacquer of the piano bench, the woodwinds, and the timpani frame, and the bead eyes. | A sharp gloss.                                                        |
| `metal`   | Brass, bronze, copper, chrome, nickel silver, and silver. | High metalness with low roughness and a strong environment reflection, so brass and copper show dark bodies and colored highlights. |
| `eye`     | The eyeballs of a hand rig.                               | The gloss of `lacquer`, and the only finish that the eye light reaches. |
| `polish`  | The case, the lid, the desk, the legs, and the lyre of the grand piano. | A mirror gloss with a weak face-on reflection and a stronger grazing reflection (`graze`), so the case stays black from the front and catches light at flat angles. |
| `string`  | The strings in the open piano.                            | The values of `metal`. A string thinner than a pixel fades toward the color of the plate below it (`STRING_FADE`), because thin strings make a moiré. |
| `felt`    | The felt and the yarn heads of the mallets and the beater. | No gloss, as `matte`, with smooth normals, so that a small round head does not shade as a cut stone. |
| `drumhead` | The heads of the timpani.                                 | A soft satin sheen between `matte` and `varnish`, with smooth normals. |

**Grain.** A finish gives the gloss of a part, and its material gives the pattern of its surface. A
color of `SCENE_COLORS` or `INSTRUMENT_COLORS` names its material (`GRAINS` of `models/grain.ts`),
so each part with that color gets the pattern. The builders give each corner a place in the pattern
(`grainPlaces()`), with the grain along the longest side of the part, and the mesh keeps the
places in the attribute `grain`. The shader reads them as a solid through the part
(`addSurfaceGrain()` of `packages/render/src/surface-grain.ts`), so the pattern has no seam and
needs no image. A wood shows growth rings, fibers, slow changes of the tone, and the flames of a
figured maple (`WOOD_LOOK`). A metal, a paint, a leather, a felt, a skin, and a paper show the wear
of the surface (`WEAR_LOOK`). The pattern is an exponent on the color, so a dark wood keeps its
hue. It also changes the roughness, and the coarse patterns tilt the normal. Each pattern fades out
before it is thinner than a pixel, so a far part shows no shimmer. A mesh with no attribute shows no
pattern, and the stage has a pattern of its own ("Stage style").

Each finish also has two environment reflection factors: `reflection` in the red channel of the
finish table, and `graze` in the alpha channel (`addFinishReflection()` of
`packages/render/src/geometry.ts`). `graze` boosts the reflection at flat view angles through a
Schlick fifth power. Reason: the hall is dark, so the physical reflection of a polished finish shows
almost nothing, and a full metalness looks black. With both factors, the metal, the lacquer, the
piano polish, the varnish, and the drumheads catch the warm lamps. The piano stays black from the
front. The fur stays matte with both factors at 1.

A body shows a color map of its fur in place of its face colors (`Body.texture`). The module
holds the image path and the code of the texture point of each fur corner, and the module
`<s>-uvs.ts` holds the points, which load after the first frame (7.2). A player of such a body
takes a copy of the shared material with the map (`bodyMapMaterial()` of
`packages/render/src/body-texture.ts`), and its geometry holds the points as `uv1`. The shader takes
the texel in place of the vertex color of each corner with a point, so the light, the finish table,
the fill, and the grade stay. The gloss nose, the whiskers, the bead eyes, and the instrument keep
their colors. The eyes of the mesh take the map with the finish of 4.4 ("Rules of the Tripo
bodies"). Until the image is on the GPU, the body shows its face colors. The first draw starts the
load of the image (7.2).

The map tools of `tools/rig/` make the color maps from the map of each Tripo FBX
(`tools/rig/tripo-maps.py <s>`, or a tool of the species, such as `tools/rig/polar-bear-maps.py`).
The `README.md` of each species gives its map and its reason. A palette of the faces can have its
own color map (`BodyTexture.palettes`), such as the map of the tan fox. A species shows the map of
its palette (`bodyMapOf()`), and a palette with no map shows its face colors, so the tan fox never
shows the red map. The tan map moves only the orange fur of the source (`TAN_STEP` of
`tools/rig/fox-maps.py`), because the tan fox needs the smallest change that reads as tan.

Such a body also gets the fur shading of `packages/render/src/fur.ts` (`FUR_LOOK`), only on its fur
faces: the faces with texture points and the finish `matte`. The eyeballs, the gloss nose, and the
`plain` faces keep the shared shading.

- **Sheen.** The shader turns on the sheen lobe of three.js ("Charlie", Estevez and Kulla 2017),
  as velvet has it. It is strong where the view grazes the surface and weak where the surface
  faces the view, so the outline gets a soft light and the front keeps its shading. The rim
  lights are no lights of three.js, so the shader adds their sheen on each fur pixel, and the rim
  lights give a warm light on the outline of the heads and the shoulders. A low roughness keeps
  the lobe near the outline. Below `fullLuma`, the sheen falls toward a low `floor`. Thus black fur
  keeps a faint rim at a flat view angle, and dark socks and the back of the bear stay dark.
- **Light through fur.** Near the outline, short strands scatter light from behind the animal
  toward the camera. The fur color and the sheen color tint this light.
- **Strand normals.** A normal map beside the color map (`<name>-normal.webp`) tilts the normal
  of each fur pixel. The tangent frame comes from the screen derivatives of the view position and
  of the texture points, so the skin needs no tangents. The map uses the green of OpenGL, and
  the texture points have v from the top edge, so the y factor is negative. The web copy holds
  the tilts times `NORMAL_MAP_GAIN`, because the source tilts are near the step of 8 bits. The
  shader takes z = 1, because a stored z of 0 at a clipped tilt gives NaN pixels that the bloom
  spreads into black squares. A body with no normal map file keeps the normals of its mesh. A map
  of a palette takes the normal map of the map of its body.
- **Added strands.** A source that paints its fur smooth, such as the Tripo fox and the Tripo
  rabbit, gets strands from its maps tool (`STRANDS`): seeded noise, smeared along the faint
  strokes of the source, gives a small luma step in the color map and its slope in the normal map.
  Reason: with no strands, the fur reads as smooth plastic beside the other bodies. One height
  gives both maps, so each dark groove of the color map is also a groove of the normals. Thus
  short and weak strands keep the fur from a look of carved wood or clay.
- **Fine strands.** The maps of a body are soft in a 4K close shot. So the high tier and the studio tier add a
  small tile of strands over the fur (`packages/render/src/fur-strands.ts`, `COAT_LOOK`), which keeps its
  detail at each distance. `coatTileSteps()` draws the tile from seeded locks of strands. A flow map
  beside the color map (`<name>-flow.webp`, `tools/rig/fur-flow.py`) gives the direction of the fur
  and its amount, and the bare skin of an ear or a face has none. The tile turns in fixed steps, and
  two steps mix, because a turn by the exact direction would shear the strands. The tile changes the
  tone more than the normal, so the fur stays soft. A body with thick skin (`SKIN_BODIES`) takes a
  tile of fine folds and no flow map. The strands fade out when they get smaller than a pixel.

Each venue can have its own stage (`StageStyle` of `packages/render/src/stage.ts`). A style holds
the parts of the stage mesh (`StageParts` of `models/stage.ts`) and its surface (`StageSurface`):

- **Fixed parts.** The outline with its cut corners (`stageOutline()`), the top at y = 0, the
  podium, and the conductor stand are the same in each venue, because the layout, the seats, the
  poses, and the camera depend on them.
- **Mesh parts.** `addTop()` adds the faces of the top at y = 0, and `addEdge()` adds the sides and
  the rim. The rim stays in the outline and within `EDGE_MARGIN` of it, so it touches no
  player and no prop. A venue puts each part outside the outline, such as a bank, into its own
  scene.
- **Surface.** A surface gives the finish of the material and GLSL for five places of the
  standard shader: the color, the roughness, the baked light, the values of the material, and
  the gloss. `createStageMaterial()` adds the pool of the stage lights, the rim lights, the bake
  of the props, and the shadows to each surface. One surface draws the whole stage mesh, so it
  tells its parts apart by their place, their normal, or a color of their own. The GLSL of the
  gloss runs after the stage lights and the rim lights, so it can read the share of the key light
  that reaches the point (`stageKeyShare`).
- **Use.** A venue exports its style from its module, and `StageScene.prepareSteps()` gives it to
  `createStage()`. A venue with no style has the walnut stage (`WALNUT_STAGE`): the hall. The town
  has a timber stage of warm brown boards, and the island has a deck on posts, of the wood of its
  pier (venues).

The walnut stage has a wood surface (`WALNUT_SURFACE`). A stage shader must not make a line
thinner than one pixel inside a face, because MSAA smooths only the edges of the triangles, so
such a line breaks into dashes that move with the camera. The gaps of the boards of the town and
of the island get wider and fainter with the distance (`boardLine()`). The baked light of the
skirt and the lip of the walnut stage (`SIDE_GLOW`) finds a plank by its face: a face that points
up at y = 0. A point with no texel of the bake takes the rule of an overhang (no key light, half
the sky), except on a slope of the lip, where it reads the bake a little beside it.

**Light and render**

`packages/render/src/lights.ts` holds the lights, `packages/render/src/light-pool.ts` the pool,
`models/beam.ts` and `packages/render/src/beam.ts` the light places and the beams,
`packages/render/src/beam-lamp.ts` the lamps of the beams and their batten, and
`packages/render/src/solo-light.ts` the solo light.

```text
          rim light (behind, high, no shadow)
                          │
   back   ┌───────────────v───────────────┐
          │   players: lit rims, shadows  │  shadows fall to the back right
          │     ◄ side light  side light ►│  (weak cross lights)
   front  └───────────────────────────────┘
       lamps (ceiling, front, mirror pairs): one soft beam each,
       aimed inward at mirror pools
                    ^
                    │ key light (front left, high, the only stage shadow)
                 audience and default camera
```

- **Key light** (`KEY_PLACE`). A warm `SpotLight` far in front of the stage, high and to the
  left, acts as the front light of a concert hall. The shadows fall back, beside the players in
  the default view. Each body keeps a lit side and a shade side. The intensity grows with the
  square of the distance, so each stage size gets the same light. Its color is a warm white. The
  wood of the stage and the hall gives the scene its warmth, because an amber lamp turns white fur
  peach. A light setup can put the key light at another angle ("Light setups" below).
- **Shadow fit** (`SHADOW_FIT` of `shots/shadow-fit.ts`, `fitKeyShadow()`). The texels of the
  shadow map of the whole stage are too large for the shadow of a paw or a bow. So a section shot
  fits the map to a sphere around the target of the shot, with a radius from the frame of the
  shot. The shadow camera looks at the sphere, and the light keeps its cone. The sphere comes from
  the shot plan (`CameraPose.shadowFit`), so it is constant in a shot and the shadows do not swim.
  A blend of two shots holds both spheres. The blur radius gives an edge of `CLOSE_SHADOW_WIDTH`.
  Outside the sphere, a player gets no shadow of the key light. Thus the wide shots, the side
  shots, the conductor shots, a solo, a blend of the camera mode, and Free mode keep the map of the
  stage, because their frames hold players outside such a sphere.
- **Rim lights** (`RIM_LIGHT`, `RIM_PLACE`). Warm spotlights far behind and high light the heads
  and the shoulders, so the players stand out of the dark hall. They cast no shadow, so the shadows
  keep one direction. The vertex shaders calculate them (`packages/render/src/rim-light.ts`),
  because a spotlight costs GPU time on each lit pixel (9.7). On the players, the rim light wraps a
  little past the edge of each body (`RIM_LIGHT.wrap`), because fur scatters the light under its
  tips. The stage floor takes only the part `RIM_LIGHT.floor` of a rim light (`rimFloor` of the
  venue look), because a full rim light on the floor would fill the shadows of the key light. A thin
  ear passes a part of the rim light to its side away from the lamp, with a warm tint (`EAR_GLOW`),
  as the skin of a real ear glows in a back light. The vertex shader finds the ears by the skin
  weights of the bones `ear_L` and `ear_R`.
- **Side and back-row lights** (`SIDE_LIGHT`, `BACK_ROW_LIGHT`). Weak cross lights from the
  front corners. They cast no shadow (2.6), so the key light alone casts the shadows. The
  back-row lights keep the back rows almost as bright as the front rows. These lights are a warm
  white, so white, gray, and purple fur keep their colors.
- **Fill light** (`FILL`). A `HemisphereLight` with a neutral gray sky keeps white and gray fur
  neutral. Its muted brown ground lights the undersides of the players, as the light from the lit
  walnut stage does. Each other venue sets its own sky and ground colors (`VenueLook`).
- **Pool** (`LIGHT_POOL`, `addLightPool()`). A factor in the shaders makes a pool on the
  conductor and the middle of the orchestra, because a separate light costs GPU time. A hot spot
  holds only the podium on the players, so the white fur of the front rows does not clip. On the
  players and the props, the light of a spotlight (`RE_Direct()`) runs only on a pixel that it can
  reach: inside its cone and facing it. The image stays the same, and the frame costs less.
- **Beam pools** (`LAMP_POOL`, `setLampPools()`). Each beam ends in a lit pool on the stage: the
  shader adds a part of the key light around the foot of the beam, so each pool has the shadows
  of the key light. The pool has the shape of the cone cut by the stage top, with a flat middle
  and a soft edge, and it follows the slant of the beam. A mirror pair of lamps has mirror pools.
  Only the hall has pools (`lampPool` of the venue look).
- **Eye light** (`EYE_LIGHT_LOOK`, `packages/render/src/eye-light.ts`). As the eye light of a film
  set, a lamp up and to the left of the camera gives each eyeball of the finish `eye` a crisp
  highlight. Only these pixels see it, and it follows the camera in each camera mode. Reason: the
  key light comes from the back, so the stage lamps give such an eye no clear highlight from the
  front.
  - The highlight is a GGX lobe scaled to 1 at its middle, so `strength` gives its light and
    `roughness` its size and its soft edge. It reads the normal of the true sphere of the ball,
    so it stays round on the few faces of the ball.
  - Its middle turns from the mirror direction toward the eye axis by `pull`, so that it stays in
    the open eye of an eye that faces to the side.
  - It fades from `fade[0]` to `fade[1]` off the eye axis, before the socket rim cuts it, and the
    pool scales it. The axis and the middle of each ball come from the eyeball triangles
    (`eyeBallsOf()`). The axis is their vector area, which is zero on a closed ball, so a hand rig
    deletes the back faces of a closed ball.
  - It adds only a highlight. Each other body keeps its material (`eyeLightMaterial()` of
    `packages/render/src/player.ts`).
- **Beams** (`LAMP_RIG`, `BEAM_LOOK`). Each lamp gives one beam: a cone from its lens to its foot
  on the stage top. In each venue, the lamps hang on a batten over the back of the stage, and each
  lamp is a visible fixture (`stageLampRig()` of `packages/render/src/beam-lamp.ts`, "Beam lamp"
  below). The beams, their pools, and the fixtures read this one place. The slots of the hall
  ceiling (`HALL_SLOTS`) stay a part of the ceiling and light no beam. Reason: a view of the camera
  director (5.6) can look anywhere, so a beam must never show with no source.
  - The lamps stand in mirror pairs about the middle line of the stage, with one lamp on the line,
    and each pair aims inward at mirror feet (`LAMP_RIG.focus`). Each lamp has the same strength.
    Thus the beams, their cones, and their pools are mirror images. The key light keeps its place
    at the front left, so the shadows and the lit sides of the bodies follow the key light. A real
    hall lights the stage from both sides of the front, and a beam that followed the key light
    would make the row of lamps lopsided.
  - The shader adds the haze that each view ray meets inside the cone. The density is highest on
    the axis and falls to zero at the edge of the cone, so a beam has soft edges.
  - In each venue, the density is brightest at the lens and falls along the beam
    (`BEAM_LOOK.source`), because the lamps are near the stage (`BeamPalette.growth` is `null`).
    The values of `BEAM_LOOK.ceiling` stay for a venue whose beams grow from a far lamp. In the
    hall, the haze fades in with the height over the stage (`BEAM_LOOK.floorFade`,
    `BeamPalette.floorFade`), so the low part of the cones over the players adds no milky veil.
    Each venue scales the beam light (`beamScale` of its look). The island in daylight has
    `beamScale` 0, so its cones do not draw.
  - A slow noise and dust motes move in each beam. A camera inside a cone sees its back faces. The
    camera dims the beams in a close shot, because a near camera sees the additive haze as a veil
    (5.6). The cone of the shot planner (`insideBeam()` of `models/beam.ts`) is another cone, which
    keeps the plans of the shots.
- **Beam lamp** (`BEAM_LAMP`, `createLamp()`, `createLampBatten()`). The rim light stands above the
  hall walls and out of each frame. Thus a spotlight on a yoke below a batten over the back of the
  stage gives each beam a visible source. The batten stands at the height
  `BEAM_SOURCE_HEIGHT_IN_SIDES` on the line from the stage top under the rim light up to the rim
  light (`beamSourcePlace()` of `models/beam.ts`). In the halls, two cables go up from the batten
  into the dark. In the town and on the island, no ceiling holds a cable, so the batten runs
  past the sides of the stage to two truss towers on the ground (`LampBatten.towers`,
  `BEAM_LAMP.towers`, `towerLamps()` of `beam-lamp.ts`). The haze cone starts at the lens, a little smaller than the lens (`BEAM_LAMP.hazeLens`), so the
  bezel hides its edge. The lens glows as a disc that faces the camera, and a camera behind the
  lamp sees no glow. The lamp has a narrower cone than a lamp of `LAMP_RIG` (`BEAM_LAMP.halfAngle`),
  because it hangs farther from the feet, so its pool keeps about the same size. A tall frame shows
  the lamps, and the default view of a wide window does not. A solo moves the foot of a beam, and
  `aimLamp()` turns the lamp to the new foot in each frame.
- **Beams in Free mode** (`freeBeamOpacity()`). The beams dim with the distance from the camera to
  the stage center over the range `FREE_BEAM_FADE`, down to `CLOSE_BEAM_OPACITY`. The fade is a
  smoothstep on the logarithm of the distance, because a wheel step multiplies the distance by a
  constant factor. Thus each step dims the beams by an almost equal amount, and the first steps
  from the default view keep the full beams.
- **Contact occlusion** (`STAGE_BAKE.keyContact`, `bodyProxyMesh()`). Each layout bakes the soft
  occlusion of the sky near each prop on the stage (G of the bake). In the hall, the sky passes of
  the bake also see a box for each body part of the players and of the conductor, and the key
  light takes a part of the occlusion. Thus the lit floor has a soft dark contact shadow under and
  around each chair, stand, player, the podium, and the piano. The key passes have no box of a
  body, because a coarse box gives a hard, boxy shadow, and the shadow map holds the shadows of
  the players. The other venues keep a value of 0.
- **Other terms.** Each layout bakes the soft key shadow on the stage one time
  (`packages/render/src/stage-bake.ts`), because the props and the stage do not move. A close shot
  adds a soft key and a kicker on the shade side of the subject
  (`packages/render/src/shot-light.ts`, 5.6). Room haze gives the back rows of the other venues an
  aerial depth (`TOWN_LOOK` and
  `ISLAND_LOOK`). A solo turns the key light, the pool, and the beams to the soloed
  players (`soloAim()`, 2.4).
- **Hall air** (`HALL_AIR`). The hall has a thin haze of its own, as the fine dust in the air of a
  real hall. It gives the upper wall, the organ, the far boxes, and the back of the room a faint
  aerial depth: their darks lift a little, and they stay crisp. It starts behind the subject and
  fades in above the heads of the players, so no veil lies over the stage, the players, or the
  stalls. Its light is a warm brown with the hue of the wood. It scatters only a little forward,
  because the lamps light the air from all sides, so a reverse shot toward the house also sees it.
  The haze is thin, so that the hall stays crisp, and a denser haze puts a veil over the organ and
  the boxes. The bloom of the hall keeps a small diffusion.
- **Environment.** A captured cube of the lit hall gives the reflections
  (`captureEnvironmentSteps()`). Its diffuse light also lights each fold of a body that no lamp
  reaches, such as the neck below the head and the arm roots, which would be black bands with no
  environment light. Thus the gallery captures its lit floor too (7.1).
- **Tone.** AgX tone mapping, because ACES moved the dark wood to red. Its exposure (`STAGE_TONE`)
  keeps the lit floor and the white fur below the shoulder of the curve, so the stage does not
  look over-exposed. With reduced motion, the noise, the motes, and the grain stand still (2.5).

**Hall and venues**

The concert hall (`HALL` of `packages/render/src/hall/hall.ts`) is the default venue (`DEFAULT_SCENE` of
`packages/render/src/venue.ts`) and scales with the stage side (`hallUnit()`). It is a shoebox hall,
as the Golden Hall of Vienna or Boston Symphony Hall: a tall rectangular room with straight walls.
This form of a real hall wins over the round hall that `scene.png` shows (design 1). The section
"Use in the app" of `docs/reference/hall-reference.md` gives the forms of each part, with their
sources. This section gives the rules and the code of each part.

- **Motifs.** The organ has no crest, and no emblem stands over it. As ornament, the hall uses
  only secular motifs of music and of classical architecture: lyres, laurel, urns, masks,
  rosettes of round petals, and the names of composers. It uses no church motif: no glory or
  sunburst, no cross, no halo or star in a ring, no saint or angel, no rose window, and no Gothic
  tracery. A concert hall is a secular room, and one church motif is enough to make the stage end
  with the organ and the choir read as the front of a church. No emblem stands inside a wreath, a
  ring, or a shield, because a sign there reads as the emblem of a party or of a state. A rosette
  is a flower of six round petals around a boss (`rosette()`), so that it never reads as a star in
  a halo. A window has a grid of small panes and no radial bars, so that it never reads as church
  glass.
- **Room.** `hallRoom()` gives the plan in meters from the hall unit. The room is `HALL.length`
  long, `2 * HALL.halfWidth` wide, and `HALL.wallHeight` high. The stage stands at the wall at -z,
  and the audience side is at +z, toward the default camera. The wall behind the stage is a little
  behind the back edge of the stage outline, so that the stage is as deep as the orchestra and the
  choir need (`HALL.length`, `HALL.centerZ`). The wall at the audience end is behind the default
  camera of a wide window. The default view of a tall window comes into the room (camera).
- **Walls.** Each wall is one quad that turns into the room. The shader
  (`packages/render/src/hall/hall-shader.ts`) draws the wainscot, the pilasters, the fields of wood, the
  curtains, and the tall windows from the world position, and the attic over the order
  (`atticPanel()`). Wood is the largest part of the room, ivory the second, and gold and red velvet
  the accents. Under the lowest balcony, real pilasters stand at the edges of the bays
  (`addWallPilasters()` of `packages/render/src/hall/hall-pilaster.ts`, `PILASTER`). The wall at the
  audience end has a door of two leaves (`stageDoorBay()`, `doorLeaves()`). A wall holds an odd
  number of bays (`HALL.bay`), so that its middle bay stands at its middle. A window stands in every
  second bay, except the bays of the slat walls and of the boxes (`uPlain`). Where a pane or a slat
  is smaller than a few pixels, its lines fade to their mean, so that the grid makes no moiré.
- **Light of the room.** The hall is at night, so the windows give no light (`HALL_LIGHT.moon`
  gives only a faint reflection). No light in the hall is cool or blue, because a cool light made
  the room look cold and empty. The light of the room is amber (`HALL_LIGHT`), and the room above
  the stage is darker than the stage. The light has a rank: the players are the brightest, then
  the stage floor, then the organ and the stage end wall, then the walls near the stage, then the
  upper level and the ceiling, then the house. In the default Free view, the ratios to the players
  are about 0.8 for the stage floor, 0.5 for the organ, the stage end, and the walls near the
  stage, 0.3 for the back walls and the ceiling, and 0.15 for the house. The walls near the stage
  glow with a warm light that falls with the distance from the stage (`HALL_LIGHT.glowReach`,
  `HALL_LIGHT.fall`), the room has a small warm ambient light (`HALL_LIGHT.ambient`), and the upper
  walls and the ceiling keep a part of the light of the lower walls (`HALL_LIGHT.top`,
  `HALL_LIGHT.ceiling`). The rows of lamps wash the wall around them (`HALL_LIGHT.lampWash`). Thus
  the room is never an empty black box, and no surface is gray. The stage keeps the amber of its
  wood, so the stage and the players stay the warmest part of each frame.
- **Order.** One Corinthian order of pilasters runs around the room on the upper level (`ORDER`,
  `addOrder()` of `packages/render/src/hall/hall-order.ts`), as a superposed order puts the lightest
  order on the top story. The full entablature runs over the pilasters at one height (`ORDER.top`),
  around the room and over the organ. In the middle of each bay, the frieze holds the name of a
  composer in gilded capitals (`COMPOSERS` and `nameUniforms()` of
  `packages/render/src/hall/hall-names.ts`). The app draws the names into a canvas at run time
  (`NAME_ATLAS`), with classical serif fonts and the common serif fonts of each platform, so the
  download does not grow. The bays count from the stage, so Beethoven stands nearest to the stage.
  The frieze over the organ has no name, so that the wall over the organ stays calm. Without a
  canvas, each bay keeps a wreath. A quad gives the place across its face to the shader (`vAcross`),
  so the flutes and the leaves fit each face.
- **Corner shade** (`HALL_AO`). The shell shader darkens the corners softly, as the ambient
  occlusion of a film render: where a wall meets the floor or the stage, under a slab and the
  ceiling, in a box, and at the foot of a seat back. It finds the shade from the height above the
  floor and from the distance to the slab above, so it costs no sample of the depth.
- **Metal and cloth** (`HALL_MATERIAL`). The shell shader marks each gilded point (`gild()`, and
  the faces with the vertex color of the gold). A gilded point has a darker base, a rim of light at
  a flat angle, and a highlight of the lit stage that moves with the camera, as the highlight on
  real gilding does. A tight lobe toward each chandelier adds a glint
  (`HALL_MATERIAL.metalGlint`), so the gilding sparkles as the camera moves. A glint is small and
  never a wet or a plastic sheen. Gilded panel frames tilt their shine normal from the exact box
  gradient (`HALL_MATERIAL.frameRelief`), and fluted columns tilt their light normal. Both tilts
  fade out where a moulding or a flute is narrower than a few screen pixels. The seats add a soft
  light at a flat angle, as velvet does.
- **Stage wall.** The wall behind the stage has a panelled part under the organ (`STAGE_WALL`,
  `addStageWall()` of `packages/render/src/hall/hall-stage-wall.ts`), the backdrop of nearly each shot.
  Its parts have a fixed kind (`FIXED_KIND`), so that they never fade. A warm wash
  (`HALL_LIGHT.endWash`) lights this wall, the case of the organ, and its ledge, so that the stage
  end ranks above the side walls and below the players.
- **Stage.** The stage fills the room from the left wall to the right wall and from the wall
  behind it to a curved front edge (`hallStage()` of `packages/render/src/hall/hall-stage.ts`), an arc
  that bulges toward the audience (`StageFront` of `packages/render/src/hall/hall-front.ts`,
  `HALL.front`). The arc keeps each footprint of the layout on the stage. The top has boards across
  the full width with the tones of the walnut stage (`HALL_WOOD.stageTint`) and no raised lip, cut
  at the arc and at the slat walls. The cut at the slat walls leaves no floor behind them, because
  the floor gloss (`FLOOR_GLOSS`) reads the depth of the stage mesh and showed a veil on the slat
  walls. The top is at y = 0, so the podium stands on it with no seam. The layout of the players
  does not change.
- **Stalls.** The floor in front of the stage holds flat rows of red seats that face the stage
  (`addStalls()` of `packages/render/src/hall/hall-seats.ts`, `SEATS`, `seatBlocks()`). The first row
  stands `SEATS.stalls.frontGap` in front of the curved edge, and the front of the stalls follows
  the curve in steps. A seat has the size of a person in meters, for each size of the stage. A red
  carpet lies in front of the stage and in each aisle (`addCarpets()`). The seats stay empty, and
  the house is the lowest rank of the light. A soft base glow (`HALL_LIGHT.seatGlow`), a top rim
  (`HALL_LIGHT.seatEdge`), and a broad upper velvet sheen (`HALL_LIGHT.seatSheen`) keep the rows
  from black slabs. The rows nearest to the camera fall into a deep warm shade.
- **Apron.** The front of the stage runs along its curved front edge (`addApron()` of
  `packages/render/src/hall/hall-apron.ts`, `frontCorners()`): a dark plinth, a panelled skirt of warm
  wood, a gilded bead (`SKIRT`), and a round lip of polished wood (`NOSING`, kind `lip`) that covers
  the ends of the boards. The lit stage spills a warm light on the skirt (`HALL_LIGHT.apronSpill`),
  so the skirt is never a black band.
- **Balconies.** Two tiers of balcony (`HALL.tiers`) run along the two long walls and the wall at
  the audience end, as a U (`addBalconies()` of `packages/render/src/hall/hall-balcony.ts`, `BALCONY`,
  `addPillar()`). The mouldings and the pillars are boxes (`addBox()`), so that they have depth.
- **Boxes.** On each side wall, the first bays after the slat walls (`BALCONY.boxBays`) hold
  separate boxes on three levels (`addBoxesSteps()` of `packages/render/src/hall/hall-boxes.ts`,
  `BOXES`). A box has a front that curves toward the hall and swells as a bowl (`BOXES.profile`),
  with a carved band (`boxCarving()`, `boxUniforms()`). The gold stays in thin beads, in edges, and
  in carving, and never makes a broad flat band. A warm wash lights the fronts of the boxes and of
  the balconies (`HALL_LIGHT.boxWash`). The drapes stay narrow at the lintel, so that the opening
  reads as a frame. A box takes the place of the open front, the pillars, and the seats of the
  balcony in its bays.
- **Statues.** A niche stands above the upper balcony, in the middle of each bay that has no
  window and no box (`STATUES`, `addStatues()` of `packages/render/src/hall/hall-statues.ts`). Each niche
  holds a classical urn on a pedestal (`addUrn()`), because a figure of a few boxes looks crude at
  the distances of the app.
- **Organ.** The organ stands on the wall behind the stage, high above the stage, as the crown of
  the room (`ORGAN`, `addOrgan()` of `packages/render/src/hall/hall-organ.ts`), symmetric about the stage
  axis. The case has towers and flats (`ORGAN.sections`). A pipe shade of gilded carving fills the
  space over the pipes (kind `tracery`). The carving is a trellis of diagonal bars, because a
  lattice of quatrefoils reads as the tracery of a church. The shader draws the mouth of each pipe
  (`uPipe` of `organUniforms()`) and the bands of polished tin (`ORGAN.pipe.tin`). The tin takes a
  warm champagne tone, because polished metal mirrors the amber hall. A warm wash from above
  (`HALL_LIGHT.organWash`) tints the upper part of the pipes a soft gold. Each other face of the
  case has the kind offset `ORGAN_KIND`, so that the wash of the stage end lights it. No window
  stands in the part of the wall behind the organ.
- **Slat walls.** On each side of the organ, a tall wall of vertical slats of warm wood angles
  toward the audience like a shell around the stage (`SPLAY`, `addSplay()`, `splayWalls()` of
  `packages/render/src/hall/hall-splay.ts`, kind `slat`). The slats are lighter than the case
  (`HALL_COLORS.slat`), and each slat has a small change of tone and of hue toward red
  (`HALL_WOOD.slatTone`, `HALL_WOOD.slatHue`), so that no slat turns olive or gray in the dark. A
  hidden lamp at the foot (`HALL_WOOD.slatGlow`, `HALL_WOOD.slatReach`) and a soft band on each
  slat (`HALL_WOOD.slatBand`) light the base. The wall wash (`HALL_WOOD.slatWash`,
  `HALL_WOOD.slatWashReach`) falls toward a dark top. Thus the slats stay amber and stay below the
  stage floor and the players in the rank of the light. The wall reaches `SPLAY.bays` bays of the
  side wall.
- **Ceiling.** The ceiling is one quad that turns down (`addCeiling()` of
  `packages/render/src/hall/hall-ceiling.ts`), with coffers (`ceilingPlan()`, `CEILING.coffer`), beams
  (`CEILING.beam`, `addBeams()`, `ceilingUniforms()`), a cove (`COVE`, `addCove()` of
  `packages/render/src/hall/hall-cove.ts`), and a cornice (`CEILING.cornice`). A chandelier hangs in
  every second coffer of the middle column (`CEILING.chandelier`, `addRing()`, `addBeads()`), close
  under the ceiling, so that it does not hide the top of the organ. The crystal is a warm champagne
  white (`lampMaterial()` of `packages/render/src/hall/hall-lamps.ts`), and a hash turns each facet a
  little, so the glints sparkle as the camera moves. A faint warm base light (`HALL_LIGHT.ceiling`)
  keeps the coffers readable in a deep shade. A chandelier never fades, because it hangs high.
- **Beam slots.** Each lamp of the beams stands in a dark slot in the middle of a coffer of one
  row, in mirror pairs (`HALL_SLOTS`, `slotLamps()` of `packages/render/src/hall/hall-slots.ts`,
  `uSlots`). Its lens shows as a small, dim, warm point (`HALL_SLOTS.lensLight`) only to a camera in
  front of the lamp, so a camera behind the lamp sees no glare spot.
- **Lamps.** Each lamp of the walls, of the rails, and of the boxes is a brass sconce with a glass
  shade (`addSconce()` and `SCONCE` of `packages/render/src/hall/hall-lamps.ts`), with a soft glow disc
  (`HALL.glow`). The wall behind the stage has no lamp in the middle (`HALL.wallLamps.backGap`),
  because a lamp there floats above the orchestra and near the title of the first screen (2.8). The
  shell shader gives each sconce of the wall a scallop of warm light (`lampPools()`), and this light
  does not touch the stage.
- **Floor.** The floor is a plane of the size of the room (`createFloor()` of
  `packages/render/src/hall/hall-floor.ts`). It holds a baked light that fades with the distance in front
  of the stage, because lights cost GPU time on large surfaces. Its shader finds the point of the
  wall that the reflected view ray hits, with no extra pass. The floor near a wall takes the warm
  house light of the sconces (`HALL_FLOOR.house`).
- **Near faces.** All faces point into the room, so the near wall is culled for a camera outside
  the room. A part inside the band along a wall (`WALL_BAND`), such as a lamp, fades out when the
  camera is beyond that wall (`OUTSIDE_FADE`).
- **Room haze.** The depth pass has no hall, so the hall passes the box of its room (`hallShell()`,
  `HazeFrame.shell`), and the final pass uses the distance to the wall of the box. A venue can fade
  the haze in with the height (`HazeFrame.height`), and the final pass takes the mean density of
  the fade along the path of each pixel in a closed form (`meanFade()`). A venue can also limit the
  path of the haze (`HazeFrame.reach`), so a long view down the room gets no thicker veil. The hall
  sets both (`HALL_AIR.hazeHeight`, `HALL_AIR.hazeReach`).

**See-through objects.** An object of a venue stays solid until it hides a player from the camera
(`SeeThrough` of `packages/render/src/see-through.ts`). The objects are the bays of the hall (the
cells of a grid over its floor plan, `hallBay()`), and each palm, plant, hut, surfboard, parasol,
and lighthouse of the island, and each building, lamp post, and pine of the town. The walls and the
ceiling of the hall take no part, because a camera outside never sees their inner faces. Each frame,
the CPU tests a few segments from the camera to each player (the feet, the body, the head, and the
two sides of the body) against the solid parts of each object: boxes of `HALL.seeCell`,
`ISLAND.seeCell`, or `TOWN.seeCell`, from the triangles of the object. Two box tests reject most
objects before the slab test, and the test makes no allocation. An object that hides a player
fades to the opacity `SEE.opacity`, which is lower for an object near the camera, because a near
object fills more of the image. It fades back in when it hides no player. A cut of the camera, a
long pause, or the first frame snaps the fade. A camera in or near an object also makes it
see-through, because the segments start inside it. The vertex shader reads the opacity of the
object from a one-row texture, and the materials use alpha to coverage, so the fade needs no sort
and no discard, and the depth stays right. The shadows of the venue do not change.

`SCENE_IDS` of `packages/render/src/venue.ts` names the four venues: `hall`, `wood-hall`,
`christmas-town`, and `sunny-island`. `venueLookOf()` gives each venue its lights, beam scale,
atmospheric haze, clear color, and fallback environment (`WOOD_HALL_LOOK`, `TOWN_LOOK`,
`ISLAND_LOOK`). It also gives the values that
daylight changes: the threshold of the bloom, the smallest far plane of the camera, the factor of
the vignette, and the factor of the floor gloss (`ISLAND_DAYLIGHT`). The night venues keep the
values of the hall (`nightValues()`). A venue with a beam scale of 0 draws no beam. `StageScene`
rebuilds only the venue scene on a venue switch, so playback and seat state stay intact.

- **Wood hall** (`WOOD_HALL` and `WOOD_HALL_COLORS` of `packages/render/src/wood-hall/wood-hall.ts`,
  and the modules `wood-hall-*.ts`). A modern concert hall of curved shells of light maple, which
  wrap the room in layers. Light warm off-white plaster shows in the gaps between the shells. The
  back of each shell and the tiers are a mid tan wood, a little darker than the face of the shell,
  so no plane is pale. The stage is flat, and the orchestra stands on one floor. The mood is calm,
  light, and clean. The module loads when a layout first needs it. `wood-hall-app-target.webp` is
  the target of the forms, the colors, and the light that the default view shows.
  `wood-hall-target.webp` adds the detail of the shells, the cove light, and the canopies. The app
  image wins where they differ (design 1). The color is the exception: the wood is a light, natural
  maple under a near-white light, and not the strong orange of the two images.
  - **Plan** (`WOOD_ROOM`, `planPoint()` of `wood-hall-room.ts`). The plan is an egg of two half
    ellipses. The stage stands in the short half, and the audience sits in the long half. A place
    in the room is an angle around the middle of the plan and a plan scale. The scale 1 is the wall
    of the camera room, and each part of the hall stands at a larger scale. The hall unit is the
    stage side, with a least value for a small stage (`woodHallUnit()`).
  - **Height rule.** No camera of the app looks up. In the app view and in the default view, the
    top of the frame is 0.5 hall units above the stage top at the back of the stage, and a form
    beside the stage center (more than 55 degrees from the stage end) is outside the frame. The
    room of the target thus stands in a band behind the stage: the tiers, the organ, and the
    ribbons stay below 0.7 hall units, so each frame shows them. The canopy is a ceiling above
    that band (`CANOPY_LIFT`), so no frame of those views shows it. Each form below
    `WOOD_ROOM.top` stands at a plan scale of 1.03 or more, so it cannot touch a camera.
  - **Shells** (`ShellSpec`, `WOOD_SHELLS`, `shellSurface()` of `wood-hall-shells.ts`). A shell is
    a thin smooth surface from plain values: its span, its foot, its top edge, and its lean, bow,
    arch, rake, curl, tip, and anchor. The bow curves a shell across its height, and the curl
    curves it along its length, so its light is a gradient. Two different lean values twist it.
    The tip is the part of its height that a shell keeps at each end. A tip below 1 gives the
    outline of a leaf, and the tip power (`ShellSpec.tipPower`) sets the ends: 1 gives a point
    and a value below 1 gives a round end. The skew (`ShellSpec.skew`) moves the widest part
    toward one end, so a shell has a broad end and a tapered end, as a blade has. Four layers stand
    from the stage up: the fronts of the terraces, the back wall, the wings, and the leaves of the
    canopy.
    - A terrace front is a low hull that floats above the floor. Its rim rises a little from a
      low end to a high end, and the high end leads its foot, so it is a point. Each second front
      stands behind its neighbors.
    - The back wall (`VALLEY` and `SIDE_WALL` of `wood-hall-shells.ts`, and their mirror images) is
      one solid wall right behind the top tier. Its foot is on the floor, so no dark space shows
      under its edge. Its top edge is a wave: low at the foot of the organ, and rising to both
      sides. The back wall runs on into the side wall: the first wall at each side starts at the
      outer end of the back wall, at the same plan scale and the same height, so the two walls make
      one surface. The top edge of the wave thus becomes the top edge of the side wall and leaves
      the frame at the top corner, and no free tip shows. The plan of the wall sweeps back as it
      rises, so the wall passes behind the organ and clears the seats of the terraces. The organ
      stands in front of the wall at the outer end of the wave and behind it at the foot, and its
      pipes show above the wave.
    - The wings (`WINGS` of `wood-hall-shells.ts` and their mirror images) are two solid walls at
      each side of the stage, one over the other, behind the side wall. Each wall rises outward
      toward the side wall of the room. The foot of a wall is at the top edge of the wall below it,
      and a wall stands a little behind the wall below, so only a narrow step shows between two
      walls. The edges of the walls stand at heights in the band that the views show, so each view
      shows the side wall and the two wings as separate layers. No wall is in the camera room,
      because each stands at a plan scale of 1.2 or more.
    - The canopy (`LEAVES` of `wood-hall-shells.ts`) is five broad leaves, each with a rounded
      broad end and a tapered end like a blade, that hang over the stage at different heights and
      overlap. The two small leaves stand beside the organ, so the arch of the organ stays clear.
      A leaf leans over the tiers: its foot is the low back edge, and its top edge is high and
      near the stage. The leaves stand high in the room (`CANOPY_LIFT`), as the ceiling of the
      target. The app view and the default view look at the band below them, so the leaves show
      only in a low Cinematic shot that looks up. The leaves stand outside the camera room.
    - `loftSurface()` of `wood-hall-loft.ts` samples a surface into a grid with smooth normals.
      Each shell has a back and a thin rim (`WoodHallFaces.addShell()`, `WOOD_HALL.thickness`). The
      thin rim of each shell is wood. The lit edge of the back wall is a line on its face (see
      the wall light). A front is a thick parapet (`WOOD_HALL.parapet`), so its top shows as
      a band of wood.
  - **Terraces and stalls** (`WOOD_SEATS`, `terraceRows()`, `stallSeats()` of
    `wood-hall-terraces.ts`). Four to six rows of seats rise behind each terrace front, which is the
    parapet of a balcony. The first pair of balconies wraps the back corners of the stage, so the
    default view and the app view show a block of seats at each side. The hull of a balcony floats
    above the floor, and its foot holds a cove lamp. A wall of vertical slats stands under the foot
    (`WOOD_PLINTH`), so the foot shows a lit lower edge and a lit slat wall below it, and no dark
    space. The top edge of a parapet is nearly level, and each row stands higher than the row in
    front (`WOOD_SEATS.rise`), so the rows show above the parapet as a clear rake. The balconies
    stand at different heights around the stage. The terraces behind the stage hold no player. The
    stalls stand on the light wood floor of the audience (`WOOD_HALL_COLORS.floor`), in arcs around
    the front of the stage, with a center aisle. The floor is made of narrow boards that run toward
    the stage (`FLOOR_BOARDS` of `wood-hall-shader.ts`): 12 cm wide and 2.2 m long, with the end
    joints at a different place in each row, a thin seam that is a little darker than the boards,
    and a small tone and a fine grain for each board. A seam is never thinner than a pixel, and the
    fine grain fades out with the pixel footprint, so the far floor shows no shimmer. A seat is an
    upholstered block with a back that has a round top (`WOOD_HALL.seat`). Its colors are a muted
    terracotta (`WOOD_HALL_COLORS.seat`, `WOOD_HALL_COLORS.cushion`), so the seats stay clear of the
    light wood and do not glow orange. The seats of the terraces have a muted warm brown
    (`WOOD_HALL_COLORS.balconySeat`, `WOOD_HALL_COLORS.balconyCushion`) with lit tops, as in the app
    image. The top of a seat back is lit and the gap between two rows stays dark, so the stalls read
    as rows and not as one dark mass.
  - **Walls** (`WOOD_ROOM.slatShare` of `wood-hall-room.ts`). The wall behind the stage is smooth,
    mid-tone wood (`WOOD_HALL_COLORS.wall`) around the stage end, so the walls stand out against it.
    The rest of the wall is plaster. Vertical slats of different width, with a dark gap between
    them, show only behind the organ (`WOOD_ORGAN_CASE`), as a lit backdrop. The lamps at the foot
    of the organ wall light the slats from below.
  - **Tiers** (`WOOD_TIERS`, `addTiers()` of `wood-hall-tiers.ts`). Three low curved steps rise in
    arcs from the back edge of the stage top (`WOOD_STAGE.back`). The rise of a step is in hall
    units, so the tiers, the organ, and the shells keep their fit for each stage size. Each step
    ends a little before the one below it, and the end of each step is a flight of five low steps
    (`WOOD_TIERS.flight`) down to the stage top, with dark risers. The flights stand outside the
    seats of the players. A soft glow runs along the edge of each tread and falls down the riser
    (`WOOD_TIERS.glow`), so a tread shows no hard stripe. A flat gallery floor goes from the last
    step to the wall (`galleryHeight()`). The top of each step and the gallery floor are made of
    narrow boards that run along the arc (`WOOD_KIND.tread`, `boardsFactor()` of the shader), with
    the same boards as the audience floor: staggered end joints, a thin seam, and a tone and a fine
    grain for each board. No terrace front stands behind the stage.
  - **Organ** (`WOOD_ORGAN`, `ORGAN_GROUPS`, `organPipes()` of `wood-hall-organ.ts`). A wide fan of
    tin pipes stands on the gallery floor behind the stage. A middle fan of many thin pipes stands
    between two flanks of thick pipes. The fan is the tallest part, with an arched top, and the
    flanks are lower, so the top line steps down to each side. The length of the pipes of each group
    follows a cosine arch from its middle to its edges (`OrganGroup`), so each top line is a smooth
    arch with no point. The dark wall behind the pipes follows the pipes of the groups only, so no
    dark panel shows between the groups. Each length is in hall units, so the organ keeps its size
    against the room, and the tallest pipe stays below the height rule. The metal is polished
    bronze: a dark body that is darkest at the two edges of a pipe, a narrow highlight line of
    near-white gold along one side, and a weaker second highlight on the other side
    (`WOOD_HALL_LIGHT.gold`, `pipe`). The mouth at the foot of each pipe is lit. Each pipe differs a
    little. The flanks are a deeper bronze than the fan, so the middle of the fan is the brightest
    part. The saturation lift of the final pass keeps the gold from going pale. One dark brown wall
    (`WOOD_HALL_COLORS.gap`) stands right behind the pipes (`WOOD_ORGAN_BACK`) and ends a little
    above the longest pipe at each angle (`margin`), so a dark gap shows between the pipes and no
    stepped panel shows. A tall wall of vertical slats stands behind that wall (`WOOD_ORGAN_CASE`).
    It shows above the dark wall, so the slats rise above the pipes and around the organ, up to the
    ceiling, and it is wider than the organ, so it shows beside the ends of the back wall. A warm
    glow comes from below (`SLAT_LIGHT` of the shader) and falls off with the height. The slats stay
    darker than the pipes, so the pipes stand out in front of them. A wall of slats stands at the
    base of the pipes, and a wave makes its top edge (`WOOD_ORGAN_BASE`). The back wall stands in
    front of the base. Its low ends meet on the middle line, so it hides the base and the foot of
    the pipes, and the pipes show above it.
  - **Stage** (`WOOD_STAGE`, `woodHallStage()` of `wood-hall-stage.ts`). The stage top ends in a
    half circle at the audience side. The half circle has a flat front face of vertical slats
    (`WOOD_STAGE.slat`), and steps go down to the floor along the straight sides. The boards are
    narrow and long, as on a real concert stage (`WOOD_STAGE.boards`): 11.5 cm wide and 1.5 to 2.5 m
    long, with the end joints at a different place in each row and a thin seam of 6 mm that is a
    little darker than the boards. Each board has its own small change of tone (`tone`) and its own
    offset of the grain. The fine grain (`boardGrain()`, `WOOD_STAGE_FINISH.grain`) is a set of long
    lines along the board and a soft figure, with a low contrast. Each octave of it fades to its
    mean when its cells are smaller than a few pixels, so a far floor shows a calm tone with no
    shimmer, and a near floor shows the grain. The finish is a satin lacquer (`WOOD_STAGE_FINISH`):
    a base roughness of 0.45 with a broad clear layer, a small change of the gloss from board to
    board, and a soft sheen of the lit walls (`sheen`) that grows at a low view angle, as a Fresnel
    term does. A low shot thus shows a soft glow on the far floor, and the floor is not a mirror.
    The boards have a maple tint (`WOOD_HALL_LOOK.stageTint`), and a part of the board color goes to
    gray on the top boards (`WOOD_STAGE_FILL.pale`), so the lit floor is a pale natural maple and
    not an orange. A soft warm glow falls down the front face from under the lip of the half circle
    (`WOOD_STAGE_LIP`, `addStageLip()`): a few bands that get dimmer toward the bottom, so no sharp
    line shows. The tone of a slat stays away from the exact skirt color (`WOOD_STAGE.skirtGap`),
    because the stage shader reads that color as a lighter step face. The half circle leaves the
    square that the bake of the props covers, and the cut corners of that square hold no bake. So
    the stage surface of the wood hall reads the bake at the nearest texel inside the square
    (`WOOD_STAGE.bakeInset`), and no dark panel shows in the front face. A pale warm fill
    (`WOOD_STAGE_FILL`) grows on the boards toward the edge of the half circle, so the outer boards
    stay light maple to the edge and the seams between them stay soft, as in the app image. Part of
    the fill follows the tone of each board (`WOOD_STAGE_FILL.keep`), so the boards keep their
    grain. The fill is an added light, so it does not follow the shadows. No riser stands under a
    row of the orchestra.
  - **Light** (`WOOD_HALL_LIGHT`, `WOOD_HALL_FRAGMENT` of `wood-hall-shader.ts`). The venue is one
    mesh with one draw call, and it takes no scene light. The shader gives each face the warm glow
    of the lit stage, which falls with the distance, and a light from below near the floor. The glow
    and the wash of the foot (`WOOD_HALL_LIGHT.glow`, `wash`) are a warm white of about 5000 K, so
    the wood gives its own color and the shade stays a mid brown. A hidden lamp washes the foot of
    each tall shell. Hidden lamps also light the plaster, most at the floor
    (`WOOD_HALL_LIGHT.plaster`), so it reads as warm plaster with the soft shade of the shells on
    it. The light keeps a clear contrast between the lit and the dark parts of the room wood. The
    glow of the stage falls fast with the distance (`WOOD_HALL_LIGHT.reach`), and the room gives
    back little light (`WOOD_HALL_LIGHT.sky`, `ambient`), so the far wood stays a mid tan in its
    dark parts, and the stage boards are the brightest part of the frame
    (`WOOD_HALL_LOOK.stageTint`). The slats of the organ wall take the light of the lamps at the
    gallery floor, so they are bright at the foot and still lit high up (`SLAT_LIGHT` of the
    shader), and no dark upper part shows. A lamp (`WOOD_HALL_LIGHT.lamp`) shows its own color. The
    color is above 1, so the bloom gives the lamp a glow.
  - **Cove lamps** (`COVE_SIDES`, `coveDistances()` of `wood-hall-shells.ts`). One edge of each
    shell holds a thin lit strip (`WOOD_HALL_LIGHT.coveWidth`): the top of the back wall and of the
    side wall, and the foot of a front, of a wing, and of a canopy leaf. The strip of a leaf is a
    soft glow, wider and weaker than a cove strip (`WOOD_HALL_LIGHT.leafRim`), so a canopy shows no
    line. The strip of a wall and of a wing is a pale cream line (see the wall light). The wood next
    to the strip takes a warm light that falls off with the distance along the surface
    (`WOOD_HALL_LIGHT.cove`, `coveReach`), so each shell shows a bright lit edge and a dark far
    side. A seat takes a fill light that the room gives back (`WOOD_HALL_LIGHT.fill`), so its back
    is not black.
  - **Ribbon light** (`WOOD_HALL_LIGHT.ribbon`, the attribute `across` of `wood-hall-mesh.ts`).
    Each terrace front, wall, wing, and canopy leaf has a light structure across its width, from the
    lit edge to the far edge. A front is thus dark warm wood above a lit cove line, and it shows no
    large pale plane beside the stage. A bright band lies along the lit edge and falls to a deep
    orange in the middle. The far side darkens to a dark brown, and it is darkest from just over half
    of the width on. The darkest part keeps a little light (`ribbon`), so it reads as a deep
    orange-brown and not as black. The lit body keeps its tone. A ribbon is also darker on a face that turns away from the
    stage (`WOOD_HALL_LIGHT.ribbonTurn`), so each ribbon has three parts: a bright lit edge along
    its top, a deep orange body, and a dark lower face. A twist of a ribbon changes the angle to
    the stage, so the twist shows as a change of the shade. Fine low-contrast lines run along the wood
    (`WOOD_HALL_LIGHT.grain`). A tall wall keeps the same gradient as a low ribbon, because the
    width of the structure has a limit in meters (`ACROSS_LIMIT`), so the wall is lit near its
    top edge and has its far side from that distance down. The light of a canopy leaf (the face
    kind `WOOD_KIND.leaf`) falls in a soft gradient from its lit front edge to a warm far edge
    (`WOOD_HALL_LIGHT.leafFar`), with no hard split between a bright half and a dark half.
  - **Wall light** (`WOOD_KIND.wall`, `WOOD_HALL_LIGHT.wall`, `WOOD_HALL_LIGHT.wallLine`). The back
    wall, the side wall, and the wings have their own light. The lit edge of the back wall and of
    the side wall is its top, and the lit edge of a wing is its foot. The edge carries a bright line
    of a pale warm cream (`wallLine`), wider than a cove strip. The light washes from the line over
    the wall and falls to a mid wood tone, which is the part of the light that the far side keeps. A
    wall has no darker face that turns away, so its two halves are equally lit. A wall also has
    broad bands of grain (`WALL_GRAIN` of `wood-hall-shader.ts`): long bands that run along the wall
    and bend a little, wide enough to show from the seats, so the wall reads as bent maple and not
    as one smooth hull. The thin rim of a wall has no lamp, because the line on the face is the lit
    edge. The title shade of the page (design 2.8) dims the top left of a screenshot, so the left
    half of the room can look darker there than the right half.
  - **Downlights** (`DOWNLIGHT_LAYERS`, `downlightSpots()` of `wood-hall-shells.ts`,
    `WOOD_HALL.downlights`). Each leaf of the canopy holds a row of small round lamps on its
    underside. A lamp is a flat disc of the lamp kind, so it takes the color of the cove lamps. It
    is small and dimmer than a cove lamp (the `share` of its face, `WOOD_HALL.downlights.glow`),
    so it reads as a small lamp and not as a spot.
  - **Baked shade** (`gridShares()`, `lightShare()` of `wood-hall-shade.ts`). At build time, each
    point of a shell gets the share of a few lights above the stage that the other shells do not
    stop. A blur over the grid makes the edge of each shade soft. A terrace does not count its own
    front, and it keeps a least share (`WOOD_HALL_LIGHT.houseShare`), so its seats stay visible.
  - **Veneer** (`veneer()` of the shader). The color of the shell (`WOOD_HALL_COLORS.shell`) gives a
    lit wood with a hue of about 34 degrees and a low saturation, a light natural maple. Bands of
    grain run along each shell, and fine lines show near the camera. Each shell changes the tone of
    the wood a little (`WOOD_HALL.tone`), so two shells that overlap stay apart. The wood has a soft
    sheen toward the stage and at grazing angles (`WOOD_HALL_LIGHT.sheen`).
  - **Look** (`WOOD_HALL_LOOK` of `venue.ts`). The venue keeps the lights of the players and the
    post values of the concert hall, but the key light and the rim lights are a near-white light of
    about 5000 K (`WOOD_HALL_LOOK.keyColor`), and the sky of the fill light is a mid brown
    (`WOOD_HALL_LOOK.fillSky`). Thus the wood gives its own color, the lit stage and the white fur
    read as natural maple and white, and the shade stays a mid brown. The post pass has no
    saturation lift, so the saturation of the wood falls as the light rises, as in the reference.
    Its own values are the clear color, the tint of the stage, the black point, a low toe
    (`WOOD_HALL_LOOK.toe`) so that the shade of the room stays warm and open, and a thinner haze and
    a weaker beam than the concert hall, for a crisp image. The haze is a pale warm gray
    (`hazeColor`), so the far wood stays clean. The vignette of the frame is weak
    (`WOOD_HALL_LOOK.vignette`), so the corners stay light. The room haze fills the box of the room
    (`woodHallBox()`).
  - **Camera.** The venue uses the shared default view (`VENUE_VIEW`). Its camera room is
    `woodHallCameraRoom()` (5.6).
- **Christmas town** (`TOWN` and `TOWN_COLORS` of `packages/render/src/christmas-town/christmas-town.ts`, and the
  modules `packages/render/src/christmas-town/christmas-town-*.ts`). The square of an old Nordic town on a winter evening, with a
  Christmas market, surrounds the stage, which is the timber stage of the market.
  `town-target.webp` is the target of this venue (design 1). A lit Christmas tree with a star
  stands close behind the stage, and two small cottages stand right behind the tree. Market stalls
  with warm light inside stand beside the back half of the stage (`TOWN.stalls`), one black lamp
  post stands at each side of it, and two snowmen stand at its front corners. Cottages close the
  square at the back corners and at the sides. A main street comes from the side of the camera into
  the square, and a back street winds up the hill to the church. Hills with a forest and far
  cottages lie around the town, under a night sky with the moon, stars, and a faint aurora. The
  town has more cottages and streets than the target shows, because two cottages in open snow do
  not read as a town from a side or from above. The module loads when a layout first needs it.
  - **Layout.** The wide shots look down at the stage, so they see only a band of a few meters
    around it. The cottages and the stalls thus stand near the stage. A building, a street lamp, a
    pine, or a far cottage becomes see-through where it hides a player (`TOWN.seeCell`). The bulbs
    of a building take the opacity of the building as their light. The contact shade on the ground
    stays.
  - **Cottages** (`HOUSES`, `HOUSE_COLORS` of `packages/render/src/christmas-town/christmas-town-houses.ts`,
    `ROOFS`, `FACADE`). Each cottage has low walls of one floor under a big, steep roof. The town
    plans its cottages by name (`TOWN.cottages`, `TOWN.corners`) and in rows (`TOWN.rows`,
    `planRow()`), and a row takes as many cottages as fit in its length. Each cottage is smaller
    than a real cottage, as in a toy village, so that its roof stays in the frame of the default
    view: the town builds it at its full size and then moves its points toward its foot. Each window
    is lit (`HOUSES.litShare`). Each cottage draws its details from its own seed, so that a change
    of one cottage keeps the others. No cottage has a string of bulbs, so the cottages are calm,
    large forms with a few lit windows. `planCottage()` also has a half-timbered kind, which the town
    does not use.
  - **Streets** (`TOWN.paving`, `TOWN.streets`, `planStreets()`). Plain cottages with lit windows
    stand beside the streets and on the rising ground behind the square (`placePlainCottages()`,
    `TOWN.hillside`), so the default view shows warm windows behind the square. A plain cottage is
    a simple box, because a camera is seldom near it. Each lamp post of a street is in the mesh of
    the buildings, because a post can stand between the camera and the stage.
  - **Church** (`BUILDINGS` of `packages/render/src/christmas-town/christmas-town-buildings.ts`, `TOWN.church`).
    The church stands on a level place of a hill far behind the town, and the back street ends at
    its portal. Reason: close behind the cottages, its tower filled the top of the default view. The
    portal (`BUILDINGS.church.portal`) has dark leaves and thin lit lines, because one lit face read
    as a flat bright slab at the top of the wide shots.
  - **Surfaces.** Each vertex of a building holds a kind of surface (`SURFACES` of
    `packages/render/src/christmas-town/christmas-town-mesh.ts`), and the shader of the buildings draws the pattern
    of the kind in world space. Each pattern fades to its mean far from the camera, so it does not
    shimmer. The snow of the roofs shows only a little of the tiles, so a roof is a calm white form.
    The snow of the heaps, the banks, the rim of the stage, the caps, and the snowmen has the kind
    `SURFACES.snow`, with the snow grain and the sky sheen.
  - **Land** (`LAND`, `FAR_COTTAGES` of `packages/render/src/christmas-town/christmas-town-land.ts`). The ground is
    flat under the square, its cottages, and the main street (`Land.flats`, `TOWN.square`), and soft
    hills rise around it (`landHeight()`, `LAND.hills`). A hill stays below a fixed slope from the
    stage middle, so it stays below the lowest camera of Free mode. The bake of the light reads
    steeper slopes than the hill has (`LAND.hills.relief`), so each hill has a clear light side
    toward the moon. Far cottages stand on level places (`Land.pads`), and no far cottage or pine
    stands on a street.
  - **Forest** (`FOREST` of `packages/render/src/christmas-town/christmas-town-forest.ts`, `plantForest()`). Pines
    stand on the hills in clumps, with tall pines in the middle and young pines at the edge
    (`FOREST.clump`), because an even spread of one size looks like dots on a grid. The rim of each
    tier is uneven (`FOREST.rim`), because an even rim looks like a perfect cone. A near pine has
    more sides than a far pine (`FOREST.nearReach`), so the triangles go where a camera can be near.
    Each corner takes a normal between the face and the round tier (`softNormal()`, `FOREST.soft`),
    so the flat faces show only a little. A pine takes more light of the moon than the bake gives
    (`FOREST.moon`). The young pines of the square take the same rules (`TOWN.young`).
  - **Ground snow** (`GROUND_FRAGMENT`, `GROUND`, and `SNOW` of
    `packages/render/src/christmas-town/christmas-town-snow.ts`). The shader draws the cobblestones and the snow
    from one height, so thin snow fills the joints first and the edge of the snow has no hard line,
    which looks cut out of paper. The stones are a calm warm brown with near tones, and each row and
    each stone has its own size and shift, so that no lattice shows. A layer of old, packed snow
    lies over most of the paving (`GROUND.street`), and the stones show only where people wore it
    away: the middle of the main street, a ring around the stage, and the lane around it, with slush
    and ruts at the edges. The edge of the snow wanders (`SNOW.wander`), because a straight edge
    looks like a carpet, and a bank of cleared snow lies along it (`SNOW.bank`, `addBanks()`,
    `SNOW.mesh`). The slope of the height sets the light of each place (`GROUND.form`). The mesh and
    the shader read the same edge and bank, because each such function of `christmas-town-snow.ts`
    has a twin in GLSL (`SNOW_GLSL`), with noise that is exact in 32-bit floats. A trodden path goes
    from each door of the square to the paving, and around each snowman (`planPaths()`,
    `walkToPaving()`, `SNOW.path`). The shader reads the distance from the nearest path from a small
    texture of half floats (`troddenMap()`), and it mixes the four texels itself, because the GPU
    filter and 8 bits gave rings. The shader skips each term that a zero weight hides, and each skip
    gives the value of the full term. Ice crystals glitter near the camera (`snowGlints()` of
    `packages/render/src/christmas-town/christmas-town-grain.ts`).
  - **Snowfall** (`SNOW_VERTEX`, `SNOW_COUNTS`, `TOWN.snow` of
    `packages/render/src/christmas-town/christmas-town.ts`). The flakes are few, large, soft, and slow, because a
    dense fall of small flakes puts bright points over all of the frame. A flake leaves the view
    when the line of sight through it goes near the players (`TOWN.snow.clear`), so no flake covers
    a player. The flakes drift with the wind of the stage dressing (`windDrift()` of `wind.ts`,
    `setChristmasTownWind()`). The houses shelter the square, so the drift is a part of the wind
    (`TOWN.snowWind`). The drift is the sum of the wind over the effect time, so a seek or a pause
    needs no state. The flakes fill a square around the column, which wraps as they drift, and only
    the round column shows.
  - **Sky** (`SKY_FRAGMENT` of `packages/render/src/christmas-town/christmas-town-sky.ts`). A clear winter dusk in
    a deep blue violet, with the last glow of the sunset, stars, the moon with a halo, thin low
    clouds, and a gentle aurora of two curtains. The dome has few faces, because the shader reads
    the direction of each pixel.
  - **Far land** (`FAR_LAND` of `packages/render/src/christmas-town/christmas-town-far.ts`, `LAND_FRAGMENT`). Three
    ranges of mountains draw at the far plane (`FAR_LAND.ranges`), with spurs, a snow line, a light
    from the side of the moon (`FAR_LAND.light`), mist at their feet (`FAR_LAND.mist`), and gullies
    of rock (`FAR_LAND.gullies`), because slopes of one flat color look like paper cut-outs. The
    noise wraps once around the horizon, so it has no seam. The sky and the far hills draw after the
    opaque parts with the depth test (`FAR_ORDER`). All far pines have one tone, because a tone for
    each pine gives upright stripes in a view from above.
  - **Far plane.** The camera keeps a far plane past the hills (`TOWN_FAR` of
    `packages/render/src/venue.ts`), so that a far cottage does not show its back walls through its
    front. The mist of the town is a deep night blue (`TOWN_LOOK`), because a lighter mist puts a
    milky veil over the roofs and the hills.
  - **Light.** The venue is amber near the stage and cold only far from it, as in
    `town-target.webp`. The key light of `TOWN_LOOK` is amber, its fill is violet, and the light of
    the sky of the bake is a blue violet (`SKY_LIGHT`). Thus the snow is amber near the stage,
    violet at the cottages, and blue only on the hills. The light is a bake in the vertex colors:
    the dusk sky, the moon (`MOON`), and a pool of warm light at each lamp, window, stall, the tree,
    and the stage, with a squared falloff, so that the tails of the lights do not add up to a gray
    light (`POOLS`, `FACADE.pool`). One wide pool around the stage (`POOLS.square`) warms the walls
    around the square. The light of the sky is dim beside the moon, so that the side in shade is a
    deep night blue. The bake of a point reads only the lights that reach its cell of a coarse grid
    (`BAKE_CUTOFF`), so the town builds in a short task. The capture of the environment hides each
    part with `userData.captureHidden`, such as the bulbs, which made the reflections too light.
  - **Lamp layer** (`LAMP_LOOK` of `packages/render/src/christmas-town/christmas-town-lamps.ts`). A short list of
    the strongest lights gives the baked pools a direction (`lampUniforms()`), so the relief of the
    snow takes its light from the lamps. The damp stones and the dust of snow show each lamp as a
    soft warm streak that fades with the size of the stones on the screen, so that the cobbles do
    not sparkle. Snow takes a cold blue sheen of the sky at a flat view angle (`LAMP_LOOK.sheen`),
    as a real snow face does. The low tier turns the lamp part off (`setChristmasTownTier()`), and
    keeps the sheen.
  - **Snow grain** (`GRAIN` of `packages/render/src/christmas-town/christmas-town-grain.ts`). A small texture of
    soft lumps tiles over the snow at two sizes, the second turned, so that no repeat shows. The
    code makes the texture at the build of the town (`snowGrainTexture()`), so the first download
    holds no image for it. The grain fades out over a short distance (`GRAIN.fade`), because a
    longer reach shows blotches in the plan view. The lumps have no sparkle, because the town must
    stay calm. The snow of the parts reads the same texture (`grainShade()`, `reliefLight()`).
  - **Tree** (`TOWN.tree`). The great tree is of medium size and wide, so that its star stays below
    the top of the frame of the default view. Snow lies on its branch tips (`TOWN.tree.tips`), and
    three garlands of warm lights wind up it (`TOWN.tree.lights`). It has no ornaments and no
    gifts, as in the target.
  - **Small lights.** All bulbs of the square have one warm color (`TOWN_COLORS.fairy`). No string
    of bulbs hangs between lamp posts, and no paper lantern stands on the ground. Reason: many small
    bright points over the frame draw the eye from the players.
  - **Contact shade** (`Shade`, `shadeGeometry()` of `packages/render/src/christmas-town/christmas-town-shade.ts`).
    Each part that stands on the ground has a soft dark quad under it, because the ground has no
    shadow map, and the parts seemed to float. The shade of a building leaves the view with its
    building.
  - **Stage** (`TOWN_STAGE`, `TIMBER`, and `TIMBER_COLORS` of
    `packages/render/src/christmas-town/christmas-town-stage.ts`). The orchestra plays on the timber stage of an
    outdoor market, which is the stage style of the town (materials). A real market puts its band on
    a stage of boards. Its wood is matte, with no clear layer, so that it does not look like the
    walnut stage of the hall. The board detail is faint (`TIMBER.calm`), because strong tones and
    dark gaps draw the eye from the players. Snow lies on the edge of the top (`RIM` of
    `packages/render/src/christmas-town/christmas-town-rim.ts`), and the middle, where the players sit, is clear.
    Snow lies against the foot of the skirt at the back only (`BANKS`). Two wooden steps stand at
    the cut of the front right corner (`STEPS`), outside the outline, with boot prints in the snow
    on the treads (`PRINT`).
  - **Props** (`GARLAND` of `packages/render/src/christmas-town/christmas-town-props.ts`,
    `packages/render/src/christmas-town/christmas-town-clutter.ts`, `packages/render/src/christmas-town/christmas-town-caps.ts`).
    A garland hangs on the fascia board of the stage. The square has few props, as the target: the
    snowmen (`TOWN.snowmen`) with a fence (`addFence()`), round heaps of snow (`MOUND`), and small
    bushes (`addBush()`). Each lamp post is a black Victorian post with amber glass
    (`TOWN.lanterns`), with a heap of snow at its foot (`TOWN.lanterns.heap`). Small flat tops carry
    caps of snow (`addCap()`). A heap and a cap take the light of a round dome, because flat faces
    look like a gray rock.
  - **Stalls** (`BUILDINGS.stall.snow`, `addStallSnow()`, `addBarrel()`, `addCrate()`). Thick snow
    with a round lip lies on the roof of each stall, because a flat sheet looks thin and sharp next
    to the stage. The snow is shoveled to the sides, as at a real market. All parts of a stall are
    in its cutaway group, so they leave the view with it.

- **Sunny island** (`ISLAND` of `packages/render/src/island/island.ts`, and the modules
  `packages/render/src/island/island-*.ts`). `island-target.webp` is the target of the scene (design 1). The stage is a
  deck of weathered brown wood on the white beach of a tropical island on a clear day. Turquoise
  shallows go to a deep blue sea behind the stage. Coconut palms lean over the beach at the two
  sides of the stage. A pier leads to huts on stilts in the lagoon at the back right. A white house
  with a red roof and a lighthouse stand on a rocky point at the back left. Two steps and a
  boardwalk lead from the front of the stage through a grove of palms, ferns, flowers, and banana
  plants. A parasol, a canoe, surfboards, and driftwood lie on the sand, boats rock on the sea,
  gulls glide over the lagoon, and far islands stand on the horizon. The module loads when a layout
  first needs it.
  - **Land** (`ISLAND_LAND` of `packages/render/src/island/island-land.ts`). The shore is an ellipse with a
    soft wave in its outline, joined with the spit and the point (`shoreDistance()`). The beach
    rises to the floor of the stage (`beachRise()`) and stays flat around the stage. The ground
    takes rings at the same distances on each ray from the middle of the island, because rings at a
    share of the shore sheared the faces beside the spit. In front of the stage, the ground rises
    over a longer distance, so that no flat face of the ground stands above the planks of the
    boardwalk.
  - **Wood** (`ISLAND_WOOD` of `packages/render/src/island/island-wood.ts`). All wood of the island is one
    timber with no finish, weathered by the sun and the salt: the deck, the steps, the boardwalk,
    the pier, and the posts. One GLSL draws it (`weatheredWood()`, `woodNail()`), and the parts take
    their colors from the same constants (`plank`, `plankLight`, and `post` of `BUILDING_COLORS`,
    `plankColor()`). The near shader calls `weatheredWood()` at one place, because three calls gave
    the Metal compiler a slow code path. The bleach of the sun is light (`bleach`, `bleachShare`),
    so the deck stays a warm honey brown beside the warm sand. The wood has no gloss and shows no
    reflection, because an even color, a fine grain, and a reflection look like lacquer or wet
    wood. Each pattern fades to its mean where a pixel is wider than the pattern. The top of a
    plank holds its place along the plank and its number (`addPlankTop()`), so the nails of a walk
    stand in lines.
  - **Stage** (`ISLAND_STAGE`, `DECK`, and `DECK_COLORS` of `packages/render/src/island/island-stage.ts`).
    The orchestra plays on a raised deck on posts in the sand, which is the stage style of the
    island (materials). A built deck suits the square outline with cut corners, and natural rock has
    no such outline. The boards are planks of the pier (`plank` of `ISLAND_BUILDINGS.pier`), with
    blown sand near the edge (`gapSand`) and a clean middle. Posts with pointed caps stand at the
    corners and along the sides (`deckPosts()`), and a skirt of two boards goes down to the sand
    (`fascia`), because an open space under the deck showed a dark band in the low default view. A
    lantern stands on each corner post (`addLantern()`, `deckLanternSpots()`), and the glass goes
    from a deep amber to a bright warm yellow (`lanternGlassLow`, `lanternGlass`), so each lantern
    glows in the sun. Steps of planks lead from the boardwalk to the middle of the front edge
    (`addDeckSteps()`). A drift of sand lies against the posts (`drift` of `ISLAND_LAND`).
  - **Light of the deck.** The deck takes the light of the island (`islandLightAt()`): the sun,
    the sky, and the bounce of the sand, in place of the stage lights and the rim lights, because
    the pool of the stage lights ends at the outline. On the boards, the share of the key light is
    the share of the sun, so the shadows of the players have the shade of the shadows of the palms.
    The surface reads the shadow map of the island (`DECK_SHADOW`). Only the conductor stand and the
    score keep a gloss (`stand` of `DECK`). The floor gloss of the post effects is off on the island
    (`floorGloss` of `ISLAND_DAYLIGHT`), because dry boards show no reflection. The players keep the
    pool.
  - **Shadow map** (`ISLAND_SHADOW` of `packages/render/src/island/island-shadow.ts`, `bakeShadowMap()`).
    The build draws the shadows of the sun on a level plane into one texture. The ground, the sea,
    the tops of the planks, and the deck read the map. A point above or below the plane reads the
    map where the ray of the sun through the point meets the plane. Three channels keep the still
    low parts, the parts that sway, and the still parts above the pier deck (`ISLAND_CASTS`), so the
    shadow of the leaves moves with the wind. The fourth channel holds a soft contact shade around
    the foot of each part. The walls, the plants, and the props keep a bake of soft ball casters in
    their vertex colors, because the map holds one plane only.
  - **Sand** (`sandColor()`, `sandTilt()`). The sand is coral sand with a warm golden tone
    (`SAND_DARK`, `SAND_LIGHT`), darker than white coral sand, so the shadows on it stay clear
    after the tone mapping and it does not look gray beside the sea. Wind ripples take the light of
    the sun. Near the water, the sand is wet and dark as far as the last runs of the swash reached
    (`swashMemory()`), and the foot of the beach stays wet in a lull (`ISLAND_WATER.wetFoot`). A
    thin line of old foam lies at the top of the last runs (`ISLAND_WATER.oldFoam`). The wet sand
    shows a part of the sky at a grazing view (`SHEEN`).
  - **Sea** (`ISLAND_WATER` of `packages/render/src/island/island-shaders.ts`, `WAVES_GLSL`). The water is
    clear: the shader draws the bed, with coral, sea grass, and caustics (`bedNet()`). The water
    takes the red light first with the depth (`absorb`), so the color goes from pale aqua over
    turquoise to deep blue. The lagoon is shallow as far as the reef (`lagoon`, `reef`), and the
    deep blue starts at the reef. The shader takes the light from the slope of the swell, the
    rollers, and the ripples, because a face with one normal looks like a pane of glass. The swell
    fades far out, so the far sea does not shimmer. A crest glows pale turquoise toward the sun
    (`crestGlow`). Far out, the sea goes over to an even deep blue (`FAR_SEA`) before the glints are
    added, so the glints and the lanes of wind show up to the horizon.
  - **Swash and foam** (`swash()`, `swash` and `swashRate` of `ISLAND_WATER`, `swashOf()`). The
    water runs up the flat foot of the beach fast and goes back slowly, in lobes and in sets. The
    ground and the sea calculate the film of the swash at each pixel from the exact distance to
    the shore (`shoreAt()`), because their faces are too large for the thin film. The mesh of the
    sea starts under the sand, and the ground reaches the last land of the near rays (`landEnd` of
    `IslandPlan`), so no gap shows the sky beside the spit. The foam is a lace of thin lines
    (`foamLine()`). Low rollers break before the sand (`rollerAt()`), the waves break on the reef,
    and foam rings each post and rock in the water.
  - **Leaves** (`PLANT_COLORS` of `packages/render/src/island/island-plants.ts`). A leaf is a strip of a
    few triangles with a `uv`, and the shader cuts its leaflets, outline, and tears (`frondCover()`,
    `bladeCover()`, `bananaCover()`, `broadCover()`). The shadow map uses the same rules. The
    leaves have a deep tropical green, because a brighter green looks lime beside the target image.
    The alpha of a leaf holds its cover, and the multisample target turns it into coverage, so a
    cut edge is smooth. The back of a leaf lets the light through.
  - **Plants** (`addClump()`, `CLUMP`, `PALM`, `addHibiscusFlower()`, `addFlower()`). A clump is a
    dense mound of broad leaves that turn by the golden angle, with blades and hibiscus flowers on
    its outside. The clumps in front of the stage are wide and low, because a tall clump hid the
    players from the low cameras of Cinematic mode. A palm trunk shades round. At the High tier,
    each palm out of the grove gets more fronds (`addPalmDetail()`), and the Medium and Low tiers
    do not draw them (`setSunnyIslandTier()`). The palms of the grove keep thin crowns, so that
    they hide less of the stage in a tall window. A crown has at most one dry frond, in a dull brown
    below the green fronds (`PALM.dryFronds`, `PALM.dryHang`). A coconut and a rock shade smooth
    (`addCoconut()`, `addBoulder()`), because flat faces look like a cut gem.
  - **Surfaces** (`ISLAND_SURFACES`). Each vertex of a near part holds a kind of surface, and the
    shader draws its pattern: thatch, woven bamboo, trunk rings, the top of planks, rock, old paint,
    and timber. Rock and timber that stands are dark and wet near the water. Each pattern fades to
    its mean far from the camera.
  - **Rocks** (`BOULDER` of `packages/render/src/island/island-mesh.ts`). Each rock is a round boulder of a
    light warm gray (`rock`, `rockDark` of `BUILDING_COLORS`). The boulders that frame the default
    view near the camera have more faces (`BOULDER.nearSplits`), so that their outline is round.
  - **Openings** (`addOpening()`, `opening` of `ISLAND_BUILDINGS`). A pane stands between the wall
    and the front of its frame, because a pane in the plane of its frame flickers in stripes at the
    distance of the lighthouse. The window glass holds the blue of the sky (`glassSky`,
    `glassDeep`).
  - **Sky** (`ISLAND_SKY` of `packages/render/src/island/island-sky.ts`, `SKY_GLSL`, `FAR_FRAGMENT`). The
    sky is deep blue at the zenith, with a thin bright band at the horizon, because a wide pale band
    looks like mist and cuts the sky from the sea. Clouds stand in a bank over the horizon and in a
    row above it (`clouds`), and no cloud stands high in the sky, because a view from below shows
    its flat bottom. Each puff takes the color of its normal and its height (`cloudColor()`), so a
    cloud is soft, white on top, and blue gray at its bottom. The far islands (`hills`, `cape`) fill
    the horizon behind the lighthouse. The mist of the far sea covers their foot (`uMist`), and its
    band is low, so they keep their green.
  - **Daylight** (`ISLAND_LOOK`, `SUN` of `packages/render/src/island/island-mesh.ts`). The key light is
    the warm sun from the front left, and the fill is the blue sky and the bounce of the sand. The
    light of the sun is a warm gold and the light of the sky a deep blue (`light`, `sky` of `SUN`),
    because a white sun and a pale sky make the island flat. The key light of the players has the
    tint of the sun (`keyColor`), and the sun of the island stands near the key light, so the
    players and the island stand in one sun. The island has no beam. The bloom starts higher, and
    the vignette is lighter (`ISLAND_DAYLIGHT`), because the bright sky and sand gave a milky veil
    and a gray sky. The haze is very thin (`hazeDensity`), so that the island stays crisp. The
    capture of the environment does not see the sky dome, the clouds, or the far islands, because
    their deep blue turned the warm floor of the stage lilac.
  - **Far plane.** The camera keeps a far plane past the boats and the far shore (`far` of
    `ISLAND_DAYLIGHT`), so that the faces of the sea do not hide a boat or a hut. The sky, the
    clouds, and the far islands draw at the far plane, after the opaque parts (`FAR_ORDER`).
  - **Frame** (`addFramePlants()`, `addPlantings()`). Plants and boulders frame the default view,
    as in the target image: low clumps and boulders in the bottom corners, a clump and a banana
    plant at each side of the deck, and clumps in front of each front corner of the stage. The open
    sand between the groups stays clean, because single plants on the sand look untidy beside the
    thick groups of the target. A palm at each side of the stage leans in, so its crown hangs into a
    top corner of the view. No palm stands beside the boardwalk near the default camera or in front
    of the right half of the stage (`CLEAR_GROVE`), because there it crosses the view behind the
    conductor. The surfboards stand out from the side of the stage, so that they do not fill a low
    side shot.
  - **See-through objects.** A palm, a banana plant, a hut, a surfboard, the parasol, or the
    lighthouse that hides a player becomes see-through (`ISLAND.seeCell`). Each anchor of
    `packages/render/src/island/island-mesh.ts` is one object. Its shadow stays. Only low plants grow in
    front of the stage (`inFront()`).
- **Reduced motion.** With reduced motion on, snowfall, aurora, and fairy-light twinkle freeze at
  time zero, and so do the waves, the sway of the plants, the boats, the gulls, and the clouds of
  the island, with the shadows of its leaves and the water at its shore. The cloths of the stage
  dressing stay at the hang that they settle to at their build.

**Backdrop (stage dressing)**

The stage dressing behind the stage (`Backdrop` of `packages/render/src/backdrop.ts`, `BACKDROP`) has four
objects. The panel "Stage design" turns each one on or off (`ui/stage-panel.ts`). The defaults
show country flags, which `packages/render/src/country-flags.ts` draws on a canvas at any aspect.
Each list of images adds an item through a search field (`createCombobox()` of
`ui/combobox.ts`). The list below the field shows the flags in the order of their names, and the
images of the user. The search ignores accents and finds other names, such as "UAE" or "DPRK"
(`ALIASES` of `packages/render/src/country-flags.ts`). A flag code has two to five letters, for groups such as
ASEAN, and for flags of a part of a country, such as `gbsct`.
The list also has one flag that is not a country: "Question Mark (?)" (`qmark`), a black
question mark in the middle of a white cloth. The mark stays upright at each aspect.

The list has a flag for each anthem of the tab "Music" (8.2), and the Olympic flag and the red
flag of the workers' movement, which are not countries. The codes of Scotland, Wales, Catalonia,
and these two flags are `gbsct`, `gbwls`, `esct`, `olymp`, and `red`.

A flag with an emblem crops the emblem from its artwork (`assets/flags/`, `loadFlagArt()`), which
loads only when the dressing shows the flag. Until then the field shows with no emblem. The older
files are Wikimedia flags, and the code clears their field colors around the emblem. The newer
files are flag-icons emblems with no field (the README of `assets/flags/`).

A vertical banner hangs the flag with its hoist at the top and its top edge at the left, as a flag
that shows its reverse side (Flags of the World, "Hanging Flags Vertically"). The rules of the
United States, Canada, the Czech Republic, South Africa, the Philippines, and Chile give this
order. The field turns: the stripes, the triangles, the cantons, and the crosses. These marks stay
upright (`withMarks()`), because a turn makes them unreadable or makes a figure lie on its side:

- Text: Saudi Arabia, Iraq (the takbir), Afghanistan (the emblem).
- Arms, seals, and emblems: Croatia (Flags of the World), Serbia, Ecuador, Bolivia, Guatemala,
  Haiti, the Dominican Republic, Paraguay, Egypt, Ethiopia, Kenya, Angola, Mozambique, Oman,
  Kazakhstan, Mexico, Spain, Brazil, Cambodia, Brunei, Vatican City.
- Figures: the lion of Sri Lanka, the dragon of Wales, the cedar of Lebanon, the crane of Uganda,
  the eagle of Zambia, the bird of Zimbabwe, the rising sun of Malawi, the Sun of May of Uruguay
  and Argentina, the Soyombo of Mongolia.
- Stars: a lone star or a set of stars keeps a point at the top, as on the vertical flags of
  China and North Korea. The Magen David of Israel keeps a point at the top (Flags of the World
  names this rotation).
- The Olympic rings keep their order and rows.

A crescent and star turn with the flag, as the vertical flags of Turkey do (Flags of the World):
Türkiye, Algeria, Tunisia, Azerbaijan, Pakistan (its flag rules put the white part at the top),
and Uzbekistan. Nepal is not a rectangle, so its vertical banner shows the flag upright. A flag
with its own vertical design (the fourth item of an entry of `FLAGS`) shows that design: China,
Taiwan, Malaysia, and North Korea. Iran keeps its stripes horizontal. The United Kingdom and
Portugal turn a quarter turn.

- **Standing banners.** Chrome poles on round bases, each with a cross bar and a banner.
- **Hanging banners.** Banners on wooden rods below a dark batten.
- **Flags.** Groups of flags at the sides of the stage, at the places of the venue. The setting "Stand" (`FlagSettings.stand`,
  `FLAG_STANDS`) sets the form of each group. "Round metal base" and "Wooden plinth" give a row
  of upright poles on the floor, one for each flag, with a finial, as the indoor flags of the
  reference images. The poles stand a little more than the width of a flag apart
  (`BACKDROP.flags.floor`). Their flags hang on the side to which the wind blows, so the wind
  does not push a flag back across its pole. In a wind from the back or the front, they hang
  toward the middle of the stage. "Fan stand" gives poles that fan out from one base, with the middle pole
  upright and the outer poles a little farther back. "Tall pole with staffs" gives a pole with
  staffs in pairs that lean out to each side. "Wall poles, flags hang down" gives a row of short
  poles that rise out of the wall behind the group at a low angle (`BACKDROP.flags.wall`), as the flags
  on the front of a building. Each flag hangs down along its pole, with its hoist on the pole and
  the top edge of the flag at the tip of the pole, so its canton is at the tip
  (`wallFlagPlan()`). A built-in flag turns upright, as a vertical banner. In the hall, the wall
  poles of a side group fan out from one plate on a pilaster of the slat wall, as the flag
  brackets on the pillars of a hall (`DressingAnchors.flags.pilasters`,
  `DRESSING_PLACES.hall.flagPilasters`). The groups use the middle pilaster first, then the
  pilasters toward the organ, because the boxes hide the last pilaster. The middle group of the
  hall uses the panelled wall (`DressingAnchors.flags.wall`). The wood hall and the outdoor venues
  have no wall there, so each pole sits on top of its own mast on a round base, and it points to
  the audience and to the middle of the stage. The masts stand in a row at a right angle to the
  poles, so the flags hang side by side. With a middle screen, the middle group of an odd
  count stands on top of the screen frame for the tall pole, and a floor stand has no middle
  group, because it would hide the screen. A venue with side screens has no middle group. Each
  group has a staff for each flag (`flagsOfGroup()`).
- **Flag places.** No item of the dressing meets the venue, the stage, or another item. The
  places of the venue are the start places (`DRESSING_PLACES`), and each item moves or gets
  smaller from there. Thus the dressing is not always symmetrical.
  - The free space of the venue is a plan grid (`Clearance`, `clearance.ts`). Each cell
    (`CELL`) holds the heights of the parts of the venue in it, in two layers: the parts near the
    ground, and the parts high above it (`OVERHEAD`). Thus a group can stand under a ceiling. A
    part near the ground counts as the ground (`GROUND_SKIP`). `StageScene.clearance` makes the
    grid once for each layout, from the venue, the stage, and the lamp batten.
  - Each cell that a person cannot reach on foot from the stage is full (`closeUnreached()`), so
    no item goes through a wall to the space behind it. A column out of the grid does not fit.
    The stage, the room of the players above it, and the space between the stage and the
    audience are full too (`Backdrop.#newRoom()`).
  - The space of a flag group is a set of columns (`flagReach()`): the space that each flag can
    fill in its cell, a thin column along each rod, and the base of each rod. A flag stays below
    the top of its stand. A flag on a staff flies to the side to which the wind blows, no farther
    across the ground than its spread in that wind (`flagSpread()`, `FLAG_SPREAD`). A flag with a
    fixed position stays on the side of its fly. A flag on a wall pole hangs along its pole, so
    its space is near the pole in the plan (`planDistance()`), and it spreads no farther than a
    flag on a staff.
  - A group on the floor takes the nearest free place (`freeSpot()`): it tries rings around its
    start place out to `BACKDROP.flags.place.shift`, each with the turns of `groupTurns()`. The
    eighths of a full turn let a long row stand along a narrow strip of floor. Each group and
    each item then keeps the next ones clear of it, with a gap (`itemGap`). A group with no free
    place does not show, so a venue with little free floor shows fewer groups.
  - A group stands on the lowest ground under it (`DressingAnchors.ground`). Each base stands on
    level ground (`FOOT_RISE`), so no base cuts into a step or a slope of the sand. Each flag
    keeps above the highest ground under the group (`groundRise()`, `MAX_RISE`). The ground of the
    wood hall is the deck of the stage and its side steps (`woodStageGround()`).
  - In the outdoor venues (`DressingAnchors.moves`), the screens and the rows of banners also
    take the nearest free place (`Backdrop.#place()`). An item with no free place gets smaller in
    steps (`fits`, `fitStep`).
  - In the halls, each item keeps its place, and an exact test reads the triangles of the venue
    (`venue-triangles.ts`), because a batten hangs a few centimeters in front of its wall. The
    cables and the brackets meet the venue on purpose, so the test leaves them out. A cloth
    counts as a box around its settled form in the wind, with a margin for its swing
    (`itemTriangles()`, `clothPad()`). A small part of the venue in the box also counts. A gust
    swings a hanging banner downwind and makes a standing banner bulge to the front, so the
    margin grows with the speed of the gusts. A cloth with a fixed position swings little, so it
    keeps the margin of still air. A part of the venue below the lowest point of an item, such as
    the platform that it stands on, does not count. Each item also keeps clear of the items before
    it: the test triangles of each placed item stay for the build (`addPlaced()`).
  - An item in a hall that meets the venue makes the smallest free move (`Backdrop.#hallFit()`):
    out from its wall (`outs`, `outStep`), down or up (`lifts`, `liftStep`) for the screen on
    cables and the rows of hanging banners, and along its wall away from the middle (`slides`,
    `slideStep`) for the rows of hanging banners. Each move is a shift of one test build, so the
    search is quick. The plane behind a row of hanging banners on wall brackets moves out with
    the row, so the row keeps the swing of its test build. An item that moves out, down, or along
    its wall keeps out of the stage and the room of the players above it. With no free move, the
    item gets smaller in steps. A row keeps room for its banners (`fitRow()`), and a row of
    standing banners that gets smaller has smaller and lower banners, so it fits under a low
    ledge. The screen keeps the middle of its
    height, and the pole on top of it follows. Thus the screen of the hall moves up above the case
    of the organ, and a hanging row on a slanted wall moves down below the cornice. In a strong
    wind, a row whose banners swing into the venue does not show.
  - Each row keeps the next items clear of it with the gap and the side margin of its banners
    (`clothPad()`).
  - In a hall, the exact test also checks each free place of a flag group on the floor. A place
    that fails is full for the next search, at most `FREE_TRIES` times.
  - The pole on the screen shows only where its flags are clear of the venue and of the cables
    of the screen. Wall poles on a wall keep their places. A group of wall poles whose flags meet
    the venue, the stage, or an item does not show. Each wall pole rises out of the wall, so its
    test starts a short distance out from the wall (`WALL_PUSH`).
  - Each group points its flags to the audience.
- **Cloth.** Each flag and each banner is a cloth of particles and springs in the wind
  (`packages/render/src/cloth.ts`), as the mass-spring cloth of FlagWaver
  (https://github.com/krikienoid/flagwaver, MIT license). The code is new, and the values in SI
  units come from FlagWaver where `CLOTH` says so. A cloth is a grid of particles
  (`ClothPlan`). Springs join the particles along the rows and the columns, across each cell
  (shear), and over two cells (bend). A woven cloth shears with little force, so the shear
  springs are soft (`CLOTH.shear`), and a limp flag on an upright staff drops its fly in diagonal
  folds. Fixed steps (`CLOTH.step`) move the particles by Verlet integration with gravity and
  the damping of FlagWaver. Passes over the springs follow each step (`CLOTH.iterations`). One-way
  springs from the pinned edge stop the long stretch of the soft grid (`CLOTH.slack`). The air
  pushes each triangle along its normal: the pressure drag of FlagWaver on the velocity of the
  wind relative to the cloth, and a linear drag at a low speed (`CLOTH.viscous`), so a cloth in
  still air comes to rest. A skin friction along the triangle lets a flag in a strong wind stream
  out. A small ripple pushes each particle. A cloth stays in front of a wall or above the floor
  (`ClothPlane`).
  - Each flag stays in a convex cell of planes, so no flag goes through a part of its stand or
    through another flag of its group, also in a strong wind (`rodPlanes()`). Each rod of the
    stand gives a plane that faces the hoist. A flag on a staff of a tall pole stays on its side
    of the pole. Two flags of a tall pole that hang one above the other have a plane across the
    depth halfway between their hoists. Two flags of wall poles have a plane halfway between their
    hoists. A flag stays a little above the foot of its stand (`FLAG_FOOT`).
  - Each banner of a row at one side of the stage stays on that side of the middle of the stage
    (`middlePlane()`), so the banners of two rows do not meet in a side wind. A row across the
    middle has no such plane. Each banner of a row stays in its own cell, halfway to each banner
    next to it (`slotPlanes()`), so the banners of a row do not meet in a strong side wind. A
    standing banner stays in front of its pole (`POLE_GAP`), so a wind from the front does not push
    it through the pole.
  - A flag on a staff pins its hoist along the staff (`flagPlan()`). A banner pins its top edge
    along its rod, and the top edge gathers into soft folds (`bannerPlan()`). A cut removes a
    part of the bottom edge, and the image covers the box of the banner.
  - A new cloth starts flat with small waves, and it settles for `CLOTH.settleSec` with more
    damping before its first frame, so a new build shows each cloth at its hang.
  - The setting "Limpness" (0 to 100 %) sets the stiffness of the bend springs of a flag between
    the two values of `BACKDROP.flags.cloth` (`flagBend()`). A higher limpness gives softer cloth
    and deeper folds. A flag with its fly to the left shows its mirrored back.
  - Each frame takes at most `CLOTH.maxSteps` steps of the time of the moving effects
    (`effectTime()`), so a slow frame drops time and the cloth does not jump. A cloth in still
    air sleeps when it stops. All the cloths that show one image share one mesh
    (`ClothBatch`).
- **Wind.** The section "Wind" of the panel sets the wind of the cloths (`WindSettings`,
  `packages/render/src/wind.ts`). A change applies at once, with no new build
  (`Backdrop.setWind()`). A new side of the wind, a change between still air and wind, a new
  spread of the flags (`flagSpread()`), or a new margin of the cloths (`clothPad()`) builds the
  flags and the banners again, because these set the space of each cloth.
  - "Strength" (`WIND_STRENGTHS`, `WIND_LEVELS`): still air, a light draft, a breeze, a medium
    wind, or a strong wind. The default "Venue default" gives a medium wind in the outdoor venues
    and a light draft in the halls (`VENUE_WIND`), as the air conditioning of a hall. A light draft
    moves each cloth only a little.
  - "From" (`WIND_SIDES`): the side of the stage that the wind blows from. A small part of the
    wind blows across, so no flag stays edge-on to the wind.
  - "Gusts" (0 to 100 %): the change of the speed over time. The gusts are a sum of slow waves
    that move with the wind (`windAt()`), so a gust reaches the flags upwind first, and two flags
    do not move as one. A gust also turns the wind a little.
  - Each cloth feels the wind at its middle, in the axes of its item.
  - "Fix position" is a setting of each object, in its own section: the standing banners, the
    hanging banners, the flags, and the stand banner (`BannerSettings.fixed`,
    `FlagSettings.fixed`, `StandBannerSettings.fixed`). Thus one object can hang still while the
    wind moves the others. It pins the edge opposite the pinned edge of each cloth of the object
    too (`fixedPlan()` of `cloth.ts`), and each of these cloths hangs in still air. A banner and a
    wall flag hang between their top and bottom edges, as a banner with a weighted hem. A flag on
    a staff has its fly pinned a little nearer to the staff than its width
    (`BACKDROP.fixedSlack`), so its free edges sag in soft curves and it still reads as cloth. A
    change of it builds the object again. The shadow of a fixed cloth stays still.
  - The stand banners sway a little in the wind, and the falling snow of the town drifts with it
    (`StageScene.setWind()`). "Fix position" of the stand banner stops its sway. The snow always
    follows the wind.
  - An older page had one switch "Fix position" in the section "Wind". Each object with no switch
    of its own takes its value (`readBackdrop()`).
  - An older page that had the checkbox "Waving" on gets the medium wind (`readBackdrop()`).
- **Screen.** An LED wall, or a projection cloth with less contrast and a hot spot. The setting
  "Aspect ratio" (`SCREEN_ASPECTS`) sets the shape of the screen. Its default "Follow the image"
  takes the aspect of the first image of the list, or the first frame of a video. A built-in flag
  draws at each aspect, so a flag keeps 16:9. Each screen keeps the area of the 16:9 screen, in
  the width and height limits of `BACKDROP.screen` (`screenSize()`), so a tall screen stays in
  the wide shots. An image of another aspect fits inside the screen with dark bars. The LED dots fade out where they get smaller than a pixel, so a wide
  shot shows no moire. The screen also shows a video of the user (a `vid:` id, `VideoTexture`).
  The video plays with no sound in a loop. Its time is the song time since the cue that brought
  it on, modulo its length (`SCREEN_VIDEO` of `packages/render/src/backdrop.ts`). Thus a seek, a pause, and a
  change of the speed keep it in step: a pause holds its frame, and a gap of more than
  `SCREEN_VIDEO.drift` seeks it. Only the screen lists take a video.

The rules of the layout:

- The places of each row are symmetrical (`rowSlots()`). The setting "Arrangement" of each
  banner row and of the flags sets the order of the images (`ARRANGEMENTS`, `slotImages()`):
  - **Symmetrical (ABCCBA).** When the pairs can show each image, the outer pair shows the first
    image, the next pair the second image, and so on. Else the slots show the images in their
    order from left to right, so each image shows. The right flag groups mirror the left groups.
  - **Alternating (ABCABC).** The images repeat from left to right. Each flag group shows the
    flags in the same order.
  - **Grouped (AABBCC).** Each image fills a block of next slots. The flags run over the staffs of
    all the groups from the left, so a group can show one flag on all its staffs.
- A row in front of the middle screen or behind it leaves a gap for it. The hanging row has a
  wider gap, so the two rows do not stand in one line.
- Each venue has its own anchors of the dressing in one table (`DressingAnchors`,
  `dressingAnchors()` of `packages/render/src/backdrop.ts`, the values in `DRESSING_PLACES`). An
  anchor is a spot: a point of the floor plan, the height of the foot, and a turn about the
  vertical (`DressingSpot`). Each item builds in its own axes and moves to its spot, so a row can
  stand along a wall or at an angle. A venue gives the spots of the screen (one in the middle, or
  a pair at the sides that show the same image), the banner rows, the support of the hanging rows
  (cables, wall brackets, or a truss on two posts), the support of the screen (cables or legs),
  and the flag groups of the right side, which the left side mirrors. Two rows share the banners
  of one list: the left row takes the first half and the right row the last half, so a
  symmetrical order stays symmetrical (`rowShares()`).
- The layout of each venue follows its architecture, and keeps the players the subject:
  - **Concert hall.** The deck runs to the walls. The screen hangs in front of the organ, above
    the cornice of the panelled wall. The standing banners stand along that wall, under the screen.
    The hanging banners hang on brackets high on the two slat walls at the stage end, one row on
    each wall, centered in its bays. The flags stand on the deck in front of the slat walls and
    take their turn, so they face the middle of the hall at about 45°.
  - **Wood hall.** The screen hangs above the low middle of the wall behind the tiers, in front of
    the middle pipes of the organ. A row of standing banners stands on the top tier at each side
    of the screen, and a row of hanging banners hangs in front of the outer pipes at each side,
    under the canopy. The flags stand on the floor beside the ends of the tiers. Each item faces
    the middle of the room.
  - **Town and island.** The view behind the stage (the Christmas tree, or the sea) stays open in
    the middle, and the dressing frames it. A pair of side screens on legs stands behind the back
    corners and turns toward the audience. In the town, the screens stand above the ridges of
    the market stalls. A short row of standing banners stands at each side of the free middle,
    and a row of hanging banners hangs from a truss on two posts behind each of them. The flags
    stand on the ground between the side of the stage and the stalls, turned 60° to 80° toward
    the audience.
- A banner of a user image keeps its aspect, or takes the aspect of the setting with a crop of the
  middle (`coverBox()`). A built-in flag draws again at the aspect of the banner.
- The objects take no light, as the hall. Each cloth takes the baked light of
  the venue at its place (`hallLight()`, from the light of the anchors), times `BACKDROP.level`, so the lit players stay the
  brightest part of the frame. The screen light is low (`BACKDROP.screen.level`) for the same
  reason.
- **Shadows.** The objects cast shadows on the ground and on the top of the stage, in the light
  of the venue (`dressing-shade.ts`). A map holds the shadow of each part along the light, and a
  mesh on the ground multiplies the color under it by the tint of the shadow. The venue sets
  the light and the ground (`setVenueShade()`):
  - On the island, the shadows are sharp shadows of the sun (`SUN_DIRECTION`), with the tint of
    the baked shadows of the palms (`ISLAND_SHADE`). They lie on the sand (`groundAt()`).
  - In the town, the shadows are soft shadows of the key light, as the shadows of the players
    (`TOWN_SHADE`). They lie on the land and on the banks of snow (`townGroundHeight()`).
  - The halls set no light, so they get `HALL_SHADE`: soft shadows of the key light.
  - In the town and the halls, the shadow of a high part fades (`ShadeLight.fade`), because the
    lamps light the dressing from many sides.
  - A part near the ground also gets a contact shade straight under it
    (`DRESSING_SHADE.contact`).
  - The still parts draw into the map one time. The shadows of the cloths draw again after each
    `DRESSING_SHADE.refreshSec`, only in the box of the texels of the cloths, so they follow the
    cloths in the wind at a small cost.
  - The mesh moves toward the camera along each line of sight (`DRESSING_SHADE.bias`), so it
    stays in front of a coarse ground mesh and on the same pixels.
- The group lives in the venue group of the shown layout (`StageScene.setBackdrop()`). Thus the depth of field reads its depth,
  and the depth pass of the beam skips it. A camera behind an object sees nothing of it.
- The screen cues of a piece change the screen image over time (`screenFrame()`). The camera
  director keeps them with the camera cues of the piece, and shows them in its row "Screen". A
  cue fades over `SCREEN_FADE_SEC`, or cuts. Before the first cue, the screen shows the first image
  of its list.
- The settings stay in the local storage. The images of the user stay in IndexedDB, at most
  `IMAGE_MAX_SIDE` on the longest side (`app/backdrop-store.ts`). A video stays as its own file,
  at most `VIDEO_MAX_BYTES`. No image or video leaves the browser (2.7).
- Many logo files have no alpha: the transparent part is a baked grey and white checkerboard, or
  plain white. When an image has no transparent pixels and its border is light and neutral, the
  decode makes the light background that touches the border transparent, with soft edges
  (`clearBakedBackground()` of `app/image-matte.ts`).
- A checkerboard also goes where the logo encloses it. The matte finds the grid of the
  checkerboard on the border: the tile side, the offsets, and the two grey levels. A region goes
  when its pixels follow the grid with both levels. A white part of the logo does not follow the
  grid, so it stays. A plain white background goes only where it touches the border, because a
  white part of the logo has the same color.
- A transparent part of an image shows the cloth color on a banner or a flag, and the dark
  screen on the screen. The textures have premultiplied alpha, so a filtered edge gets no dark
  fringe.

**Stage style**

The menu "Stage style" of the panel "Stage design" sets the look of the stage, the dressing, and
the colors of the stage lights (`STAGE_STYLES` of `packages/render/src/stage-style.ts`). The styles are
"Classic hall", "Royal gala", "Midnight blue", "Festival", and "Modern white".

- "Classic hall" keeps the stage and the light colors of the venue: the walnut stage of the hall,
  or the own stage of another venue (`stageOfStyle()` of `packages/render/src/stage.ts`).
- Each other style builds its own stage from `stagePartsOf(look.build)` of `models/stage.ts`, with
  the walnut surface and the finish of the style (`styledSurface()`), in each venue.
- `StageLook` gives the build of the stage (`StageBuild` of `models/stage.ts`) and its finish
  (`StageFinish` of `packages/render/src/stage.ts`). The build gives the colors of the boards, the seams, the
  edge, the skirt, and the podium, the pattern of the boards, the profile of the edge, and the
  panels of the skirt. The finish gives the roughness, the grain, the gloss, the lacquer, and the
  baked light of the sides.
- Each board shows the growth rings, the fibers, and the pores of its wood (`STAGE_FINISH`:
  `figure`, `ring`, and `fibers`). A board takes its own place in the log from its number, so no two
  boards look the same. The number comes from a flat varying, because the error of an interpolated
  tone draws noise. The rings are wide enough to read beside a player, and each pattern fades out
  before it is thinner than a pixel.
- The patterns are `planks` (staggered rows), `parquet` (a basket weave of tiles), and `deck` (a
  grid of square stage decks). The edge profiles are `lip`, `molded`, `chamfer`, and `square`.
  Each profile keeps the width and the drop of `STAGE_LIP`.
- The outline of the stage, the height of the stage top, and the podium size stay the same in
  each style. Thus the layout, the seats, and the bake do not change. The choir risers keep the
  colors of `STAGE_COLORS`.
- A top face of the edge with no texel of its surface in the bake reads the bake at its place.
  Thus a new edge profile after the build gets no dark band.
- `DressingStyle` gives the colors of the poles, the batten, the frame of the screen, and the
  rods, the sheen of the cloth and of the metal, the light of the cloth, and the light and the
  tint of the screen.
- `LightStyle` gives the color of the key light, the side lights, the back-row lights, the rim
  lights, the beams, and the fill light, a gain of each spotlight and beam, and extra exposure in
  stops. A style with its own light colors replaces the palette colors of the venue (4.5, light).
  The classic style keeps the palette of the venue (`StageScene.#styleColors()` gives `null`).
  `styleLights()` of `packages/render/src/lights.ts` sets the colors on the lights of a layout. The build
  of a layout sets them before the bake and the capture, so its environment matches the style.
- A change of the style shows at once on the shown layout. The stage gets a new geometry, and the
  shared uniforms of the finish change. Its bake and its captured environment keep the light of
  its build until the next build.

**Light controls**

The section "Light" of the panel "Stage design" changes the light of the venue and of the stage
style (`LightSettings` of `packages/render/src/backdrop-settings.ts`). Each slider is a factor, and 100 %
keeps the look of the venue and the style (`LIGHT_LIMITS` gives the ranges). "Reset" sets all
the factors to 100 %, the setup "Concert", and the center light on.

- "Haze" multiplies the haze density of the venue (`haze.density` of the venue look). 0 % gives
  clear air, so the screen and the back of the room show with no veil. The range is 0 % to 200 %.
- "Beams" multiplies the light of the visible beams (`styleLights()`). The range is 0 % to 200 %.
- "Brightness" multiplies the exposure of the frame, together with the exposure of a close shot
  and the extra stops of the style. The range is 50 % to 200 %.
- "Screen" multiplies the light of the screen. The range is 25 % to 200 %.
- A change shows at once and builds no object again. The settings stay in the local storage with
  the other settings of the dressing, and the video render uses them.

**Light setups**

The menu "Setup" and the switch "Center light" of the section "Light" change the stage lights
(`LIGHT_RIGS` of `packages/render/src/light-rigs.ts`, `styleLights()`, `placeKeyLight()`). The setups
follow the standard angles of stage light and of film light (`docs/reference/light-technique.md`).

- Each setup puts the key light at an azimuth and an elevation (`rigKeyPlace()`), and multiplies
  the key light, the side lights, the back-row lights, the rim lights, and the fill light by a gain
  of its own. The gains act on the colors of the venue palette or of the stage style. Thus a setup
  changes the angles and the balance, and the colors stay. "Concert" keeps the
  lights of `packages/render/src/lights.ts`.
- The setups are "Concert" (high front key from the left, beam behind), "Front light" (a frontal
  wash), "Side light" (a low key from the left side), "Top light" (a key almost overhead),
  "Back light" (a weak key and strong rim lights), "Cross light" (a key at 45° and strong cross
  lights), and "Low front light" (a low key, as footlights).
- Each setup keeps the distance of the key light (`KEY_PLACE.distance`), so its intensity stays
  correct. "Top light" stays below 90°, because a vertical light gives its cameras no up
  direction.
- The key light alone casts shadows, so a new angle also needs a new bake of the static props.
  The app bakes again in slices of the main thread (`StageScene.relightSteps()`). The old bake
  stays on the stage until the new one is ready, and a bake already at the place does nothing.
  The captured environment keeps the light of its build, as for a change of the stage style.
- "Center light" off turns off the rim lights, and hides the visible beams and their lamps
  (`LightRigSettings.center`). The haze of the room stays.
- The lamps of a close shot (`shots/shot-light.ts`) keep their side from `KEY_PLACE` in each
  setup, because the shot plan is pure and does not read the settings.

**Stage text**

The stage text is one line of text in the wood of the stage, near the conductor
(`packages/render/src/stage-text.ts`, `STAGE_TEXT`). The panel "Stage design" sets the text, the place, the wood,
and the letters.

- The stage shader reads the letters from a canvas texture and changes the tone of the wood under
  them, as the logo of the stage top does. Thus the grain, the planks, and the seams show
  through, and the text takes the light, the shadows, and the bake of the floor.
- The place "Floor" puts the line between the front of the podium and the lip of the front edge,
  with the top of the letters to the back, so the audience reads it. The place "Front" puts it on
  the skirt below the front edge (`stageTextBoxes()`).
- The line keeps the aspect of its texture inside its box, and it stays clear of the corner cuts.
  A long text gets smaller letters.
- The floor in front of the podium has the same depth on each stage, so on the large stage of a
  large orchestra the letters read small. The setting "Size" makes the letters on the floor taller
  (`STAGE_TEXT.sizes`). A larger line keeps its front edge at the lip and grows to the back, past
  the sides of the podium, and the podium covers the middle of a tall line. A long line already
  fills the width of its box at "Fit", so a larger size also lets it use the full straight part of
  the front edge. The skirt has a fixed
  height, so the place "Front" keeps the size "Fit".
- The tones are a pale inlay, a dark stain, and a gold leaf (`STAGE_TEXT.floorTint`,
  `STAGE_TEXT.frontTint`). The skirt is darker than the planks, so its factors are larger.
- A change of the text draws only the texture again, so each key shows at once.

**Stand banner**

The stand banner is a cloth over the desk of the music stands, as a lectern banner with a fringe
(`STAND_BANNER` and `buildStandBanners()` of `models/stage.ts`, `packages/render/src/prop-dressing.ts`). The
panel "Stage design" sets the stands (the conductor stand, the stands of the players, or all),
the cloth color, the fringe, and one image.

- The cloth has a short lip on the front of the desk, goes over the top edge, and hangs straight
  down behind the desk, on the side away from the reader. The desk leans back, so the hanging
  cloth stays clear of the desk and the post.
- The banner has the aspect `STAND_BANNER.aspect`. On a low desk, the banner gets narrower, so
  its lower edge stays `STAND_BANNER.floorGap` above the floor and the image keeps its aspect.
- One canvas texture holds the front of the cloth with the image on its left half, and the back
  on its right half. The image keeps its aspect above the fringe (`BANNER_ART`). The gaps between
  the threads of the fringe are transparent, and the alpha test cuts them.
- The cloth has a plain weave of threads `BANNER_ART.weaveThread` wide, a small change of the
  brightness from thread to thread, soft vertical folds that get deeper down the cloth, and
  stitched hems along the sides and the lower edge (`weaveCloth()`, `drawHems()`). The weave also
  goes over the image, so the image reads as a print on the fabric. The mipmaps blend the weave
  in a far shot.
- The banner is a copy of the shared material with the texture, as the printed music of the
  sheets, so it takes the stage light and the shadows. It joins the props after the bake and the
  capture of the layout, so a change of it later gives the same light as at the build.
- The conductor stand faces the orchestra, so its banner faces the orchestra.
- The banner is the cloth that the wind moves the least, because it is short, it has a weighted
  fringe, and it hangs among the players. Its hanging part is a grid (`STAND_SWAY.cells`), and
  the vertex shader swings its lower part out from the desk (`SWAY_GLSL`, `standSway()`). The
  swing grows with the speed of the wind at the stage, up to `STAND_SWAY.max`. Thus a draft gives
  a swing of a few millimeters, and a strong wind a few centimeters. The swing goes only out from
  the desk, so the cloth never goes into the stand. Still air and the "Fix position" of the
  stand banner (`StandBannerSettings.fixed`) give no swing.

**Folder logo**

The folder logo is one image on the outer covers of the choir folders, which the audience sees
(`folderLogoCorners()` of `models/instruments/folder.ts`, `packages/render/src/prop-dressing.ts`). The panel sets
the covers (the front cover, at the left of the singer, or both covers) and the image.

- The logo keeps the aspect of its image and fits inside the cover with a margin, a little in front
  of its outer face.
- The logo of each singer is a skinned mesh on the skeleton of the singer, with each corner on the
  bone of the folder. Thus it moves with the folder in each pose. The skeleton computes its bone
  matrices one time in each frame for both meshes (`FrameSkeleton`).
- The transparent parts of a logo are holes (alpha test), so the folder shows around a logo with a
  clear background.
- The stand banner and the folder logo show only still images. A country flag draws flat.

**Post effects**

The scene renders into a target with MSAA, then the post effects make the image of the canvas
(`packages/render/src/post.ts`, `POST_LOOK`).

```text
scene ──> [scene target, MSAA] ──┬──> bloom down 1/2 ... ──> bloom up ──────────┐
                                 └──> blur prepare 1/2 ──> blur gather 1/2 ──┐  │
beam depth + hall ──> [depth 1/2] ──────────^ (only when the lens blurs)     v  v
          [scene target] ───────────────────────────────────────────────> final pass ──> canvas
beam depth ──> surface 1/2 ──> surface blur 1/2 ─────────────────────────────────^
```

- With no float target, the scene renders with no post effects. The bloom levels follow the tier
  (2.6).
- The depth of field of a close shot is a thin lens focused on the nearer eye of the hero of the
  shot (5.6), at the view depth of the eye, or on the detail of an insert (`LENS`). Between two
  distances from the camera to the point that it looks at, the lens changes to the lens of the far
  views (`holdShare()`).
- **Lens of the far views** (`HOLD_LENS`, `holdFocusOf()` of `lens/focus.ts`). Free mode and the
  wide and high shots hold all the players in focus, as a camera operator does. A thin lens cannot
  also soften the stage wall close behind the back row, so these views use a focus band
  (`FocusBand`), as the Gaussian depth of field of a game engine. The blur is 0 in the depth range
  of the players (`playerDepths()`), and in front of and behind that range it ramps up with a
  smoothstep to a light full blur. Thus each player stays sharp, and the near frame, the stage
  wall, and the far walls soften a little, as in a film of a real concert. The blur is light, so
  that the hall and the island stay crisp, and the band always stays. A shot between the two
  distances mixes the blur of the thin lens and of the band (`Focus.bandShare`). The band comes
  only from the camera and the layout, so it does not move by itself. The low tier has no blur
  passes.
- **Soft backdrop.** A venue can have a soft backdrop in Free mode (`BackdropLens`,
  `backdropFocusOf()` of `lens/focus.ts`): the blur starts behind the stage, grows with the
  distance, and gives no blur in front of its start (`Focus.nearBlur`). The Christmas town uses
  it (`TOWN_BACKDROP` of `packages/render/src/venue.ts`), because `town-target.webp` shows a sharp
  stage in front of a soft far town, and a thin lens that blurs the far town also blurs the near
  players.
- **Depth of the blur.** The blur reads a depth at half size with the hall, and the depth pass of
  the beam has no hall. A pass copies the depth of the beam pass to half size
  (`DEPTH_COPY_FRAGMENT`), and a draw of only the hall adds the hall, so each player and each prop
  draws its depth one time in each frame. At an outline, the copy takes the face of three of the
  four depths, else the nearest.
- **Mix of the blur.** The final pass mixes the sharp image and the soft image by the blur at full
  size: it reads the depth of the beam pass with a tent over the pixel and its four neighbors
  (`softShareAt()`). Thus the outline of a sharp subject keeps the anti-alias of the MSAA. A pixel
  of the hall reads the depth at half size.
- **Bloom.** The bloom keeps a small part of all light, as a diffusion filter, with a warm
  halation. Each venue sets the threshold of the bloom (`bloomThreshold` of `VenueLook`), and a
  venue in daylight starts it higher. The Christmas town has a glow of its own (`TOWN_GLOW` of
  `packages/render/src/venue.ts`): a larger bloom strength gives each lamp, window, bulb, and the
  star a wide halo, with a smaller diffusion, so that the dark snow does not turn milky.
- **Shadow tint** (`shadowTint` of `VenueGlow`). The final pass adds a tint to the dark parts of
  the image after the grade, with a weight that falls to zero at white. The Christmas town sets a
  cold tint (`TOWN_GLOW`), so the warm pools stand out against the dark snow. The hall sets a warm
  tint (`HALL_AIR`), so that its shadows are a deep brown and burgundy and never gray. The town
  also has a finer film grain (`grain` of `VenueGlow`), because the grain of the hall shows as
  noise over the large dark snow.
- **Toe** (`HALL_AIR.toe`, `toe` of `VenueLook` and of `VenueGlow`). After the grade, the final
  pass raises the three channels to one power above 1. That power comes from the red channel and
  falls to 1 toward white. The deep shadows go deeper, as the toe of a film curve, and the lit parts
  and the white fur keep their values. Thus the dark upper hall and the house are a deep rich black
  brown, and the night of the town is a deep blue (`TOWN_GLOW`). The island has a toe of 0.
- **Floor of the hall** (`HALL_AIR.black`, `black` of `VenueLook`). At the end of the final pass,
  a soft maximum with a small knee lifts each channel of the hall to a deep warm brown, so no part
  of the hall is pure black. Only the letterbox bars are black. The other venues have a floor
  of 0.
- **Contact shade** (`CONTACT_SHADE` of `packages/render/src/surface.ts`). A pass at half size reads
  the depth of the beam pass and finds the soft dark where two surfaces meet: under the feet, the
  chairs, and the stands, and in the crease between an arm and the trunk. The final pass multiplies
  the scene by it before the haze, as the ambient occlusion of a film render. Off the stage floor,
  the final pass uses the multi-bounce curve of Jimenez, with the scene color (clamped to 0 to 1)
  as the albedo, so that the folds of bright fur stay warm. The pixels of the stage floor keep the
  gray factor, so that the contact shadows stay dark. A sample
  counts only above a small angle over the face (`bias`), so a curved body gives no shade on
  itself. More samples fall near the center to keep small gaps dark. Each sample uses the ray
  through the center of its depth pixel. A 4 × 4 pattern turns the samples. A 4 × 4 blur removes the
  pattern. The room of the hall gets no shade, because the depth pass has no hall. In the hall, the
  stage takes a stronger and wider shade (`HALL_FINISH.contactShade`, `VenueLook.contactShade`),
  below `CONTACT_SHADE.limit`. The high tier reads the depth many times for each pixel
  (`TIER_SETTINGS.high.contactSamples`). The medium tier has a cheap shade at a quarter size with
  fewer samples (`surfaceLevel`, `contactSamples`), because a phone image with no shade looks flat.
  The low tier has none (2.6).
- **Floor gloss** (`FLOOR_GLOSS` of `packages/render/src/surface.ts`). The same pass traces each
  pixel of the stage top along its mirror ray through the depth.
  - The thickness of a surface follows the step of the ray, so that a ray that passes behind a
    thin leg goes on and draws no streak. The flat floor never hides its own mirror ray, so a step
    over a depth texel of the floor goes on. Without this test, false hits at a flat angle drew
    the floor itself as blocky patches that flickered.
  - The hit reads the mean of a small box of the scene color, and the ray takes a jitter in a
    small cone. A blur in two passes joins the rays of a wide tent, so the reflection is soft and
    the jitter pattern does not show. The blur takes only the floor pixels, and the final pass adds
    the reflection only where the depth at full size is on the floor, so that it does not spread
    onto the feet and the chair legs.
  - The jitter is fixed on the screen and the pass keeps no history, so a still camera shows a
    still reflection, and a seek or a cut needs no reset.
  - The Fresnel term of the lacquer makes the reflection stronger at a flat angle, and a factor
    makes it visible on the dark players. A cap (`FLOOR_GLOSS.limit`) keeps the reflected share at
    most one, so a low close shot shows no bright glow under pale feet. The hall takes a larger
    factor (`HALL_FINISH.floorGloss`, `VenueLook.floorGloss`) and a stronger clear layer
    (`STAGE_FINISH.clearcoat`, `HALL_FLOOR.gloss`), so that the polished floor of
    `hall-target.webp` shows a soft reflection of the players and the light. The floor stays below
    the players in the rank of the light, so it never reads as a wet surface.
  - A planar reflection renders the scene again, which costs too much time (9.7). Only the high
    tier has the floor gloss (2.6).
- **Streaks.** The app has no anamorphic streaks, because only the hall lamps pass the bloom
  threshold and the shots do not show them.
- **Grade.** The final pass does the tone mapping, a grade (`gradeColor()`, `GRADE` of
  `packages/render/src/grade.ts`), a vignette, and a grain. The grade works in Oklab, so a change of
  the contrast moves no hue. The curve makes the shadows deeper and keeps the lights below white.
  AgX moves a bright orange toward pink and takes chroma from the lit wood. So the grade turns the
  oranges back toward yellow (`GRADE.hue`) and gives the clear colors more chroma (`GRADE.chroma`).
  The deep red of the hall is outside the reach of the turn. The neutral colors lose a little
  chroma, so white and gray fur stay white and gray as in `orchestra-latest.png`. The vignette and
  the grain are light, because a 4K image shows its detail to the corners.
- **Letterbox** (2.5). Each target keeps the size of the canvas, and a scissor limits each pass to
  the letterbox (`cropTarget()` of `packages/render/src/letterbox.ts`). Each sample stays in the
  written part of its source (`SOURCE_CLAMP` of `packages/render/src/post-shaders.ts`), and the
  final pass writes the black bars with no sample. Thus no pass renders the scene under the bars,
  and the move of the bars allocates no target. The blur of the depth of field is a part of the
  height of the letterbox.
- **Vignette.** Free mode has a round vignette from the middle of the canvas (`POST_LOOK`). The
  letterbox has an oval vignette with the shape of the frame (`FRAME_VIGNETTE`), so that the top
  and the bottom edges darken as much as the sides. A close shot gets the stronger vignette of
  `SHOT_LOOK`, and the letterbox takes the same ratio as a boost (`vignetteOf()` of
  `packages/render/src/stage-scene.ts`). Each venue scales the vignette (`vignette` of `VenueLook`),
  and a venue in daylight takes less.
- **Wireframe mode** (2.8, `WIREFRAME_LOOK` of `packages/render/src/wireframe.ts`). The setting
  "Wireframe" renders the stage, props, and players as front wireframes over dark backing, and the
  venue as translucent wireframe. The player wireframe tints the bodies and the instruments apart by
  their skin bone indices. An instanced bone armature renders in front of the meshes, with colors
  for the trunk, the left side, the right side, and the instrument bones. The pass renders into the
  multisampled scene target and blits straight to the canvas (`PostPipeline.renderRaw()`,
  `RAW_FRAGMENT`), so the lines keep MSAA and the letterbox with no blur, bloom, or grade. The
  module loads on the first enable (7.2).

**Camera**

`shots/view.ts` holds the field of view (`FIELD_OF_VIEW`), the default view, the screen rules,
and the orbit limits. `shots/frame.ts` holds the frame.

- The field of view stays at 30° or less, in each venue and each mode, because a wide lens bends
  the boxes at the edges of the frame. A change of the default view is a product choice.
- The default view stands on the audience axis behind the conductor, as `orchestra-latest.png`,
  and looks down at `DEFAULT_ELEVATION` at `DEFAULT_TARGET`. It looks a little less steeply down
  than the image, and this product choice wins over the image. The wide shots of 5.6 look at the
  same target, and Free mode turns around it (2.5). The players fill the frame, because a farther
  and higher view makes them too small and too low in the frame.
- All venues share one camera angle. Each venue changes the default view of Free mode by one
  shared value (`VENUE_VIEW`, the `VenueView` of `VenueLook`), so that a change of the venue keeps
  the camera. The view comes from `town-target.webp`: a lower camera, a little farther, with a
  higher target. The players are in the middle of the frame, and the front edge of the stage is in
  its lower third. The change fades out with the portrait rule, because a portrait view already
  shows the venue above the stage. The shots of Cinematic mode do not change. A lower view hides
  the back rows behind the front players.
- The first screen shrinks the frame until the stage is clear of the play button
  (`clearFirstScreen()`). A stage whose top is below the line of the button already shrinks toward
  the top of the canvas, and the factor has a least value.
- The orbit of Free mode goes down to the default view of a venue when that view is lower than
  the lower limit of the elevation (`lowestElevation()`).
- The far plane follows the distance to the target (`farPlane()`). A venue can keep a smallest
  far plane (`far` of `VenueLook`), such as the island with its boats on the sea.
- The default distance (`DEFAULT_DISTANCE_IN_SIDES × S`) is the unit of the wide shots, the
  planner, and the beam fade. A portrait viewport gets a lower and more frontal view
  (`PORTRAIT_RULE`). Each player stays whole in each wide shot (`wideView()`), and the frame
  centers on the free area of 2.8 (`viewFrame()`).
- In the hall, the default view stands inside the room of the film cameras (`ShotRoom`,
  `StageCamera`, 5.6), because a camera outside the hall sees the stage through the walls. The
  default view of a tall window stands farther than the hall is long, so it moves along its line
  of sight toward the target, up to the first wall of that room (`fitViewToRoom()`). The field of
  view does not change, so the stage of a tall window fills more of the frame, and a narrow phone
  shows the middle of a large stage. The box of the first screen comes from the same camera. A
  drag or a zoom of Free mode keeps the camera inside the same room (2.5).
- In Cinematic mode, `setViewOffset()` puts the image of the camera into the letterbox of 2.5,
  with the aspect `CINEMA_ASPECT`. The canvas keeps the size of the window.

**Supports.** The players of the timpani, the percussion, the contrabass, the tuba, the choir,
and the conductor stand. The soloist of 3.8 also stands when it plays the violin, the viola, the
flute, the oboe, the clarinet, the horn, the trumpet, or the trombone, as in a concerto
(`supportOf()` of `models/player.ts`).

**Props and stage**

`models/props.ts` holds the chairs, the stools, the music stands, and the choir risers.

- **Chairs.** A chair is joined wood (`JOINERY`): a round-cornered seat board over thin rails, legs
  that get thinner toward the floor, a rung at each side, and two back posts with an arched top
  rail. No slat closes the back, so that a tail has a free way out. Each edge has a bevel
  (`bevelBox()`), and the crease normals count each face by its area, so a bevel shades as a round
  edge and the wide faces beside it stay flat. Each part stays inside `chairBack()` and the seat,
  because the clearance rules read these boxes.
- **Music stands.** A stand is tube steel (`STAND_BUILD`, `addMusicStand()`): three bent legs with
  rubber feet, a post in two stages with a collar and a knob, and a desk of sheet steel with round
  corners and a ledge for the music. The conductor stand is the same stand on a round plate.
- **Podium.** The top plate has a round edge (`PODIUM_TRIM.bevel`) that catches a line of light.

`models/stage.ts` holds the stage, the podium, and the conductor stand.

| Item            | Rules                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| Chair           | A level seat, two back posts, one wide top rail, and four legs (`CHAIR`). It fits the body (4.4, seat).   |
| Stool           | For the harp, with no back (`STOOL`). It fits the legs, so the knees and the hooves stay out of it.       |
| Piano bench     | A padded seat with four tapered legs (`PIANO_BENCH`). It fits the legs and holds the whole haunch.        |
| Music stand     | A tripod and a tilted desk with a sheet (`MUSIC_STAND`), below the eyes of its players.                   |
| Sheet music     | The real part of the readers on each stand sheet and on the piano desk, and the full score on the conductor stand, under the title and the subtitle of the render panel (`ENGRAVE` of `score/engrave.ts`, `SHEET_PRINT` of `packages/render/src/sheets.ts`). |
| Podium          | A box with cut corners and framed panels (`PODIUM_SIZE`, `PODIUM_TRIM`).                                  |
| Conductor stand | A desk on a post in front of the podium (`CONDUCTOR_STAND`), with its top edge at the bear shoulders.     |
| Stage           | A slab of side `S` with cut corners (`STAGE_CORNER_CUT`). The walnut stage has a raised lip (`STAGE_LIP`) and lacquered planks. A venue can give its own top, edge, and surface (materials). |
| Choir risers    | Up to three arc levels behind the orchestra, and a curved stair at each side end (`RISER`).              |

The props give the sheets as plain corners (`buildSheets()` of `models/stage.ts`). The sheet of
the piano desk (`pianoSheetCorners()`) stays at its place in the bind pose of the pianist, because
the piano does not move in a pose. Each stand records its readers (`StandPlace.readers`), and
`buildSheets()` gives the music of each sheet: the part of its readers, or a page of the full
score.

The rules of the printed music (`engravePart()` of `score/engrave.ts`) follow the parts of a real
orchestra:

- The bars come from the downbeats of the score, and the time signatures from `Score.meters`.
  The notes snap to a grid of sixteenths.
- One key signature holds for the score. The profiles of Krumhansl and Kessler find it from the
  pitched notes. A minor key gets the signature of its relative major.
- Each section reads its clef: the alto clef for the viola, the bass clef for the low strings,
  the bassoon, the low brass, and the timpani, and one line for the percussion. The piano and the
  harp read a grand staff, split at middle C.
- The clarinet and the trumpet print in B♭, the horn in F, and the double bass an octave up.
- An accidental holds to the end of its bar. The eighths and the sixteenths of one beat share a
  beam. A run of empty bars prints as one multi-bar rest on a stand part.
- A string desk prints the part of its whole seat. Each other stand prints the part of its own
  player.

A stand page and the piano page start at bar 1, with the title, the subtitle, and the name of the
part. The conductor score prints one system of all the seats on two pages, with the titles on the
left page. The scene draws all the pages into one canvas atlas at the build, with no file, and
draws it again at each edit of the titles in the render panel (`StageScene.setSheetTitles()`).
The texture lies on the white sheets with a polygon offset. The lines fade to gray with the mip
levels at a distance, so they make no moiré. Reason: a real orchestra reads the real music, and
the close shots show it.

**Choir risers.** The risers follow real choral risers and stage stairs (`buildRisers()`):

- Each level is a tread of boards with a lighter nosing lip that passes the riser face below it,
  as the nosing of a stair tread [IBC 1011.5]. A riser face of darker wood joins two levels.
- The front of the lowest level and the back of the top level are dark skirt faces, with a
  groove at each joint, as the panels of the stage skirt. In the hall, the stage shader makes the
  skirt a red brown wood with a board line, so that the risers read as wood steps
  (`HALL_WOOD.stepTone`, `StageBakeUniforms.uStepTone`).
- A curved stair at each side end of the lowest level wraps around the end of the arc, as the end
  stair of a curved choral riser (`riserStair()`, `RISER.stairs`), and goes down to the stage top.
  The singers use the higher levels as steps. Each step has the tread, the nosing, the riser face,
  and the skirt of a level.
- A step rises at most 8 in, as a Wenger Signature riser step [Wenger Signature] and a StageRight
  stair [StageRight stairs], and the steps divide the height of the level evenly. The tread is 11
  in, as a Wenger stairway [Wenger stairway] and the least tread of [IBC 1011.5].
- The obstacle of the lowest level holds one arc block for each step, so the fit of the choir,
  the stage size, and the wing of the risers keep the stairs clear of the other items.
- The risers and the stairs have no guard rails and no hand rails. The treads keep the wood of the
  reference images in place of the gray carpet of a Wenger riser.

Sources: [Wenger Signature](https://www.wengercorp.com/Lit/Wenger_Signature%20Choral%20Riser_TS.pdf),
[Wenger stairway](https://shop.wengercorp.com/education/fixed-height-stairway.html),
[StageRight stairs](https://performance.stageright.com/products/accessories/stairs/basic-stairs/),
[IBC 1011.5](https://codes.iccsafe.org/s/IBC2018/chapter-10-means-of-egress/IBC2018-Ch10-Sec1011.5.2).

**Stage origin**

The world origin is the stage center, on the top of the stage. The axes are the right-handed
axes of Three.js: +x points to the right as the audience sees it, +y points up, and +z points to
the audience (the front).

1. Place the soloist, then the seats in arcs around the podium center.
2. Calculate the half width `L`: the largest `|x|` of a seat or a footprint, plus a chair and a
   margin.
3. Set the front distance `F` from the front edge to the podium center (`PODIUM_FROM_FRONT`).
4. Calculate the depth `D`: `F`, plus the largest distance of a seat behind the podium, plus a
   chair and a margin.
5. The stage side is `S = max(5, 2 × L, D)`. Any extra depth goes to the back.
6. Spread the instrumental rows inside the stage, then place them for the sight lines (seat
   geometry). `S` does not change.
7. Move all items so that the stage center is the origin.

**Seat geometry**

The seats stand in the rows of the seating plan (4.2), in arcs around the podium center
(`models/layout-scene.ts`). All players face the podium, except the pianist. An angle of 0°
points from the podium to the back (-z), and negative angles are on the left. A seat at the angle
`a` and the radius `r` is at `podium + (r × sin a, 0, -r × cos a)`.

- A seated player uses at least `SEATED_ARC`, and neighbors keep `FOOTPRINT_GAP` between their
  footprints. Two string players share one stand (`STAND_DISTANCE`). Each wind player has a
  stand.
- The rows come from `SeatingRows` of `seating/rows.ts`: a list of rows of sections, from the
  front, which `planSeating(orchestra, seating)` of `seating/plan.ts` reads. The panel "Orchestra"
  (`ui/orchestra-panel.ts`, 2.5) moves a section to the left or the right in its row, or to the row
  in front or behind, at most `MAX_SEATING_ROWS` rows. `DEFAULT_SEATING_ROWS` is the American
  seating with the contrabasses in a line at the back. The settings stay in the local storage
  (`app/orchestra-store.ts`). A section that the rows do not hold joins the last row
  (`completeRows()`).
- The violins, the violas, and the cellos of a row of sections put their first desks in that row
  and their other desks in rows of their own just behind it (`orchestraRows()`).
- With the violins in the front row, its desk rows hold the strings: the violins left of 0°, the
  violas and the cellos right of it, so no string player sits behind the conductor. The other rows
  are centered on 0° and span at most 160°. The harpsichord of the continuo stays at 0° through
  the spread, the sight pass, and the lane search (`Member.centered`).
- A chamber group sits in one arc in the order of the rows (`chamberOrderOf()`), with a keyboard
  at the left end.
- Each row stands at least `ROW_STEP` behind the row in front, and then moves back until its
  footprints clear the items in front. A player behind a piano case keeps `PIANO_REACH_GAP`,
  because it reaches toward the case in play.
- The choir risers stand behind the last row, each level higher, so the back row hides no singer.
- After the stage size, each row spreads to the side edges (`SPREAD_LIMITS`), because the packed
  rows leave the front corners empty. Two neighbors stay at most `SPREAD_LIMITS.maxArc` apart, so
  that the desks of a large stage stay together. Then desk row 0 widens the gap of the conductor
  (`CONDUCTOR_GAPS`): the inner first desk of each side moves out to the angle of the gap, or to
  the largest angle below it that fits. Then each back desk row moves its desks toward the desks of
  the row in front, as the wedges of a professional orchestra.
- Each back desk row reserves the band of its items over the whole arc (`backDeskBand()`), from
  the lip in front of its stands to the back of its chairs, so that the back desks can move along
  the arc after the spread. The other rows have no band, so that the stage stays small.
- **Sight lines.** After the spread and the wedges, each player sees the head and the baton paw of
  the conductor (`CONDUCTOR_SIGHT` of `models/sight.ts`). The points are a grid on the head, the
  baton paw with the baton, and the left paw. The lines go from the eyes of the player to the
  points, against the triangles of the player meshes of the rows in front (a box tree of each
  model) and the boxes of the stands, because the boxes of a footprint are too large for this
  test. A player is blocked when an item hides one head point or one baton point. A music stand
  hides only the head, and the own stand of the player counts. The layout clears the sight lines
  by the seat places only, and the instrument rows stand on the stage floor. The eyes of the bear
  are only a little above the heads of the seated strings, so a player behind them sees the
  conductor only through a gap. From the front row to the back row:
  - A search moves the players of the row along the arc, up to `CONDUCTOR_SIGHT.nudge`, with the
    fewest blocked players, then the fewest players with no sight of the left paw, then the
    smallest moves (`sightCost()`). Neighbors keep their packed arcs, and the outer players keep
    the edges of the spread. Two neighbors of one seat stay together as a section
    (`seatBonds()`): their arc stays at most `SPREAD_LIMITS.maxArc`, or their packed arc or their
    arc after the spread when one of these is longer. The strings keep the gap of the conductor:
    the back desks stay at least as far from 0° as the inner first desks. The search skips each
    angle at which a player or its own stand does not fit (`fitsAt()`). In the back rows, the view
    of the audience (`AUDIENCE`) also counts in the cost, because a small animal behind the strings
    can hide in the low wide shots of Cinematic.
  - **Desks in front.** A desk of two partners fits into the gap between two players in front only
    when the gap is a little larger than the even gap of the spread. When a back desk player stays
    blocked, a greedy search moves runs of the players of the desk row in front next to it by 1°
    steps (`FRONT_MOVES`), and keeps the move with the lowest cost of the back desk row. A move
    keeps the packed arcs, the arcs of the seats, the gap of the conductor, the stage, the gaps to
    the other items, and the sight of the front row past the soloists. Real back desks also sit
    behind the gaps of the desks in front.
  - **Open gap.** On a small stage, one side of a back desk row can have no free arc. When a back
    desk player still loses `OPEN_GAP_HIDDEN` of the head and the baton paw, the row searches again
    with the gap open: its inner players can pass 0°, and the view of the audience counts in the
    cost. The row keeps this search only when it has fewer blocked players.
  - **Gap of the conductor.** The layout runs the spread and the sight pass with each gap of
    `CONDUCTOR_GAPS`, and keeps the gap with the fewest blocked players, because the best gap
    depends on the score.
  - **Lanes.** The sight pass places one row at a time, so it cannot keep a lane open for a row
    behind. After the pass, a joint search moves the players of all rows (`laneSearchSteps()`).
    For each blocked player from desk row 1, from the front, it tries runs of the items that hide
    the conductor from it and of the player itself. Each run moves by 1° steps up to
    `LANES.reach`. A move keeps the limits of the sight pass, and it must lower the cost of the
    blocked player and the sum of the costs of all players (`sightCost()`). The search runs only on
    the gap of the conductor that the sight pass chose, because a search for each gap takes too much
    time.
  - The choir risers then rise together, up to `CHOIR_LIFT.highest`, until each singer sees the
    conductor.
  - The count of blocked players is a report (`pnpm sight-lines`). No round has a goal count. A
    seat fix adds no riser under an instrument row, opens no empty center, and keeps the stage
    size and the podium height. Show the overview of the stage before a merge of a seat change.
  - A few players behind the strings stay blocked, most of them horns and percussion on the left
    of rows 3 and 4, because the first desks of row 0 at their packed arcs leave only the gap of the
    conductor. Two other seatings clear no more sight lines, so the rows keep the order of the
    table: a first desk of row 0 moved into row 1, and the horns on the right of row 3.

```typescript
/** The limits of the spread of a row (`SPREAD_LIMITS`). */
interface SpreadLimits {
  /** The largest angle of a seat from 0°, in radians. */
  readonly maxAngle: number;
  /** The largest arc between two neighbors of a row, in meters. */
  readonly maxArc: number;
}
```

The **footprint** of a player is one box for the parts of each bone in each band of height, in
the bind pose, and the box of its seat. A bowed string, its bow, and each wind count a simple
model (`InstrumentPiece.footprint`), so the detail of the model does not move the seats.

| Row | Sections, from left to right                                                   |
| --- | ------------------------------------------------------------------------------ |
| 0   | the first desks of: first violins, other violins, violas, cellos               |
| 1   | the other desks of: first violins, other violins, violas, cellos               |
| 2   | a keyboard of the orchestra (4.2), harp, flutes, oboes                         |
| 3   | horns, clarinets, bassoons, trumpets                                           |
| 4   | percussion, contrabasses, timpani, trombones, tuba                             |
| 5   | choir, on the risers                                                           |

**Soloist.** The soloist of 3.8 stands at the front left of the conductor (`SOLOIST_PLACE`) and
turns to the conductor (`SOLOIST_FACING`), so the default view sees its face. A piano soloist
sits at `PIANO_CENTER` and faces the conductor, so the lid opens to the audience. With no
soloist, the first keyboard of the orchestra sits there too (4.2). A keyboard of the orchestra
turns a quarter turn, so that its case lies along row 2.

**Chamber group** (`CHAMBER`). The players of an arc stand in one row around the podium center
and face the center. A solo player stands at the middle. In a recital, the partner stands at the
curved side of the piano and turns a little to the pianist.

## 4.6 Model inventory

Each body is a module of `packages/core/src/models/bodies/` (4.4). The instruments are in
`models/instruments/`.

| Section    | Species         | Body file             | Support         |
| ---------- | --------------- | --------------------- | --------------- |
| violin     | rabbit, red fox | `rabbit.ts`, `fox.ts` | chair           |
| viola      | cat             | `cat.ts`              | chair           |
| cello      | dog             | `dog.ts`              | chair           |
| contrabass | hippo           | `hippo.ts`            | stands          |
| harp       | deer            | `deer.ts`             | stool           |
| piano      | polar bear      | `polar-bear.ts`       | bench           |
| flute      | tan fox         | `fox.ts`, tan palette | chair           |
| oboe       | mouse           | `mouse.ts`            | no chair        |
| clarinet   | wolf            | `wolf.ts`             | chair           |
| bassoon    | beaver          | `beaver.ts`           | no chair        |
| horn       | pig             | `pig.ts`              | chair           |
| trumpet    | monkey          | `monkey.ts`           | no chair        |
| trombone   | panda           | `panda.ts`            | chair           |
| tuba       | rhino           | `rhino.ts`            | stands          |
| timpani    | elephant        | `elephant.ts`         | stands          |
| percussion | badger          | `badger.ts`           | stands          |
| choir      | penguin         | `penguin.ts`          | stands on riser |
| conductor  | bear            | `bear.ts`             | stands, podium  |

`castScore(score)` of `models/cast.ts` gives each player its species (4.3), its instrument, and
its support. A drum player gets the instrument of the first key group that it plays, in the
order of 3.8. The kettle count comes from the highest note of the timpani seat.

```typescript
/** The species and the instrument of one player. */
interface PlayerCast {
  /** The index of the seat in `Score.seats`. */
  seatIndex: number;
  /** 0 is the principal player of the seat. */
  player: number;
  species: SpeciesId;
  instrument: InstrumentId;
  /** The kettle count of the timpani. The other instruments ignore it. */
  kettles: 2 | 3 | 4;
  /** The support of the player. The soloist of a wind or of a violin stands (4.5). */
  support: Support;
}

/** Pure. One entry for each player, in the order of `ScenePose.players` (5.1). */
declare function castScore(score: Score): PlayerCast[];
```

### Sizes and holds

The instruments follow the reference images, and their sizes fit the animals. The chairs, the
stands, and the podium keep their sizes in meters. The arms of each body keep their chosen length,
and a species with short arms plays a smaller instrument (`SCALED_INSTRUMENTS`, the scale fields
of `SpeciesParams`), as a child plays a fractional violin or a small lever harp. A smaller
instrument shrinks toward the mouth or the base, so the mouth keeps its place.

- **Violin rule.** A violin shop sizes a violin so that, with the left arm extended, the scroll
  lies in the middle of the palm (`pnpm hold-reach`). A species can take a larger violin or viola
  than the rule gives, up to the largest size with which its left paw reaches the fingerboard near
  the nut from the place on the collarbone (`BowedRig.stopRange`), because an instrument at the
  size of the rule reads as a toy in the hall view. The bow plays only the part of the hair that
  the right arm reaches (`BowedRig.bowRange`). The stick has eight sides. A silver ring surrounds
  a round pearl on each side of the frog.
- **Cello rule** (`celloRule()` of `tools/rig/src/cello-size.ts`). The largest cello at which the
  left paw reaches the first position with the elbow bent to at most `CELLO_ELBOW`, the end pin
  fits the chest, and the lower bout is not below the knees, clamped to the real sizes
  (`REAL_CELLOS`). The cast matrix gives this size to a recast cellist, and a new cellist species
  takes it as its `celloScale`. Each cello gets the end pin of its body (`celloPinOf()`), so that
  the top of its back rests on the chest at the lean of `CELLO_PLACE`, as a cellist sets the end
  pin.
- **Wind rule** (`windRule()` of `tools/rig/src/wind-size.ts`). The largest trumpet, clarinet, or
  flute at which each palm reaches its grip in the playing pose with at most `WIND_REACH_SHARE` of
  the arm, so that each elbow keeps a bend. The size stays between the smallest real instrument
  with the same hold and fingering (a pocket trumpet, an E-flat clarinet, a piccolo) and the size
  of the app (`REAL_WIND_SIZES`), because a player with long arms plays the standard instrument.
  When no real size passes, the rule takes the real size with the nearest grips. A smaller wind
  does not bring a mouth that is far in front of the shoulders nearer.

The hold gives the place of each piece in the bind pose of 4.7, in the axes of the model: the
player faces -z, and its left is -x. An offset in `H` uses the head height of the player. Where
the body sets the hold, the instrument fits the body, as the table names.

| Instrument | Model and hold |
| --- | --- |
| Violin, viola | Under the chin on the left shoulder. The shared violin hold places the violin on the left collarbone from the body (5.3). A species grip puts the bow stick in the closed right paw, with the frog under the little-finger side (`SpeciesParams.bowGrip`, `pnpm wind-grip`). A bow paw can turn on the stick (`stickTurnR`, 5.3), so that the digits close over the stick in each pose. |
| Cello, contrabass | An end pin of a thin steel rod with a round rubber tip (`celloPinOf()`, `endPinLength()`, `END_PIN`). The cello leans back between the knees, at a place from the body (5.3). The contrabass stands upright at the left side of the standing hippo, in front of its belly (5.3). The hippo plays a smaller contrabass (`bassScale`) on a short end pin (`BASS_END_PIN`), so that the left arm passes over the upper bout. |
| Harp | The base on the floor with the pedals at the hooves, and the top of the soundbox against the chest, in front of and below the right shoulder (`HARP_PLACE`), almost upright with a tilt of 1.5° away from the chest, and diagonal. The underside of the base follows the floor across the full tilt. The right arm passes outside the top of the soundbox with the elbow up, because at the right of the chest the treble strings stand beside the right shoulder. The deer plays a harp a little smaller than the app harp (`harpScale`), because a smaller harp reads as the harp of a child. |
| Piano | Larger than a real grand piano (`PIANO_SCALE`), on longer legs (`PIANO_LIFT`), so the forearms of the polar bear are almost level with the keys. The keys stand in front of its belly (`PIANO_FRONT_H`). |
| Flute, oboe, clarinet, bassoon | The lip plate, the reed, or the mouthpiece at the mouth. The flute points to the right, and the bassoon crosses the body to the left. The shared flute and clarinet holds take their arms from the body (5.3). The mouse plays a smaller oboe (`oboeScale`), and its shoulders turn forward, so that its short arms reach the grips (5.3). |
| Horn, trumpet, trombone, tuba | The mouthpiece at the mouth. The coil of the horn stands in front of the right side of the chest, and its bell opens back and to the right beside the belly (`HORN_PLANE`). The monkey plays a smaller trumpet (`trumpetScale`), and the rhino has a longer lead pipe (`tubaPipe`). A smaller trumpet or trombone keeps the footprint of the instrument of the app, so that no seat moves. |
| Timpani | Kettles of the real size in an arc. The kettles of the elephant move to its short arms, with a gap for its trunk (`TIMPANI`). |
| Percussion | Drums, a xylophone, a triangle, and a tambourine within the reach of the badger, and a suspended cymbal (`cymbalForm`, `SUSPENDED_CYMBAL`). The bass drum follows the body (`BADGER_SCALE`), and its beater keeps the real length in front of the grip (`BASS_DRUM.mallet`), because a beater at the scale looks like a ball on the fist. The xylophone bars stand below the shoulder joints of the badger (`XYLOPHONE.barHeight`). |
| Choir folder | In both flippers, in front of the chest (`CHOIR_FOLDER`). |
| Baton | The handle in the closed paw, and the stick out between two digits on the thumb side, as a conductor holds it between the thumb and the first finger (`BATON_GRIP`, `BATON_ALONG`). |

Each mallet, stick, and beater slants down toward the line of the forearm, as a real player holds
the shaft along the thumb (`malletTilt`). Each shaft of the badger but the triangle beater takes
one angle (`PAW_TILT`), so that it crosses the palm under the curled claws. The triangle beater
slants a little less (`TRIANGLE.malletTilt`). The timpani mallet slants further, so that the
shaft runs along the stump of the elephant (`TIMPANI.malletTilt`, `malletSpotL`). The paw holds
each snare stick one third up from the butt (`SNARE_DRUM.malletButt`), as a real player holds the
fulcrum, with the full length in front of the grip (`SNARE_DRUM.stick`). No vertex of a player is
below the floor.

These rules hold for each instrument model:

- **Real parts.** Each model follows the parts of a real concert instrument, in the style of the
  scene. The technique references of `docs/reference/` give the real parts. The points that the
  holds and the play targets read stay when the detail changes: the nut, the bridge, the strings,
  the bow contact, the end pin, the mouth, the grips, the grip tubes, the bell of the horn, the
  slide line, the heads, the bars, and the strike targets.
- **Layout.** The layout reads the simple form of each bowed string, wind, and percussion piece
  (`addLayoutSpace()`, `wind-space.ts`, `InstrumentPiece.footprint`, `PieceBuilder.space()`,
  `MalletHold.space`), so a change of the detail does not move the seats. The layout reads the
  parts of the piano, so a change of its case or its lid moves the seats near it.
- **Depth.** Two faces that face the same way and cover each other lie at least 2 cm apart, or
  the hidden face is not there (`PIANO_INSIDE`). Reason: the depth steps of the far camera are some
  millimeters, so nearer faces flash.
- **Round parts.** A large round part, such as a bass drum head, a cymbal rim, or a mallet head,
  has more faces around its axis (`CYMBAL_SEGMENTS`, `roundMallet()`), because its corners show in
  a close shot.
- **Closed solids.** The clearance probes read only the closed shells of an instrument
  (`instrumentSurface()` of `pose/test-sweep-roles.ts`, 9.3). Thus each kettle and each drum is one
  closed profile from head to head over its hoops, and each cymbal one closed profile.

**Round parts.** An instrument stays round at the size of a face in a close shot. A tube of the
winds has `TUBE_SEGMENTS` faces around it, and a thin rod has `ROD_SEGMENTS`. `tubeAlong()` of
`tubing.ts` adds rings to each bend, so a tube turns as a curve, and a long leg stays straight. The
flare of a bell is one smooth curve through its points (`flowing()`), and its rim rolls around a
wire (`BELL_RIM`). The inside of a bell follows the outside down to the throat. The probes read the
simple solids of `wind-space.ts` and `PieceBuilder.footprint()`, so more faces do not move a seat.
`INSTRUMENT_BUDGETS` gives the most triangles of each instrument.

**Bowed strings** (`models/instruments/strings.ts`). The strings stay at one height over the
board (`VIOLIN`), because the holds and the play targets read that height. On the violin and the
viola, the body tilts against the strings by the neck set (`NECK_SET`), as the neck angle of a real
violin, because a body parallel to the strings does not read as a violin from the side. The neck
and the board have the depth of a real neck at the scale of the model (`NECK_RINGS`,
`FINGERBOARD`, `NECK_LIFT`). The cello and the contrabass keep a lower board, so that the left paw
of the hippo stays out of it. The chin rest is at the left of the tailpiece (`CHIN_REST`,
`chinRestCup()`), because a violinist rests the left side of the jaw on it. The shoulder rest is a
bent bar under the back of the lower bout (`SHOULDER_REST`), with its high end on the side of the E
string. The strings of the violin and the viola have a triangle section (`STRING_SECTION`), because
they are thinner than a pixel in most shots. The body comes from a smooth curve through the points of the
outline (`VIOLIN_OUTLINE`, `BASS_OUTLINE`, `smoothHalf()`, `TOP_LEVELS`), and it stays inside the
straight outline of the older model, so the paws of the hippo do not go deeper into the
contrabass.

**Piano** (`models/instruments/piano.ts`). A concert grand: 88 separate keys, a lyre, and three
brass pedals in the sizes of a real grand piano (`PIANO_PEDALS`). The lift raises the case, the
keys, the lid, and the bar of the lyre, and the pedals stay on the floor. Each key turns down with
its notes (`PIANO.keyDip`), and the damper pedal goes down under the right foot (5.3). The case
(`CASE_PLAN`), the inside (`PIANO_INSIDE`), the front (`PIANO_FRONT`), the lid (`PIANO_LID`), and
the legs (`PIANO_LEGS`) follow a real grand. The sheet music lies in a frame of the desk.

**Harp** (`models/instruments/harp.ts`). A concert pedal harp in the varnished maple of
`harpFrame`, with gilded parts, as a natural Lyon & Healy Style 23
(`docs/reference/harp-technique.md`).

- **Frame.** The crown and the neck near it stand lower than on a concert harp (`COLUMN`,
  `HARP.column`, `NECK`), because the long muzzle of the deer reaches over the neck near the crown.
  The top of the soundbox is narrow (`SOUNDBOX`), because it stands at the right side of the chest
  of the player.
- **Pedals.** Seven pedals in a fan at the end of the player (`HARP_PEDALS`). Each pedal is one
  part, so that a pose can move it into its notch (`harpPedalEnds()`, `harpPedalFoot()`), and the
  scene turns each pedal around its root (`PedalTurn`, `applyPedals()` of
  `packages/render/src/player.ts`), as it turns the piano keys.
- **Strings.** One string for each natural note from C1 to G7 (`HARP.strings`), so that the colors
  of a real harp fall on the correct notes: the C strings red and the F strings dark blue. The bass
  wires are silver, because a bronze wire reads as one red area beside the red C strings. Each
  string is one part, so that the clearance probes do not read the strings as a part of the frame.
  The strings fill the frame, as on a concert harp (`STRINGS.ends`).
- **Pluck points.** `harpStringPosition()` gives the pluck point of the string of the key: the
  share `PLUCK.share` of the string from the soundboard, as harpists pluck at one third to two
  fifths of the string (harp 7.3).
- **Swing.** A plucked string swings (5.3), and the scene draws it as a camera with a long shutter
  sees it: the envelope of the swing, as a translucent band (`packages/render/src/harp-strings.ts`),
  because a sampled swing flickers at each frame rate. The swing of a loudest pluck
  (`STRINGS.swing`) follows an ellipse across the string (`STRINGS.swingTilt`, `swingCross`), as a
  measure of real plucks gives (harp 5). Each band is a strip of `BAND_SEGMENTS` segments that the
  vertex shader turns to the camera, and each pixel takes the share of the time in which the wire
  covers it. While a band shows, the part of its string closes onto its line (`applyStrings()` of
  `packages/render/src/player.ts`).
- **Look of the swing.** `STRING_SWING.strength` scales the real swing, because a swing of a few
  millimeters does not show in a stage shot. `STRING_SWING.density` scales the coverage, and
  `STRING_SWING.opacity` caps the opacity of a pixel, so that a group of plucked bass strings does
  not fill one solid area. All three are look paths (`LOOK_ROOTS`).
- **Cost.** The bands are one draw for each harp player, with alpha blend and no depth write, so
  the depth passes and the shadow map skip them. A still harp draws no band. The bands are not in
  the triangle budget of the harp (`INSTRUMENT_BUDGETS`), because they are no part of the model.

**Percussion** (`models/instruments/percussion.ts`). Each instrument follows a real concert
instrument (`docs/reference/percussion-technique.md` 10): the timpani of `orchestra-latest.png`
and a Ludwig Grand Symphonic timpano (`KETTLE`), drums of one builder (`addDrum()`,
`BASS_DRUM_LOOK`, `SNARE_DRUM_LOOK`), cymbals with lathe rings (`CYMBAL_RINGS`), a xylophone with
a tube under each bar (`XYLOPHONE`, `XYLOPHONE_FRAME`), and a mallet look for each mallet
(`MalletLook`). Each hoop rises a little over its head, so that a stick at the head does not touch
it. A padded trap table stands in front of the player, with a stand for the triangle at its left
(`TRAP_TABLE`), and the post of the stand stays clear of the left arm (`TRAP_TABLE.post`). The
tambourine, the triangle, and the beater each have a copy on the table and a copy in a paw
(`TABLE_PLACES`, `PieceCopies`), and the scene moves the corners of the copy that the pose does not
show to one point. The timpani mallets have thick shafts of a warm maple (`TIMPANI.shaft`,
`malletShaft`), because thin pale shafts read as sticks in the large stump paws of the elephant.

**Winds** (`models/instruments/woodwinds.ts`, `brass.ts`). Each wind follows the parts of a real
orchestral instrument (`docs/reference/wind-technique.md` 6). A bent brass tube is one smooth
solid along its path (`tubeAlong()` and `rounded()` of `tubing.ts`), so it shows no seam at a
bend. The mouthpieces, the ferrules, the valve caps, the levers, and the garland of the tuba are
nickel silver.

- **Bassoon.** The bocal ends in a straight part that comes into the mouth from the front left
  (`BOCAL_END`), because a short straight part reads as a wire that ends at the teeth. The reed
  lies near the long joint (`BASSOON_REED`), and the beaver turns the left side of the bassoon
  forward (`BEAVER_PLAY_TURN`), so that the long joint passes in front of the eye.
- **Trumpet** (`TRUMPET`). The bell lies above the lead pipe, as on a real trumpet.
- **Trombone.** The bell section has a short tuning slide that ends beside the cheek
  (`TROMBONE_BACK`), so that it stays out of the big head of the panda.
- **Horn** (`HORN`, `HORN_FLARE`). A double horn with a wide throat of the bell. `HORN_PLANE` puts
  the coil in front of the right side of the chest, because a straight lead pipe from the lips to
  a coil at the belly looks like a drinking straw, and the throat of a real horn takes the right
  hand. The space of the layout keeps the older horn, so that no seat moves.
- **Tuba.** A top-action tuba. Above the grip of the left paw, the bell leans out to the left
  (`TUBA_BELL_LEAN`), so that its rim stays off the face of the rhino. The bell flares fast near the
  rim (`TUBA_FLARE`, `TUBA_GARLAND`), and the long slide of the first valve crosses the front
  (`TUBA_LONG_SLIDE`), because a straight cone and short slides read as a funnel or a large
  saxophone. The lead pipe goes down in front of the chin, so that no part of it goes into the face.

### Instrument data

`buildInstrument(id)` gives an `InstrumentModel` as pure data, with no scene-graph object (7.1).

```typescript
interface InstrumentModel {
  id: InstrumentId;
  /** The parent of the `instrument` bone: `chest` or `root` (4.7). */
  parent: 'chest' | 'root';
  /** The rigid pieces. The main piece is first. */
  pieces: readonly InstrumentPiece[];
  /** The palms, the mouth, and the chin, as points on the pieces. `null` if not used. */
  grips: InstrumentGrips;
  /** The points and lines that the arms and the mallets aim at. */
  targets: readonly PlayTarget[];
  /** The size of the box around the main piece, in meters. */
  size: Vec3;
}

interface InstrumentPiece {
  /** One bone of 4.7: `instrument`, `slide`, `bow`, `malletL`, `malletR`, or `baton`. */
  bone: InstrumentBone;
  /** Corner lists with a color and a finish, in the piece axes, in meters. */
  parts: readonly InstrumentPart[];
  /** The place of the piece in the bind pose: an anchor, an offset in `H` and in meters. */
  hold: PieceHold;
  /** The corners of a simple box model for the layout, in place of the parts. */
  footprint?: readonly number[];
}
```

- Each piece is rigid and follows one bone. The origin of the piece axes is the bind position of
  its bone, so a mallet turns around the palm and a bow around its grip.
- `holdInstrument(model, body)` places the pieces on the points of one body, and
  `attachInstrument()` adds them to the mesh of the player.
- `pianoKeyPosition()`, `xylophoneBarPosition()`, and `harpStringPosition()` give the point of
  each key, because a pitch is not linear along the evenly spaced keys, bars, and strings.
- The trombone slide and the damper pedal move along a line, which a bone rotation cannot do, so
  the pose moves the `slide` bone (`AnimalPose.slideOffset`, 5.1).
- The piano keys are parts of the `instrument` piece, in MIDI order. A bone for each key adds 88
  bones, so the scene turns the keys in the positions of the mesh (`applyKeys()` of
  `packages/render/src/player.ts`). Each pianist has positions of its own and shares the other
  attributes.

## 4.7 Rig

Each player has one skeleton with the bones of `BONE_NAMES` (`models/rig.ts`). Each skeleton has
all bones, so a bone has the same index in each player. A bone with no part, such as the trunk of
a rabbit, moves nothing.

```typescript
type BoneName =
  | 'root' | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  /** Opens for the choir. */
  | 'jaw'
  /** Scale on Y for blinks, or turn the lids of a body with lids. */
  | 'eyeL' | 'eyeR' | 'earL' | 'earR'
  /** Only if the species has a tail. */
  | 'tail1' | 'tail2'
  /** Children of `head` that move nothing: no body has a trunk bone, and the trunk of the
   * elephant follows `head` and `neck` (4.4). */
  | 'trunk1' | 'trunk2' | 'trunk3'
  | 'shoulderL' | 'upperArmL' | 'forearmL' | 'handL' | 'fingersL'
  | 'shoulderR' | 'upperArmR' | 'forearmR' | 'handR' | 'fingersR'
  | 'thighL' | 'shinL' | 'footL' | 'thighR' | 'shinR' | 'footR'
  /** Parent: `chest` for the violin, the viola, and the winds, `root` for floor instruments. */
  | 'instrument'
  /** Children of `handR` or `handL`, as the instrument needs. */
  | 'bow' | 'malletL' | 'malletR' | 'baton'
  /** Child of `instrument`, for the trombone slide and the damper pedal. */
  | 'slide';
```

- **Body bones.** A body has a skeleton of its own: the 30 body bones, two
  eye bones for the bead eyes (for the lids of a body with the eyes of its mesh), and the
  optional bones (`OPTIONAL_BODY_BONES`): a tail tip (`tail_tip`), the jaw of a beak (`jaw`),
  the arm segments and helpers (`ARM_SEGMENT_BONES`), and the digits of a hand rig
  (`DIGIT_BONES`). The optional bones come after the other bones, so
  that a new one keeps each other index. The scene gives the mesh the body bones and the bones
  of the player, and `poseBodyBones()` writes their matrices from the pose of the player.
- **Arm segments.** `poseArm()` writes each segment from the turns of its arm, around the joint at
  the start of its part. The readers of the bind mesh read the upper arm or the forearm of the
  player for them (`BODY_FOLLOWS`).
- **Digits and thumbs.** Each digit of a hand rig takes the turn of the fingers and its own bend
  around the curl axis of its paw. Each thumb of a fist takes the turn of the paw and its own bend
  about its close axis. With no bend, a digit moves as the fingers and a thumb as the paw. The
  readers of the bind mesh read the fingers or the paw of the player for them.
- **Jaw.** The `jaw` of a body is a child of `head` at the hinge of the beak, and the choir
  pose opens it (5.3). A body with no jaw keeps the `jaw` of the player with no vertex on it.
- **Arms.** Analytic two-bone IK (upper arm and forearm). `poseAt()` calculates the hand targets
  on the instrument: the bow frog, the fingerboard position of the pitch, the keys, and the
  mallet heads. `fingersL` and `fingersR` curl as one block.
- **Legs.** The legs keep a seated or a standing pose. The right leg of a pianist on the damper
  pedal and the legs of a side move of the hips turn (5.3), and the feet stay on the floor. The
  idle motion moves only the spine, the head, the ears, the eyes, and the tail.
- **Torso.** A rotation of `chest` moves the shoulders, the arms, and a violin together.
- **Bind mesh.** The readers of the bind mesh read the main bone of each corner: the
  footprints, the chair clearance, the silhouettes, and the budgets. `posedCorner()` of
  `pose/test-skin.ts` poses a corner in the tests as the GPU does.
- **Bind pose.** No bone has a rotation. The body sits on its seat or stands, and the arms hang
  down beside the body. The instrument is in its playing place on its bone, and the bow lies in
  the hanging right paw.
