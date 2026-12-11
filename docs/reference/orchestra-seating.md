# Orchestra seating reference: the rows and the desks of a real orchestra

This file is the target of the seat layout of the app: `planSeating()` of `packages/core/src/seating/` (design
4.2, seating plan) and the fit of `packages/core/src/models/layout-scene.ts` (design 4.5, seat geometry). It
gives the rows, the desks, the distances, and the place of each section of a real orchestra, with
a source for each fact.

**Upkeep.** This file is current. A change of the seat layout updates section 8 "Use in the app"
and each fact that it finds wrong, in the same commit. Each new fact gets its source.

**Source marks.** Each fact names its source by a number of section 9. "(photo)" marks a fact that
the photo of section 10 shows. "(secondary)" marks a fact that another source quotes, because the
owner of the fact did not open. "(derived)" marks a value that this file calculates from the values
of its sources, and the calculation follows it. "(estimate)" marks a value that no source gives,
with the way that this file got it. A fact with no mark comes from the text of the source.

## Terms

- **Section.** All players of one string instrument: the first violins, the second violins, the
  violas, the cellos, or the double basses.
- **Desk.** Two players of a section who share one music stand [11] [13].
- **Outside player.** The player of a desk who is nearer to the audience. The principal of a
  section is the outside player of the first desk [11].
- **Part.** One line of the score. One section can play more than one part (divisi).
- **Row.** One arc of chairs around the podium. Row 1 is the arc nearest to the podium.
- **Leader.** The first player of the first violins: the concertmaster (in the UK, the leader)
  [11] [12]. Quantz calls this player the "Anführer" [1].
- **Continuo.** The bass line of a baroque score. A keyboard (harpsichord or organ) plays the
  chords, and a cello and a double bass play the bass line [18].

## 1. The string sections and the desks

- The first violins, the second violins, the violas, and the cellos sit in desks of two players
  [11]. The strings usually share one stand for each pair. Thus a section of an odd size is rare,
  except in a chamber orchestra [13].
- Film sessions often use 16, 14, 12, 10, and 8 players, or 14, 12, 10, 10, and 8 players (first
  violins to double basses). A chamber orchestra can use 6, 5, 4, 3, and 1 [13]. Wagner asks for
  16, 16, 12, 12, and 8 in *Die Walküre* [11].
- Quantz (1752) gives these proportions. A harpsichord plays in each group [1].

  | Violins | Violas | Cellos | Double basses | Other |
  |---|---|---|---|---|
  | 4 | 1 | 1 | 1 | |
  | 6 | 1 | 1 | 1 | 1 bassoon |
  | 8 | 2 | 2 | 2 | 2 oboes, 2 flutes, 2 bassoons |
  | 10 | 2 | 3 | 2 | 2 oboes, 2 flutes, 2 bassoons |
  | 12 | 3 | 4 | 2 | 4 oboes, 4 flutes, 3 bassoons |

- The principal of each section sits at the front of the section, nearest to the conductor, in the
  row that is nearest to the audience [11]. The concertmaster sits at the left of the conductor,
  nearest to the audience, in the first chair [12].
- The double basses usually sit in an arc behind the cellos, standing or on high stools. Two
  players usually share a stand. A small bass section uses one row. A larger one uses two rows,
  the second behind the first [11].
- Quantz gives a rule for an opera pit with room for four persons side by side. There the second
  violins sit "zu zweenen und zweenen hinter einander" (two by two, one pair behind the other)
  [1]. Thus the desks of a section stack from the front to the back.
- In a student symphony orchestra, the strings sit in about four curved rows around the podium.
  The violins fill the left of the conductor, and the cellos sit at the right. The double basses
  sit behind the cellos along the right side. The woodwinds sit in straight rows behind the
  strings (photo).
- No seating plan is the best for all halls. The plan depends on the sound, on the technique of
  the players, and on the shape and the size of the floor. Conductors change it from hall to hall
  [9].

## 2. The shape: arcs around the podium

- The first violins, the second violins, the violas, and the cellos sit clockwise around the
  conductor, in this order [11]. Thus each section fills one wedge of the arcs (derived).
