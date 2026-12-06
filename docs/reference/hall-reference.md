# Concert hall reference: the forms of a real hall for an orchestra

This file is the target of the concert hall venue of the app (`HALL` of
`packages/render/src/hall/hall.ts`, design 4.5). It gives the forms, the sizes, and the materials of the
great shoebox halls, with a source for each fact. The art direction of the app stays warm and soft:
the target is the real form and the real proportions. Photo textures are out of scope.

**Upkeep.** This file is current. A change of the form of the hall updates section 4 "Use in the
app" and each fact that it finds wrong, in the same commit. Each new fact gets its source.

**Source marks.** Each fact names its source by a number of section 5. "(photos)" marks a fact that
the photos of section 6 show in each hall that they show. "(derived)" marks a rule that this file
makes from the facts of its sources.

## 1. The room

- The great halls for an orchestra are long, narrow, and high rectangles: the "shoebox" form. The
  narrow form and the many surfaces that reflect and scatter the sound give strong reflections from
  the sides. [1] [2]
- The Musikverein in Vienna is 49 m long, 19 m wide, and 18 m high. [1]
- Symphony Hall in Boston is 38.1 m long from the lower back wall to the front of the stage, 22.9 m
  wide, and 18.6 m high. [2]
- The Concertgebouw in Amsterdam is 44 m long, 28 m wide, and 17 m high. [3]
- Thus the height is about 0.6 to 0.95 of the width, and the length is about 1.6 to 2.6 of the
  width. (derived)

## 2. The stage end

- The stage fills the full width of one end of the room, from one side wall to the other. It is
  not a platform that stands free in the room. (photos)
- The stage stands about one step to one meter above the floor of the stalls. Its front edge is
  straight or curves a little, and the first row of the stalls is near it. (photos)
- The orchestra sits on low risers: each row behind is one step higher, up to the wall behind the
  stage. (photos: Berlin, Carnegie Hall)
- The floor of the stage is light wood. (photos)
- The stage walls of Symphony Hall slope inward to focus the sound. [2]
- An organ in a gilded case with towers of pipes stands above the wall behind the stage. [1] [2]
  (photos)
- In Symphony Hall and in Carnegie Hall, a large gilded frame surrounds the stage end. (photos)
- In Boston, the name of Beethoven stands over the stage. [2]

## 3. The walls, the balconies, and the ceiling

- The walls are ivory or cream with gilded ornament. The room is bright: warm white light from
  many lamps and from crystal chandeliers. (photos)
- Crystal chandeliers hang in a row along the long axis of the ceiling. (photos: Vienna, Berlin)
  Prague has one large chandelier in the middle of its dome. (photos)
- Balconies run along the side walls. In Boston they are very shallow, so that they do not trap the
  sound. [2]
- Gilded female figures (caryatids) carry the balcony of the Musikverein. Columns carry it in
  other halls. (photos)
- Tall windows stand above the balconies of the Musikverein. (photos)
- In Boston, 16 casts of Greek and Roman statues stand in niches on the upper level of three walls.
  [2]
- The ceilings are coffered, painted, and gilded. [2] (photos)
- The stalls have straight rows of seats that face the stage, with aisles. The Musikverein has red
  seats and red balcony fronts. (photos)

### The classical order

- An entablature lies on the capitals of the columns. It has three parts: the architrave, the
  frieze, and the cornice. [9]
- The architrave of a Corinthian order has two or three bands. The frieze above it can have
  ornament. [8] [9]
- A Corinthian capital has acanthus leaves and scrolls (volutes). The Corinthian columns of the
  Colosseum are about 10 times as high as they are wide. [8]
- Ornate brackets (modillions) in a row carry a deep cornice. A row of small square blocks
  (dentils) stands under a cornice. [8] [9]
- In a superposed order, each story of a building has a different order, with the lightest order
  at the top. [10]

### The organ