- The stage lifts of the Concert Hall of the Sydney Opera House make "a stepped semi-circular
  arrangement" for an orchestra. Most lifts rise to 0.8 m in steps of 0.2 m [8].
- The arc set of the seated band and orchestra risers of Wenger has four rows of decks around a
  free floor. Its plan is 45 ft 3 in (13.8 m) wide and 22 ft 8 in (6.9 m) deep [4]. The ends of
  the rows reach the front line of the plan, so the arcs span about 180° (derived from the
  drawing).
- In the opera pit of Quantz, the violins and the violas form "einen engen länglichten Kreis"
  (a narrow oblong circle) from the leader. Thus all of them see and hear the leader. The
  closer the instruments are together, the better the effect [1].
- The loud instruments usually sit at the back of the stage, at the largest distance from the
  conductor and from the audience [20].

## 3. Distances and areas

- **Row spacing.** A typical band rehearsal room puts the rows 48 in to 60 in (1.22 m to 1.52 m)
  apart, chair to chair. The music stand stands 18 in (0.46 m) in front of the chair [2].
- **Riser rows.** The seated riser sets of Wenger use decks of 4 ft by 8 ft. Each row is one deck
  deep, 4 ft (1.22 m), and 8 in higher than the row in front [4].
- **Chair spacing.** Chairs stand 30 in to 36 in (0.76 m to 0.91 m) apart in a row, by the
  instrument [2]. The riser sets count their seats with a chair spacing of 32 in (0.81 m) [4].
- **Desk width.** One desk of two players takes 1.5 m to 1.8 m of the row (derived: two chairs of
  0.76 m to 0.91 m).
- **Area of a player.** Barron gives a net area for each player (secondary [6]): a violin or a
  viola 1.25 m², a cello 1.5 m², and a double bass 1.8 m². A row step of 1.25 m and a desk of
  1.6 m give 1.0 m² for each player. A row step of 1.5 m gives 1.2 m² (derived).
- **Area of the whole orchestra.** An orchestra on a stage needs 20 sq ft to 30 sq ft (1.9 m² to
  2.8 m²) for each person [2] [3]. This value counts the space of the players only, and Wenger
  adapts it from Howard, Boner, Holden, and Wetherill [2]. An older design guide gives 16 sq ft to
  20 sq ft (1.5 m² to 1.9 m²) for each musician. It gives 2,000 sq ft to 2,400 sq ft for a
  symphony orchestra of 80 to 125 musicians [5]. A pit needs more than 18 sq ft (1.7 m²) for each
  musician [3].
- **Stage size.** A large stage for a full orchestra is at most 18 m wide and 12 m deep (secondary
  [6]). A typical stage is about 12 m deep, and an orchestra can be 16 m wide [7]. The stage of the
  Sydney Concert Hall is 12.30 m deep on its center line and 14.50 m wide at the front [8].
- **Podium.** The two conductor's podiums of one venue are 2 ft 6 in and 3 ft (0.76 m and 0.91 m)
  square, and 8 in high [10].
- **Podium to the first desk.** No opened source gives this distance. The first desks stand
  directly beside the podium, and the nearest violinist sits about 1.5 podium widths from the
  conductor (photo). Thus the first-desk players sit about 1.2 m to 2 m from the conductor
  (estimate from the photo and the podium size). Four desks of 1.7 m need 6.8 m of arc. An arc
  of 170° has this length at a radius of 2.3 m (derived).

## 4. Several parts of one section, and the soloist

- **Divisi.** When a section plays two parts, the outside player of each desk takes the upper part
  and the inside player the lower part. A section can also divide by alternate desks. Del Mar
  prefers this way for a divisi in three (secondary [11]).
- **Layers of parts.** In a small chamber group with four violins, Quantz puts the violins in one
  row along the harpsichord and the viola behind them. With six or eight violins, the second
  violins stand behind the first violins and the violas behind the second violins. Thus the
  middle parts do not stand out in front of the main part [1].
- **The Vivaldi concertos.** The Op. 8 concertos hold *The Four Seasons*. Their first edition
  (Le Cène, Amsterdam, 1725) has the parts Violino Principale, Violino Primo, Violino Secondo,
  Viola, and two continuo books [19]. Thus a performance has one solo violin and two sections of
  ripieno violins (derived).