- The case of a pipe organ is often made to match the style of the building, and it can have
  carved ornament. Its visible front, the façade, usually holds pipes. [11]
- The pipes of the façade can be plain, polished, gilded, or painted. [11]
- The body of an organ pipe is round, conical, or rectangular. In a flue pipe, the wind goes over
  an opening and against a sharp lip. The foot and the mouth are in the lower part of the
  pipe. [12]

### The stage light

- A spotlight has a field angle: the angle at which its light falls to 10% of the light at the
  middle of its beam. The usual series has field angles of 5°, 10°, 19°, 26°, 36°, 50°, 75°, and
  90°. [4]
- The lens tube of a spotlight sets its focus, so the edge of the beam is hard or soft. [4]
- A beam shows in the air only where fine particles scatter its light to the eye. A theatre uses
  haze to make the beams visible without a veil over the stage. [5] [6]
- Stage lights hang on bars above the stage, and each one is focused in its own direction. A
  usual front light comes from about 45° to the left and to the right of the subject. [7]
- As the field angle narrows, the instrument can be used further from the stage. [4]
- (derived) The air of a concert hall is nearly clear. Its depth comes mostly from the fall of the
  light with the distance from the stage. Fine dust in the air scatters a little of the lamp
  light, so the far end of a long room has a little less contrast, and no veil lies over the
  walls, the seats, or the stage.
- (derived) The lamps of a hall hang out of sight, high in the ceiling over the audience, and only
  their beams show. `hall-target.webp` shows no lamp.
- (derived) A slot in the ceiling is a dark recess. A camera behind the lamp sees only the dark,
  and a camera in front of the lamp sees a small point of its lens.
- (derived) Haze scatters the warm light of the lamp, so a shaft adds warm light to the wall behind
  it. A dark red wall stays red under a shaft, and it does not turn gray.
- (derived) The eye sees a beam in haze only where its light is strong. A shaft looks narrower than
  the field angle of its lamp, and two neighbor shafts leave a dark gap between them.
- (derived) A beam is brightest on its axis, it widens as a cone, and it ends in a lit pool on the
  floor. The lamps of one bar stand on both sides of the middle line and aim
  inward, so the beams and the pools of the two sides are mirror images.
- (derived) The lamps of a bar are not the only light on the stage. A separate light gives the
  players a lit side and a shade side, and it sets the direction of their shadows. In a real hall
  the two sides of the front never match exactly, so this light reads as a little more light from
  one side.
- (derived) A shadow is darkest where the object touches the floor, and its edge softens with the
  distance from the contact point, because the lamp has a size. The floor close to an object also
  gets less light from the room around it, so a soft dark band stands around each contact.

## 4. Use in the app

- `docs/reference/hall-target.webp` is the art target of the hall (design 1). This file gives the
  real forms and sizes where the image does not show them. The orchestra stays on a flat floor.
- The hall is a shoebox room that scales with the stage (`hallUnit()`). It has an organ above the
  wall behind the stage, balconies on columns, tall windows, a coffered ceiling with chandeliers,
  and stalls of red seats.
- The stage fills the full width of its end of the room, from the left wall to the right wall and
  from the wall behind it to a curved front edge: an arc that bulges toward the audience, as in
  `hall-target.webp` (section 2). Its floor is boards of the tone of the stage of the layout. The
  front is a panelled skirt of warm wood under a round lip of polished wood, with a gilded bead
  under the lip and a dark plinth at the floor (derived). The lit stage spills warm light on the
  skirt, so that the panels and the bead read (`HALL_LIGHT.apronSpill`). The first row of the
  stalls stands in front of it, in steps that follow the arc. The orchestra keeps the layout of the app: the players stand on
  the stage floor, with no risers (open point).
- Cinematic mode films from inside the room, as a concert film does: each camera of a shot stands
  inside the fronts of the boxes and of the balconies, in front of the walls, and under the
  chandeliers (`hallCameraRoom()`, design 5.6). A camera outside the room saw the hall from behind
  a wall, with the wall parts see-through, and the opening crane went through a chandelier
  (derived).