- **The soloist.** A concert hall has a soloist position next to the conductor [20]. In a violin
  concerto, a guest soloist usually plays the solo part [12]. In the hall plan of Quantz, a solo
  flute and the singers stand at the tip of the harpsichord, in front of the first violins. They
  can also stand at the left of the keyboard. There the audience hears them [1]. In a small
  chamber group, the soloists stand in front of the harpsichord, so that they see the
  accompanists from the side [1].
- **The leader as the director.** A baroque orchestra can play with no conductor. One of the
  players of Tafelmusik, often the first violinist, directs its baroque programs. Its larger
  classical and romantic programs use a conductor [18].

## 5. The continuo group in a baroque orchestra

- **A concert in a hall (Quantz §14).** The tip of the harpsichord points to the listeners. The
  first violinists stand in one row near the harpsichord, so that no player turns the back to the
  listeners. The leader stands at the right hand of the keyboard player. The keyboard player has
  the two bass instruments that play with the keyboard (the cello and the double bass) at the two
  sides. The second violins stand behind the first violins, and the violas behind the second
  violins. The oboes stand in the row of the violas, beside them. The horns and the other bass
  instruments stand behind this row [1].
- **An opera pit (Quantz §13).** The first harpsichord stands in the middle, with its wide end
  toward the audience, so that its player sees the singers. The cello sits at the right of the
  player and the double bass at the left. The leader sits beside the harpsichord, at its right, a
  little forward and higher. A second harpsichord can have a few more cellos beside it [1].
- **A small chamber group (Quantz §15).** The harpsichord stands near the wall at the left of its
  player, with room for the accompanists between it and the wall. The bass instruments stay out of
  this space [1].
- **Modern period orchestras.** No opened source gives the seating plan of a modern period
  orchestra. A modern period orchestra often plays with the first violinist as the director [18].

This plan from above shows the concert in a hall of Quantz §14. The listeners are at the bottom,
and the keyboard player (K) faces them over the case. Quantz gives no side for the cello and the
double bass in a hall. Thus the plan uses the sides of the opera pit (§13).

```text
                              back of the room
            horns and the other bass instruments (behind the violas)
        violas  .  .  .  .  .  .  .  .  .  .  .  .  oboes
        2nd violins  .  .  .  .  .  .  .  .  .
        1st violins (one row)  .  .  .  .  L   Vc  K  Cb
                                                \     /
                                                 \   /   harpsichord case
                                                  \ /
                                            tip of the case
                    flutes or singers (solos) at the tip, or at the left
   ─────────────────────────────────── listeners ───────────────────────────────────
   L = leader, at the right hand of K    Vc = cello    Cb = double bass
```

## 6. American and German seating

- **American seating.** From left to right, the first violins, the second violins, the violas, and
  the cellos sit clockwise around the conductor. The double basses sit behind the cellos at the
  right [11] [21]. This is the most common plan of the 21st century [11].
- **A variant with layers.** The Bournemouth Symphony Orchestra seats the first violins at the
  front left of the conductor. The second violins sit at the left, directly behind the first
  violins. The cellos sit at the front right, and the violas between the cellos and the second
  violins. The double basses sit behind the cellos at the far right [15].
- **Violas outside.** A conductor can put the violas at the outside right, at the place of the
  cellos [17]. Another plan has the first violins, the cellos, the violas, and the second violins
  from left to right. A third plan has the first violins, the second violins, the cellos, and the
  violas [21].
- **German seating.** The second violins sit opposite the first violins. The cellos sit beside
  the first violins, the violas usually beside the second violins, and the double basses behind
  the first violins (secondary [14]). The Singapore Symphony Orchestra gives the order first
  violins, cellos, violas, second violins, with the basses behind the cellos [16]. The Vienna
  Philharmonic, the Vienna Symphony, the Bamberg Symphony, and the Gewandhaus Orchestra play in
  German seating [14].
- **A Berlin variant.** Under Furtwängler, the Berlin Philharmonic sat in the order first violins,
  second violins, cellos, violas, with the basses behind the violas [16].
- **History.** In the 19th century, the first and the second violins usually sat on opposite sides
  [11]. Stokowski moved the second violins beside the first violins: the "Stokowski Shift" [17].
  In an opera pit, the cellos and the double basses can sit in the middle. The violins and the
  violas then sit at the left [11].

## 7. A derived row plan

No opened source gives the desks of each row for each section size. This plan calculates them
from the values of sections 2 and 3 (derived):

- The arcs span θ = 170° (2.97 rad). Row k has the radius r = 2.4 m + 1.2 m × (k − 1).
- One desk takes w = 1.8 m of the arc. Thus row k holds about θ × r / w desks.
- Each section is one wedge. The wedge of a section has a share of the arc that is equal to its
  share of the desks. The first desk of each section sits in row 1.

| Row | Radius | Desks that fit | 1st violins | 2nd violins | Violas | Cellos |
|---|---|---|---|---|---|---|
| 1 | 2.4 m | 4 | 1 | 1 | 1 | 1 |
| 2 | 3.6 m | 6 | 2 | 2 | 1 | 1 |
| 3 | 4.8 m | 8 | 2 | 2 | 2 | 1 |
| 4 | 6.0 m | 10 | 3 | 2 | 2 | 2 |
| All | | 28 | 8 | 7 | 6 | 5 |

| Strings (1st, 2nd, violas, cellos) | Desks | Rows | Desks of each row, from row 1 |
|---|---|---|---|
| 4, 4, 2, 2 (a Vivaldi group) | 2, 2, 1, 1 | 2 | violins 1, 1. Violas and cellos 1 |
| 6, 6, 4, 4 | 3, 3, 2, 2 | 2 | violins 1, 2. Violas and cellos 1, 1 |
| 10, 10, 6, 6 | 5, 5, 3, 3 | 3 | violins 1, 2, 2. Violas and cellos 1, 1, 1 |
| 16, 14, 12, 10 | 8, 7, 6, 5 | 4 | the first table |

- The double basses add one row behind the cellos for up to about four players, and two rows for
  eight players [11].
- The strings of a full orchestra then reach about 6.5 m from the podium. A stage of 12 m depth
  [6] [7] [8] keeps about 5.5 m behind them for the winds, the brass, and the percussion
  (derived).
- One front arc with the first desk of each of nine string parts holds 18 players. The app gives
  each seat 0.95 m of arc and spans 160°. That arc then needs a radius of about 6.1 m (derived:
  18 × 0.95 m / 2.79 rad).

The diagram shows the plan of the first table from above: 16, 14, 12, 10, and 8 players in
American seating. Each row is an arc at the radius of the table.

```text
                        back of the stage: winds, brass, and percussion
                                   ........22.........
                             ..22...                 ..aa...
                         .....                             .....
                     ....                                       ....
                   11.           ..........22...........           aa.             BB
                ....         .22..                     .aa..         ....      BB
               ..         ....                             ....         ..
             ..        ...             ...........             ...        ..           BB
           11.      11..         ....22.         22.....         .aa       cc.     BB
          ..       ...        ....                     ....        ...       ..
         ..       ..       11..                           .aa.       ..       ..          BB
        ..       ..       ..         22..........aa.         ..       ..       ..    BB
       ..       ..      ...       ....             ....       ...      ..       ..
       .       ..      ..       ...                   ...       ..      ..       .
      11      11     11.       ..                       ..       cc     cc.     cc.    BB
      .       .       .      11.                         cc       .       .       .
      4       3       2       1            [P]            1       2       3       4
                                    S
  ──────────────────────────── front of the stage, audience ────────────────────────────
  11 = one desk of 1st violins (2 players)   22 = 2nd violins   aa = violas   cc = cellos
  BB = one double bass   [P] = podium   S = soloist   4 3 2 1 = the rows   . = row arc
```

## 8. Use in the app

`planSeating()` of `packages/core/src/seating/` applies these facts (design 4.2, seating plan):

- Each string section fills one wedge of concentric arcs around the podium (sections 2 and 7). The
  violins sit left of the podium, and the violas and the cellos sit right of it. The rows span at
  most 160° (`ROW_GEOMETRY.halfSpan`), a little less than the 170° to 180° of the sources, so that
  the players at the ends still turn a little to the audience.