- The stage is only as deep as the orchestra and the choir need: the wall behind it stands about
  1.7 m behind the back edge of the stage outline of the layout, as in `hall-target.webp`, with no
  empty floor behind the players.
- The room is deep red brown wood, ivory, and gold under an amber light, as in `hall-target.webp`,
  and the room above the stage is darker than the stage. Wood panels fill the walls between the
  pilasters, ivory gives the pilasters, the fronts, the entablature, and the attic, and gold
  marks only the edges and the ornament (derived). The stage keeps the amber of its wood, so the
  stage and the players stay the warmest part of each frame.
- The organ has many thin pipes of different lengths, and each pipe has a conical foot and a mouth
  with two lips (section 3, "The organ").
- The organ stands in a case of dark red wood with pipes of polished tin, high above the stage, as the
  crown of the room (section 2, section 3, "The organ"). The case has towers that stand out of it
  and flats between them, symmetric about the stage axis. The tops of the pipes of a tower rise to
  a peak, and the tops of the pipes of a flat fall to a valley. Gilded carving fills the space over
  the pipes, and a cornice tops each section (derived from `hall-target.webp`). The middle tower
  ends with its cornice and has no crest (derived). The carving is a classical trellis, because a
  lattice of quatrefoils read as church tracery (derived). The pipes are polished metal of a
  light warm silver (section 3, "The organ"): each pipe has a bright vertical band and darker
  edges, and a warm wash from above tints the upper part of the pipes a soft gold. The feet stay
  darker.
- On each side of the organ, a tall wall of vertical wood slats angles toward the audience like a
  shell around the stage, with a warm light from below and from above, as in
  `hall-target.webp` (section 2). The slats fill framed fields between the pilasters of two orders,
  one over the other, so that the wall reads as joinery in the order of the room (derived).
- The choir risers are wood steps: the face of each step is wood with a board line, and the tread
  is lighter, as in `hall-target.webp` and in the photos of Berlin and Carnegie Hall (section 3).
- The wood of the walls, of the organ case, and of the skirt of the stage is a deep red brown, with
  a small change of tone from one slat or board to the next, as in `hall-target.webp` (section 2).
  The slats are dense and fine, of a rich orange brown that is lighter than the case, and their
  frames are of the same wood, as the slat walls of that image. A slat wall glows in a warm light that grazes up from the lit
  floor and falls down from the ceiling, and each polished slat catches a soft band of it. The
  walls glow as amber panels, as in the target image, below the players in the rank of the light.
- The ceiling stays in a deep warm shade, and a faint warm base light keeps its coffers readable.
  The pool of each chandelier warms the coffers around it (`HALL_LIGHT.ceiling`).
- The coffered ceiling is gilded: real beams of ivory with gilded beads frame the coffers, and each
  coffer has a gold rosette, as in the photos of Vienna and Prague (section 3). A cove of ivory
  with gilded ribs on the bay grid joins the walls to the coffered field (derived). The ceiling shows in the views from the stalls.
- The chandeliers hang in a row along the long axis of the ceiling, as tiers of crystal drops and
  beads on gilded rings, as in Vienna and Berlin (section 3). They hang close under the ceiling,
  so that the top of the organ stays in view from the stalls (derived). The crystal is a warm
  champagne white in the amber light of the room, and never a cool white.
- The balconies have cream fronts with gilded rosettes and a red panel in each bay, on pillars with
  a cream shaft and a gilded base and capital (section 3).
- One Corinthian order of pilasters runs around the room on the upper level, over the balconies
  and the boxes, as the lightest order of a superposed order (section 3, "The classical order").
  A pilaster stands at each edge of a bay, also on the slat walls, and it has a fluted shaft and a
  gilded capital with acanthus leaves and volutes. A full entablature runs over the pilasters at
  one height around the room and over the organ: an architrave of two bands, a frieze with a
  gilded scroll, and a cornice with dentils and modillions. In Boston, the name of Beethoven stands
  over the stage [2], so the frieze holds the names of composers in gilded capitals, with
  Beethoven nearest to the stage (derived). The shaft of a pilaster is about 8
  times as high as it is wide, a little more slender than a Corinthian column, because a pilaster
  stands flat on its wall (derived).
- Beside the stage, each side wall has separate boxes on three levels, as in `hall-target.webp`
  (section 2). A box has a front of ivory that curves and swells as a bowl, with a rail of wood,
  thin gilded beads, and a carved gilded cartouche at the middle, as the fronts of the boxes in
  that image. An ivory pilaster with a gilded capital stands between two boxes, a lintel with a
  keystone spans each opening, and red drapes are tied back at its sides. Inside, a dark ceiling
  and a panelled back wall with a small lamp show (derived).
- A red curtain hangs behind each box, and at each side of each tall window, as in
  `hall-target.webp` (section 2).
- The hall uses only secular motifs of music and of classical architecture, and no church motif
  (design 4.5, "Motifs"). In the language of ornament, a lyre is the symbol of song, masks are the
  symbol of acting, and singers were crowned with laurel [13]. A lyre in a laurel wreath over the
  organ read as the emblem of a party, so no sign stands in a wreath, a ring, or a shield
  (derived).
- A rosette in a wreath or in a cartouche is a flower of round petals around a boss. A star of
  pointed rays in a ring read as a star in a halo (derived).
- A tall window has small near-square panes in a grid of glazing bars, as the windows of the
  secular buildings of the 18th and 19th century, also in its arch head. A cross of bars or a fan
  of bars in the arch made the window read as church glass (derived).
- The lamps of the walls, of the rails, and of the boxes are brass sconces with shades of frosted
  glass, as in `hall-target.webp` (section 2). The open top of a shade throws a scallop of warm
  light up the wall, and its foot throws a shorter one down (derived).
- A niche stands above the upper balcony, in each bay that has no window, in the place of the casts
  of Boston (section 3). It holds a classical urn of marble with gilded bands on a pedestal,
  because a figure of a few boxes looked crude at the distances of the app (derived).