- Desk row 0 holds only the first desk of each section (sections 1 and 3). Its radius starts at
  2.4 m (`ROW_GEOMETRY.firstRowRadius`) and grows until its seats fit.
- The other desks of each section stack outward in its wedge, in the fewest rows that hold them
  (`deskRowsOfSide()`, section 7).
- The row step is at least 1.2 m (`ROW_GEOMETRY.rowStep`), the low end of section 3. A seated
  animal takes at least 0.95 m of its arc, so a desk takes about 1.9 m, a little more than the
  1.5 m to 1.8 m of section 3.
- When a row spreads to the side edges of the stage, two neighbors stay at most 1.3 m apart
  (`SPREAD_LIMITS.maxArc`). That is more than the chair spacing of section 3, but a limit of
  1.2 m blocks more players from the conductor.
- The first half of the violin parts, rounded up, form the first violins, and the other violin
  parts form the second violins. In one wedge, the first part takes the front desks (section 4).
- A solo part stands at the front left of the podium (design 4.2). No opened source confirms the
  side (section 4).
- The continuo harpsichord stands on the center line of the first row behind the strings, with
  its tip toward the audience. The double basses stand at the two sides of its player (section 5).
  The app does not move a cello next to the keyboard player.
- With no continuo, the double basses stand in a line in the last row, as design 4.2 decides. The
  sources put them behind the cellos (section 6).
- The rows behind the strings stand on the stage floor, as design 1 decides, so the riser steps
  of sections 2 and 3 do not apply. The players behind the strings see the conductor through the
  gap of the conductor (design 4.5, seat geometry).

## 9. Sources

Each source opened on 2026-12-05.

1. J. J. Quantz, *Versuch einer Anweisung die Flöte traversiere zu spielen*, Berlin, Voß, 1752,
   chapter XVII, section 1, §13 to §16, pp. 183 to 185. Wikisource transcription of the scans.
   https://de.wikisource.org/wiki/Versuch_einer_Anweisung_die_Flöte_traversiere_zu_spielen/XVII._Hauptstück
2. Wenger Corporation, *Planning Guide for School Music Facilities*, version 3.1, p. 20 (chair and
   stand spacing) and p. 37 (performance floor area, adapted from Howard, Boner, Holden, and
   Wetherill, *Planning New or Renovated Music Facilities*).
   https://www.wengercorp.com/Construct/docs/Wenger%20Planning%20Guide.pdf
3. Wenger Corporation, *Planning Guide for Performance Spaces*, version 2.0, p. 11 (orchestra pits)
   and p. 31 (stage and pit area, after the Wenger Planning Guide of 1998, p. 37).
   https://www.wengercorp.com/Construct/docs/Performance%20Spaces%20Planning%20Guide.pdf
4. Wenger Corporation, *Seated Band/Orchestra Riser Sets*, drawing 100A309 C (2013), set 605.
   https://www.wengercorp.com/Lit/riserlayouts/Seated_Band-Orchestra_Riser_Sets/100A309_C%20Seated%20Band-Orchestra%20Riser%20Sets_full.pdf
5. *Design Guide: Music and Drama Centers*, DG 1110-3-120, January 1981, chapter 3 "The Stage".
   Copy in the UFC 4-740-08AN collection. The copy loses the dashes of the ranges.
   https://buildingcriteria2.tpub.com/ufc_4_740_08an/ufc_4_740_08an0075.htm
6. M. Barron, *Auditorium Acoustics and Architectural Design* (2009), as quoted by T. Goetze,
   linux-audio-user mailing list, "[OT] String section seating", 17 January 2016. The book did not
   open. https://lists.linuxaudio.org/hyperkitty/list/linux-audio-user@lists.linuxaudio.org/message/7IC5IGW2CHQYUVBZEMZ6GRIMOIHZKBB7
7. J. J. Dammerud, "Stage Acoustics for Symphony Orchestras: Just Black Magic? Part II",
   *Polyphonic*, Eastman School of Music, 6 September 2011.
   https://iml.esm.rochester.edu/polyphonic-archive/article/stage-acoustics-for-symphony-orchestras-just-black-magic-part-ii/index.html
8. Sydney Opera House, *Concert Hall Technical Specifications 2022*, p. 7 (stage dimensions) and
   p. 11 (stage lifts).
   https://www.sydneyoperahouse.com/sites/default/files/collaborodam_assets/concert-hall-technical-specifications-2022.pdf
9. J. Meyer, *Acoustics and the Performance of Music*, Springer, 2009, chapter 7 "Seating
   Arrangement in the Concert Hall", pp. 263 to 346. Only the preview of the chapter opened.
   https://doi.org/10.1007/978-0-387-09517-2_7
10. UNCSA Stevens Center, "Orchestra Shell Information".
    https://uncsa.edu/performances/stevens-center/rental-information/orchestra-shell-information.aspx
11. Wikipedia, "String section", revision 1385309235. The article carries an "original research"
    notice. It cites N. Del Mar, *Anatomy of the Orchestra* (1981), pp. 49ff, for the divisi.
    https://en.wikipedia.org/wiki/String_section
12. Wikipedia, "Concertmaster", revision 1385205072. https://en.wikipedia.org/wiki/Concertmaster
13. Wikipedia (German), "Orchester", the sections on the instruments and "Sitzordnung".
    https://de.wikipedia.org/wiki/Orchester
14. Wikipedia (German), "Deutsche Aufstellung" and "Amerikanische Aufstellung". Both cite
    M. Dickreiter and others, *Handbuch der Tonstudiotechnik*, vol. 1, 8th edition, de Gruyter,
    2014, p. 330 ff. https://de.wikipedia.org/wiki/Deutsche_Aufstellung
15. Bournemouth Symphony Orchestra, "Orchestra Layout: What goes where?" (2015).
    https://bsolive.com/wp-content/uploads/2019/06/Gen_OrchestraLayout-Instructions.pdf
16. Singapore Symphony Orchestra, "Seats and Sounds: Orchestral Seating and the Symphony of
    Sounds", *Bravissimo*, September 2019.
    https://www.sso.org.sg/bravissimo/seats-and-sounds-orchestral-seating-and-the-symphony-of-sounds
17. C. Lewis, "Musical Chairs: Why Orchestras Sit the Way They Do", Jacksonville Symphony,
    30 April 2017. https://www.jaxsymphony.org/?p=298340
18. Tafelmusik, "Baroque 101". https://tafelmusik.org/explore-baroque/baroque-101/
19. IMSLP, *Il cimento dell'armonia e dell'inventione*, Op. 8 (Vivaldi), the parts of the first
    edition. https://imslp.org/wiki/Il_cimento_dell'armonia_e_dell'inventione,_Op.8_(Vivaldi,_Antonio)
20. E. Kahle, "The quest for the correct balance between 'hearing oneself', 'hearing others' and
    'hearing the room' across rooms of differing volume", Forum Acusticum 2023, Turin.
    https://dael.euracoustics.org/confs/fa2023/data/articles/000563.pdf
21. ConductIT, "5.5 Considerations of Orchestral and Band Layout and String Size".
    https://conductit.eu/study-room/rehearsal/rehearsal-5/5-5-considerations-of-layout-and-size/

These sources did not open, and this file cites no text from them: D. Koury, *Orchestral
Performance Practices in the Nineteenth Century* (1986), and its review by N. Temperley (HTTP
403). N. Del Mar, *Anatomy of the Orchestra* (1981). The full chapter of Meyer (paywall). The book
of Barron. L. Beranek, *Concert Halls and Opera Houses*. The PhD thesis of J. J. Dammerud,
University of Bath, 2009 (HTTP 403). The story "Who decides the seating arrangement of the
musicians on stage" of the Berliner Philharmoniker (bot check).

## 10. Photo

The repository holds no copy of this photo. The link opens the file page on Wikimedia Commons,
with its author and its license.

| Orchestra | What the photo shows | File page | Author, license |
|---|---|---|---|
| Orchestre Symphonique Étudiant de Toulouse, Halle aux Grains, 27 March 2018 | The full orchestra from above and behind, with the podium, the string rows, and the wind rows | [Orchestre symphonique (dessus).jpg](https://commons.wikimedia.org/wiki/File:Orchestre_symphonique_(dessus).jpg) | Antoine Montulé, CC BY-SA 4.0 |