- Next target (from section 3): caryatids under the balcony.
- The lamps of the beams stand in the ceiling over the audience, each in a narrow dark slot in the
  middle of a coffer of one row, in mirror pairs about the middle line (section 3 "The stage
  light"). Only a small, dim, warm point of the lens shows in a slot, and only to a camera in front
  of the lamp. No fixture shows.
- Each seat has an arm rest of wood at its sides, as the seats of a concert hall have
  (photos). Each backrest is red velvet with a rounded top in a thin frame of wood and gilt, as
  the seats of `hall-target.webp` (derived).
- The gilding shines as metal, with a highlight that moves as the viewer moves, and a small glint
  of the chandeliers on the carved parts (derived). The seats are of velvet, which is brighter at its edges, where the pile is seen at a flat angle (derived).
- The seats stay empty, and the house is the darkest part of the room. The red cloth takes a soft
  warm fall of the light, and a faint warm edge lies near the outline of each backrest, red on its
  rear, so that the rows read as rich red velvet and never as black slabs, as the red seats of
  `hall-target.webp`. The rows nearest to the camera fall into a deep warm shade (derived).
- The corners of the hall are soft dark: where a wall meets the floor, under a balcony, in a box,
  and between the rows of seats. A real room has less light in each corner, because the light
  reaches a corner only from one side (derived).
- The boards of the stage are polished. They show a soft reflection of the players, the stands, and
  the light, and each foot and each chair leg has a soft dark contact shadow, as in
  `hall-target.webp` (section 2).
- The wall behind the stage and the case of the organ take a warm wash of the lamps
  (`HALL_LIGHT.endWash`), so that the stage end glows behind the players.
- The light has a rank, as in `hall-target.webp`: the players, then the stage floor, then the organ
  and the stage end wall, then the walls near the stage. The upper level and the ceiling keep a
  warm glow, and the lamps of the rows wash the wall around them (`HALL_LIGHT.lampWash`), so the
  upper order and the box fronts read. A warm wash of the sconces and of the stage lights the box
  fronts, so that they read as warm ivory with gold that catches the light, as in
  `hall-target.webp` (`HALL_LIGHT.boxWash`). The house falls into a deep warm shade. The room is a warm amber everywhere, no
  surface is gray, and no part is an empty black box (section 2).
- The shadows of the hall are a deep warm brown and burgundy, and never gray or pale beige. The
  final pass adds a warm tint to the dark parts of the image (`HALL_AIR`).
- The image has deep blacks with a filmic toe, so that the dark upper hall and the house are a deep
  rich shade. The final pass of the hall lowers the dark parts and leaves the lit parts and the
  white fur as they are (`HALL_AIR.toe`). The darkest part of the image is a deep warm brown and
  never pure black: a soft floor lifts it (`HALL_AIR.black`), as in `hall-target.webp`, where even
  the house is a rich red brown. Only the letterbox bars are black.
- The air of the hall holds a thin haze (`HALL_AIR`, section 3 "The stage light"). It starts
  behind the subject of the camera and fades in above the heads of the players
  (`HALL_AIR.hazeHeight`), so the upper wall, the organ, the far boxes, and the back of the room
  get a little lift of the darks and a warm cast, and they stay crisp. The stage, the players, and
  the stalls stay clear. A long view down the room gets no thicker veil than the wall behind the
  stage (`HALL_AIR.hazeReach`). The bloom keeps only a small diffusion.
- The haze in the beams fades out near the stage floor, so that the stage and the players show
  clear, as in section 2 and in source 6. The beams show in the air above the heads.
- The visible beams come from lamps, as in section 3 "The stage light". Each lamp gives one soft
  cone with a source at its top (`LAMP_RIG` of `models/beam.ts`). The lamps stand in mirror pairs
  about the middle line, with one lamp on the line, and each pair aims inward at mirror feet, as the
  front lights of a hall stand on both sides of the front (source 7). Thus the left half and the
  right half of the beams look the same, and the two outer beams read equally. The key light keeps
  its place at the front left, so the beams and the pools follow the middle line, and the shadows
  and the lit and shade sides of the bodies follow the key light (derived). The field angle of a
  cone is 11°, as a lamp far from the stage has (source 4). A beam is faint where it leaves its
  slot, and it fills out as it nears the stage, as the soft shafts of `hall-target.webp` do. It
  looks narrower than the field angle of its lamp, so two shafts keep a dark gap between them. It
  has the warm color of the lamps, so the dark wood behind it keeps its red brown. It is a whisper
  of light: it shows against the dark upper volume of the room, and it lays no veil over a wall
  behind it. It is brightest on its axis, and its edges are soft. It ends in a lit pool on the
  stage, which has the shadows of the objects in it.

## 5. Sources

1. Musikverein. Wikipedia. https://en.wikipedia.org/wiki/Musikverein
2. Symphony Hall, Boston. Wikipedia. https://en.wikipedia.org/wiki/Symphony_Hall,_Boston
3. Concertgebouw, Amsterdam. Wikipedia. https://en.wikipedia.org/wiki/Concertgebouw,_Amsterdam
4. Ellipsoidal reflector spotlight. Wikipedia.
   https://en.wikipedia.org/wiki/Ellipsoidal_reflector_spotlight
5. Haze machine. Wikipedia. https://en.wikipedia.org/wiki/Haze_machine
6. Tyndall effect. Wikipedia. https://en.wikipedia.org/wiki/Tyndall_effect
7. Stage lighting. Wikipedia. https://en.wikipedia.org/wiki/Stage_lighting
8. Corinthian order. Wikipedia. https://en.wikipedia.org/wiki/Corinthian_order
9. Entablature. Wikipedia. https://en.wikipedia.org/wiki/Entablature
10. Classical order. Wikipedia. https://en.wikipedia.org/wiki/Classical_order
11. Pipe organ. Wikipedia. https://en.wikipedia.org/wiki/Pipe_organ
12. Organ pipe. Wikipedia. https://en.wikipedia.org/wiki/Organ_pipe
13. Franz Sales Meyer. A Handbook of Ornament, chapters "The Symbol" and "The Laurel, and the
    Olive". Internet Archive. https://archive.org/details/handbookoforname00meyeiala

## 6. Photos

The repository holds no copy of these photos. Each link opens the file page on Wikimedia Commons,
with its author and its license.

| Hall | What the photo shows | File page | Author, license |
|---|---|---|---|
| Musikverein, Vienna | The hall from the stage end to the organ, with the stalls | [Wien - Musikverein, großer Saal.JPG](https://commons.wikimedia.org/wiki/File:Wien_-_Musikverein,_gro%C3%9Fer_Saal.JPG) | C.Stadler/Bwag, CC BY-SA 4.0 |
| Musikverein, Vienna | The organ, the chandeliers, and the balconies during a concert | [Wien Musikverein innen 2010 1.jpg](https://commons.wikimedia.org/wiki/File:Wien_Musikverein_innen_2010_1.jpg) | Andreas Praefcke, CC BY 3.0 |
| Musikverein, Vienna | The full hall from a side balcony | [Wien Musikverein innen 2010 2.jpg](https://commons.wikimedia.org/wiki/File:Wien_Musikverein_innen_2010_2.jpg) | Andreas Praefcke, CC BY 3.0 |
| Musikverein, Vienna | A wide view with the caryatids and the red seats | [Musikverein Goldener Saal.jpg](https://commons.wikimedia.org/wiki/File:Musikverein_Goldener_Saal.jpg) | Hieke, CC BY-SA 3.0 |
| Symphony Hall, Boston | The stage in its gilded frame, the organ, and the balconies | [Symphony Hall Boston interior.agr.jpg](https://commons.wikimedia.org/wiki/File:Symphony_Hall_Boston_interior.agr.jpg) | ArnoldReinhold, CC BY 3.0 |
| Symphony Hall, Boston | The stage end with the orchestra, and the statues in niches | [Symphony hall boston.jpg](https://commons.wikimedia.org/wiki/File:Symphony_hall_boston.jpg) | mooogmonster, CC BY-SA 2.0 |
| Konzerthaus, Berlin | The stage across the full width, with risers, and the organ | [Konzerthaus Gendarmenmarkt Buehne (1).jpg](https://commons.wikimedia.org/wiki/File:Konzerthaus_Gendarmenmarkt_Buehne_(1).jpg) | Bautsch, Gisbert König, public domain |
| Konzerthaus, Berlin | The orchestra on the stage, from a side balcony | [Konzerthausorchester Berlin Großer Saal 2008.jpg](https://commons.wikimedia.org/wiki/File:Konzerthausorchester_Berlin_Gro%C3%9Fer_Saal_2008.jpg) | Christian Nielinger, CC BY-SA 3.0 |
| Carnegie Hall, New York | The stage with risers in its arched frame, from a balcony | [Isaac Stern Auditorium-Carnegie Hall-2.jpg](https://commons.wikimedia.org/wiki/File:Isaac_Stern_Auditorium-Carnegie_Hall-2.jpg) | Yair Haklai, CC BY-SA 4.0 |
| Rudolfinum, Prague | The coffered dome, the chandelier, and the columns | [Prague Rudolfinum Dvorak Hall G.jpg](https://commons.wikimedia.org/wiki/File:Prague_Rudolfinum_Dvorak_Hall_G.jpg) | Mojmir Churavy, CC0 |
