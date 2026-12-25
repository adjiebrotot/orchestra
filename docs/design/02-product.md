# 2. Product

## 2.1 Input

- The user drops a `.mid` file on the page, or selects a file with a button. Each file goes
  through the file rules of 3.3. A drop of several files plays the first one. The drop overlay
  shows only for a drag of files.
- The user selects a demo from the demo list (section 8).
- A link opens a piece of a library (10.3). The app has no live MIDI input. With a file, the app
  knows each note before it sounds, so an animal can move before the note.
- In a browser with WebMCP, an AI agent of the user gives ABC notation text or a MIDI file
  through the agent tools (section 12). The piece of an agent is a piece of the device, as a
  dropped file is, and its row in the demo list is the row of the file of the user.

## 2.2 First screen

- At start, the app selects the default demo (`DEFAULT_DEMO`, 8.2), because the default is a
  positive and cheerful piece. Its orchestra sits in the rest pose (5.2), a large play button
  starts the music, and the samples load right after the first frame.
- The URL hash `#demo=<id>` opens a demo (`fileFromHash()` in `app/demos.ts`). A selection in the
  demo list writes the hash with `history.replaceState()`. `film=1` in the hash starts the first
  play in Cinematic mode (`filmFromHash()`), and each change of the mode writes or removes it, so
  that a copied link opens the same piece in the same mode. `scene=<id>` selects an alternate venue
  (`sceneFromHash()`, 4.5), and a venue change writes or removes it in the hash. A dropped file
  removes the demo from the hash, because a link cannot open a file on the device. A piece of a
  library writes its link `/m/<id>` (`pieceLink()` of `app/piece-link.ts`, 10.3).
- "Share" in the top nav gives the URL of the page: the share sheet of the system on a touch
  device, else the clipboard with a short status line (`shareLink()` of `app/share-link.ts`). It
  stands at the top right, beside the account, where a web app keeps its share button.
- Only the first screen waits for a click, because the browser needs a user gesture before it
  plays audio. A piece that the user selects later starts when its samples are ready. A play of
  an agent before that click shows a line below the play button (12.5).
- A click on play while the samples load starts the piece when they are ready, and a second click
  cancels the wait (`playAction()` in `app/play-control.ts`). The click resumes the suspended
  `AudioContext` at once, because Safari can refuse a resume outside a user gesture (6.8).
- A demo file that does not load keeps the current piece and shows its message with "Try again"
  (`noPieceStatus()`).
- The last selection wins. A selection, also of the demo that shows, stops each earlier selection
  that still loads (`App.select()`).

## 2.3 Layout

The UI has the style of a video player. The theme is dark only, because the scene is dark. In
the diagram, `[1.0×]` is the speed menu, `[c]` is "Cinematic camera", `[ ]` is full screen, and
`[|]` opens the drawer.

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Logo  Stage  Discover  Create                          [Share]  Sign in  │
│                                                                          │
│ Title of the piece                                   ┌─────────────────┐ │
│ Composer                                             │ Drawer:         │ │
│                                                      │  Music          │ │
│                                                      │  Seats          │ │
│                  3D scene (canvas)                   │  Settings       │ │
│                                                      └─────────────────┘ │
│                                                           [Reset view]   │
│ ┌──────────────────────────────────────────────────────────────────────┐ │
│ │ [>] 1:23 ---o----------------- 5:16  [1.0×] [vol] │ [c] [ ] [|]      │ │
│ └──────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────┘
```

- With the server and the launch flag on (10.11), a top nav of `--nav-height` stands above the
  stage (`TopNav` of `ui/top-nav.ts`). It holds the logo, the links "Stage",
  "Discover", and "Create", and "Share" with "Sign in" or the account button at the right
  (10.2). It has no panel over the stage, so it blends into the hall. An inline script sets the
  class `has-nav` on `body` from the stored flag (`navScript()` of `apps/web/vite.config.ts`), so
  the title takes its place below the nav at the first paint. A build with no server, or a visitor
  with the flag off, has no nav, and the logo stays in the title.
- "Discover" and "Create" are full-width pages over the stage, at the paths `/discover` and
  `/create` (`pageOfPath()` of `app/pages.ts`, 10.2). A link of the nav writes its path with
  `history.pushState()`, and Back and Forward follow the path (`App.followPath()`). A page covers
  the stage, so a frame on a page draws nothing. The bar stays below a page with "Show the stage",
  so the music plays on. A play from a page shows the stage, because the orchestra is the result.
  The document title is "Discover · Orchestra" or "Create · Orchestra" (`pageDocumentTitle()`),
  and only the stage writes the address of its piece.
- The bar holds play and pause, the time, the seek bar, the length, the speed menu, the volume,
  "Cinematic camera", full screen, and the drawer button. The speed menu is a pill with the current
  speed (`SPEEDS`), because a user changes the speed during play, as in a video player. The volume
  is a mute button with its slider beside it. The slider always shows, so that the user sees the
  volume at once. The bar keeps only the controls of each play, and the tab "Settings" of the drawer
  holds the rest. "Reset view" (2.5) stands over the stage at the bottom right. During play, the bar
  and the pointer hide after a short time with no pointer motion. A hidden bar ignores the pointer,
  so the first tap only shows it.
- The bar keeps its place at the bottom of the window in both camera modes. In Cinematic mode it
  covers the bottom of the frame when it shows, because a bar that moves at each change of the mode
  looks like a fault.
- In Cinematic mode, the piece title, the composer, and the line "Share" of a build with no top
  nav fade out and stay hidden, because the title card shows the piece in the frame. The logo
  stays at the top-left corner of the frame and moves with the bars (`--letterbox`,
  `--letterbox-bottom`, and `--letterbox-side` of `ui/ui.css`). The title stays a live region, so
  that a screen reader still reads a new piece. The line "Share" hides after the fade, so that it
  takes no focus and no pointer.
- In Cinematic mode on the stage, the top nav fades out and stays hidden, also during a pause, so
  that the film fills the screen. Only its logo stays, at the top-left corner of the frame, where
  the title shade covers it (in portrait, at the top of the window). Thus the logo is the mark of
  the film. A change back to Free mode shows the nav. A page always shows the nav.
- In Cinematic mode during play, all controls and panels hide after the same time: the bar, the
  drawer (also when it is open), each tooltip, and the pointer (`uiShown()` of `app/bar-rules.ts`).
  A pointer motion, a tap, or Tab shows them all. They stay while the pointer is over the bar or the
  drawer, while one of these has the keyboard focus, and while a dialog or a message is open. A
  pause shows them, and an open drawer comes back open. They fade in 0.2 s, at once with reduced
  motion. Free mode hides only the bar, because there the user works with the view and the drawer.
- Each change from Free mode to Cinematic mode closes the drawer, so that the film starts with no
  panel. A pointer motion, a tap, or Tab then shows the bar, and the drawer stays closed. The
  drawer button opens it. A change back to Free mode does not open the drawer again, so that a
  drag does not make a panel jump into view.
- The drawer has the tabs "Music" (the demos and the file button), "Seats" (the seat rows), and
  "Settings" ("Scene", "Section size", "No pig", "Show notes", "Quality", "Frame rate", "Wireframe", and the
  link "Credits"). The UI says "Music", because each user knows the word, and
  it covers a demo and a MIDI file of the user. "Track" names a track of a MIDI file, and "song"
  does not fit the movement of a symphony. The code keeps the names "demo" and "piece". Each tab
  shows a 16 px icon before its text: two notes for "Music", a seat of a hall for "Seats", and
  two sliders for "Settings" (`TAB_ICONS` of `ui/drawer.ts`).
- Each seat row has a mute button and a solo button. In Free mode, a click on an animal toggles the
  solo of its seat, and a label shows the seat above the click, for example "Violins 1, 4
  rabbits" (`PICK_LABEL_MS`). A click on the floor or the empty space clears each solo, and a
  click on the conductor does nothing. A child asks what one animal sounds like, and the animal
  on the screen is the clearest control. The ray of the click tests the player boxes of
  `prepareClearance()` (`pickPlayer()` of `app/pick.ts`), and it goes through the stands and the
  risers, because the box of a thin stand covers the player behind it. A click is a press and a
  release of at most `CLICK_SLOP_PX`, so a drag still turns the view. In Cinematic mode a tap
  only shows the hidden UI (2.3).
- The UI uses the system fonts, so the first download does not grow and no request goes to a
  font server.

## 2.4 Play, load, and keyboard

- Play waits until all samples of the file are loaded and decoded. The speed goes from 0.5× to
  1.5×.
- Space plays and pauses. The left and the right arrows seek 5 s, and Home goes to the start. The up
  and the down arrows move the volume slider by 5 of 100, and turn the mute off, as the slider does.
  C toggles the cinematic camera, N the note lights (2.8), S the sheet music (11.6), M the mute, and
  F the full screen. Escape closes the drawer, a message, or the dialog. The keys do nothing in a
  text field, with Ctrl, Alt, or Meta, while a dialog is open (`ModalDialog.anyOpen`), such as the
  credits or the capture editor (2.5), and when the focused control uses the key (`keyAction()` in
  `app/keys.ts`). C also acts on a focused button or slider, because no control uses it. A row of
  the piece list uses only Enter, so Space plays and pauses after a click on a piece. A button or a
  tab that a click focused gives each key to the page (`keepKeysAfterClick()`), so Space pauses
  after a click on the camera button. A focus from the keyboard keeps the keys of the control.
- A solo moves the spotlight to the soloed players. The solo flags alone give the light, so a
  seek, a pause, and a mute keep it (4.5, 6.6).
- A click on play starts a count-in of the conductor before the music (5.4, 6.5).
- The Media Session gives the piece to the system: the title, the composer, `share.jpg`, and the
  actions play, pause, and seek (`SystemMedia` of `app/system-media.ts`). Thus the lock screen,
  a headset, and the media keys control the music.
- During play, a screen Wake Lock keeps the screen on, because a phone locks its screen during a
  long piece with no touch. A pause and the end release it. The browser releases it when the tab
  hides, so the app asks for it again when the tab shows.
- The app makes the `AudioContext` and loads the worklet before the first click, and the click
  resumes it. On iOS, `playWithSilentSwitch()` sets `navigator.audioSession.type = 'playback'`, so
  that the silent switch does not mute the music.

## 2.5 Camera

The camera has two modes: a free orbit camera and a cinematic camera that cuts between shots. The
page starts in Free mode (`app/camera-mode.ts`).

```text
                page load
                    │
                    v
             +-------------+
             |    FREE     |  orbit camera
             +-------------+
                │       ^
   "Cinematic   │       │  drag, wheel, pinch (at once),
    camera", C  │       │  "Cinematic camera", C (blend), or
    (blend)     │       │  "Reset view" (Free, default view)
                v       │
             +-------------+
             |  CINEMATIC  |  cameraAt()
             +-------------+
```

- The default view has the angle of view of `orchestra-latest.png` (1). It frames the used seats
  in the free area beside the open drawer (4.5).
- In Free mode, the canvas has the cursor `grab`, and `grabbing` during a drag. During the first
  piece, a hint "Drag to look around" shows with the bar above it, until the first drag or pinch
  of the session (`DRAG_HINT_TEXT`), because nothing else tells that the view turns.
- **Free** is the orbit camera. After a drag, a pinch, or a wheel in Cinematic mode, it starts
  from the current camera, so the view does not jump. It cannot go below the stage, and a zoom
  stops outside the box of the stage and the players.
- **The room of the free camera** (`#keepInRoom()` of `packages/render/src/camera.ts`). In a venue
  with walls, the free camera stays inside the room of the films (5.6), as a game camera at a wall.
  After each move of the orbit controls, the camera comes along its line of sight toward the point
  that it looks at, up to the first wall (`roomReach()`). When the wall is no longer in the way, the
  camera goes back out to the distance that the user chose. The room is convex and holds that point,
  so the reach changes continuously with the direction: a drag moves the camera with no jump. A zoom
  in starts from the camera on the screen. A zoom out slows down over the last part of the reach
  (`zoomOutToReach()`, `ZOOM_STOP_SHARE`) and stops softly at the wall. It does nothing while a wall
  holds the camera nearer than the distance of the user. The limits of the drag, the default view,
  and "Reset view" do not change. After a close shot, the orbit target moves back to the stage
  center (`FREE_TARGET_GLIDE`), and this move stays inside the room in the same way. Reason: with no
  room, a small drag or zoom out takes the camera behind a wall or above the chandeliers.
- "Watch as a film" on the first screen (2.8) and `film=1` in the hash (2.2) change to Cinematic
  mode at the next play. A change of the mode by the user before the play cancels it.
- **Cinematic** takes each frame from `cameraAt()`: the shots of 5.6 or the cues of the camera
  director (5.6), and the focus on the eye of the hero of each shot. The first shot starts from the
  default view, so a click on play makes no cut. A drag, a pinch, or a wheel changes to Free at
  once.
- **Letterbox.** Cinematic mode shows the scene in the largest box of the aspect 21:9
  (`CINEMA_ASPECT`) at the middle of the viewport, as a film. Pure black bars fill the rest: at the
  top and the bottom of a view narrower than 21:9, and at the sides of a wider view. The frame is
  the same in each view, also on a phone in portrait, as a film player shows a film. The shots of
  5.6 take this aspect in each view, so a piece gives the same film on each screen. The drawer and
  the bar do not move the frame, and a strip above the bar does (Strip). The title stands at its
  top-left corner (2.3). Free mode has no bars.
- **Studio.** The studio buttons at the top of the stage open the tools of the fork: "Camera
  director" (5.6), "Stage design" (4.5), "Orchestra", "Capture", and "Render MP4"
  (`#createStudio()` of `app/app.ts`). They show with the bar, while a studio panel is open, and
  during a render. A page of the top nav hides them.
- **Render.** The panel "Render MP4" (`RENDER_FORMATS`) records the film of Cinematic mode. A
  format with bars keeps the 21:9 frame inside the video. A full-frame format gives the frame the
  aspect of the video, so a 16:9 video has no bars (`StageScene.setFrameAspect()`). The shot keeps
  its horizontal angle and shows more above and below it, as the open matte of a film
  (`openMatteFov()`). Thus each player of the 21:9 shot stays in the frame.
- **Vertical render.** The formats 9:16 and 4:5 are for Reels, Shorts, and the feed of Instagram.
  The open matte of a 9:16 frame needs a factor of 4.15 on the tangent of the half angle, and a
  close subject became a small figure. Thus the growth stops at a factor for each kind of shot
  (`MATTE_GROW`). A wide shot shows the stage in about the middle quarter of its 21:9 width, so a
  wide and a high shot keep about the middle half of a 9:16 frame, and the whole stage stays in
  the frame. A close shot keeps the middle of its width, and a frame narrower than
  `VERTICAL_FRAME.aspect` puts its subject in the middle of the width in place of on a third line
  (`thirdShareOf()`). The eyes keep the upper third line. Each factor is at least the factor of
  16:9, so a 16:9 video keeps the full width.
- **4K.** The 4K formats have 3840 × 2160 or 2160 × 3840 pixels. A render records the film in real
  time, so it uses the tier of the setting "Quality", and a device that is too slow for 4K drops
  frames. The codec takes the level that the pixel rate needs (`videoCodecs()` of
  `app/render-video.ts`). A 4K film can hold more than one gigabyte, so the file builds from `Blob`
  parts, which the browser can keep on the disk (`FileParts` of `app/file-parts.ts`). The index of
  the film stands at the start of the file. A frame that comes a little early takes the place of its
  step, so the film keeps its frame rate.
- **Render choices.** "Include the ending" keeps the bow of the conductor (5.4): the video ends
  `RENDER_BOW_HOLD_SEC` after `END_BOW_SEC`. With no ending, it ends `RENDER_TAIL_SEC` after the
  last chord. "Include the titles" draws the title card (2.8) into the frames of the video at the
  song times of the page (`drawTitleCard()`, `RENDER_TITLES`), because the video records only
  the canvas. Its letters follow the short side of the frame. In a vertical frame, the card stands
  above the lowest fifth, which the apps of a phone cover. The fields "Title" and "Subtitle" of
  the panel change the card of the page and of the video. A new piece writes its own lines into
  the fields. The page stores the two choices.
- **Capture.** The studio button "Capture" makes a still image, for example a thumbnail
  (`ui/capture-editor.ts`, `app/capture-image.ts`). The music pauses, the drawer closes, and a
  modal editor opens. The next frame renders the stage one time at the size of the image, in the
  current camera mode, and copies it (`App.#renderStill()`). The frame of Cinematic mode takes
  the aspect of the image, as a full-frame render does, so the image has no bars. The page UI is
  not in the image. A still has no frame time to keep, so the stage takes the studio tier (2.6)
  while the editor is open, on a device that starts at the high tier (`stillTier()` of
  `app/settings.ts`). The still waits for the post passes and the fine bodies of that tier
  (`StageScene.tierReady`), up to `STILL_WAIT_MS`. The editor gives these choices:
  - an aspect (`CAPTURE_ASPECTS`) and a short side (`CAPTURE_SHORT_SIDES`). A change renders a new
    still, so the shot fills the new frame in place of a crop. The long side stops at
    `CAPTURE_MAX_SIDE`.
  - the title card of the piece (`drawTitleCard()`) and a dark shade from the bottom edge.
  - texts, each with a style (`CAPTURE_STYLES`, `app/capture-text-styles.ts`): Classic outline,
    Comic punch, 3D block, Neon glow, Label box, Highlighter, Gold foil, Cinema, and Plain. A
    style sets a main color and a second color (an outline, a ring, a depth, a glow, a box, a
    marker, or a rule), a font, bold, and capitals. The user can change each value after it.
    "Shuffle" gives another style. Each new text takes a style that no other text uses, so a
    thumbnail does not repeat one look. "Add piece title" adds the piece title in Gold foil.
  - flag stickers (`app/capture-stickers.ts`): a country flag of the backdrop menu, cut as a
    rectangle, a waving flag, a round badge, or a heart, with an optional white die-cut border
    and a soft shadow.
  - for each text and sticker: a size, a tilt, and "To front". A drag on the image moves it,
    and the menu "Move to" puts it at one of nine places.
  - the file type: PNG, JPEG, or WebP (`CAPTURE_TYPES`). A browser with no encoder of a type
    saves a PNG file.

  The texts and the stickers stay for the session, so a new capture at another moment keeps
  them. The page stores the other choices. A render blocks the capture, because the render owns
  the size of the canvas.
- **Orchestra.** The studio button "Orchestra" opens the panel of the rows and the players
  (`ui/orchestra-panel.ts`). It shares its place with "Stage design", so one closes when the other
  opens. Each section has a line with its players in the current piece, a menu of its count
  ("Auto", "Removed", or 1 to `MAX_SEAT_COUNT` players, 3.8), and four moves: left, right, a row
  to the front, and a row to the back (4.5, seat geometry). A move to the back of the last row
  makes a new row. Each change builds the scene again behind the cover of the stage, and the music
  goes on. The choir has only its count. The page stores the settings.
- **Studio on a phone.** On a phone width, the studio buttons fill one row across the top, and the
  title moves below them. On a very narrow phone, the five buttons are in two rows of three, so no
  label is cut (`ui.css`). Each studio panel starts below the buttons and ends above the bar, and it
  scrolls when it is too tall. While a panel is open, the title and the intro do not show, because
  they were visible through the glass of the panel.
- On a touch screen in portrait, the frame fills about a fifth of the screen height, so one line
  below it says "Turn the phone for a larger film." (`TURN_HINT_TEXT`). A portrait shot plan
  would break the rule of the same film on each screen, so the frame stays. The open sheet music
  (11.6) takes the space below the frame, so the line does not show with it.
- **Mode blend** (`MODE_BLEND`, `packages/render/src/mode-blend.ts`). The toggle moves the camera
  into the new mode as a crane move of a film, with a smoothstep, because a cut from the orbit view
  into a close shot is jarring. A blend into Cinematic mode goes to the live camera of the shots,
  which moves on. A blend into Free mode goes back to the camera of Free mode at the last change
  into Cinematic mode, or else to the default view.
- The blend turns around the points that the two cameras look at. The point moves on a line, and the
  camera moves on a sphere around it: the azimuth turns the short way, so a camera on the other side
  of the stage goes around the players. A camera that comes nearer first turns and then dollies in
  on the line of sight of the new camera, and a camera that goes away first dollies out. The
  distance swells with the turn in the middle, as a crane swings out. A blend with one weight for
  all parts comes nearer than `ANIMAL_FLOOR` (5.6) to an animal in the middle of a blend into a low
  shot. The ends keep the floor, and a few blends into a low solo or section shot still come near
  for a short time.
- In a venue with walls, the camera of the blend stays inside the room of the films (5.6). A crane
  move that would go behind a wall or above the chandeliers leans toward the straight move from the
  camera of the change to the live camera, by one share for the whole blend (`leanOf()`). The room
  is convex, so the straight move stays inside it, and the blend keeps one smooth form. A live
  camera that moves or cuts in the blend can still take the camera out. That camera comes along its
  line of sight toward the point that it looks at, up to the first wall. A free camera outside the
  room starts the blend where it stands, and the blend brings it inside. Reason: with no room, the
  swell and the turn at a far distance take the camera through the side boxes and the chandeliers.
- Each change of the mode blends the bars, the field of view, the beam, the light of the shot, and
  the focus over the same time, so the frame does not jump. The image of the camera moves with the
  bars (`StageCamera.frameTo()`). A drag, a pinch, a wheel, or "Reset view" moves the camera at
  once, because the user takes the camera. A drag, a pinch, or a wheel during a blend into Free mode
  stops it, and the orbit continues from the camera on the screen.
- Each frame of a blend moves the values on the screen a part of the rest of the way to the live
  values (`blendShare()`). Thus a cut of the shots or a seek during the blend does not jump, and a
  change during a blend starts a new blend from the frame on the screen. The blend runs on the wall
  time, so it also runs during a pause.
- On the first screen in Free mode, the frame shrinks until the stage is clear of the play button
  (2.8). Cinematic mode keeps the full letterbox frame, and the button shows over the film for a
  moment, because a shrink that grows back at the first play reads as a zoom of the film. The frame
  uses the view of the stage at the default distance in the current direction, so a drag changes it
  and a zoom does not. Thus a wheel or a pinch zooms the camera there as during play, and a zoom in
  can move the stage under the play button. In the hall, that distance is the distance of the
  default view inside the room, the same in each direction. Reason: a fit into the room in each
  direction brings this view near the stage after a drag to the side, and the frame then shrinks off
  the stage.
- **Strip.** The note lights (2.8) and the sheet music (11.6) stand in a strip above the bar, up to
  45% of the window. The stage and the players then fit between the top of the page and the strip
  (`stageCover()` of `app/stage-cover.ts`). A plain move up by half of the strip cuts the heads of
  the back row.
  - In Free mode, the frame moves up until the top of the stage reaches `STRIP_FIT.top`, below
    the logo and the title. Then it shrinks toward the top of the stage until the front edge of
    the stage is above the strip (`fitAboveStrip()` of `shots/frame.ts`). The box of the stage is
    the box of the first screen, so a zoom stays. A stage that is clear of the strip keeps its
    frame.
  - In Cinematic mode, the frame is the largest 21:9 box above the strip, as near to the middle
    of the viewport as the strip lets it be (`letterbox()` of `packages/render/src/letterbox.ts`).
    The shots keep their aspect, and the strip covers no part of the film.
  - Both modes take the place of the strip while the bar shows (`STRIP_BASE`), so that a tap that
    shows the bar does not move the strip over the stage.
  - The frame glides to its new place, as for the drawer.
- A pinch never zooms the page, because the page is the frame of the stage. On the stage, a pinch
  zooms the camera. The root takes `touch-action: pan-x pan-y`, and the app stops the gesture
  events of Safari, which does not obey that rule for a pinch.
- On a touch screen (`(pointer: coarse)`), a fast double tap or a long press selects no text: the
  root takes `user-select: none`, and only the text fields keep their selection. A mouse can still
  select text.
- With reduced motion, Free mode has no inertia, a shot holds its first camera with no drift
  (5.6), and each transition is a hard cut, also a change of the mode.
- A new piece keeps the mode and makes new shots. The shots do not follow a solo, because they come
  one time from the score. No setting stores the mode.

## 2.6 Quality tiers and browser support

The tiers are Studio, High, Medium, and Low (`TIER_SETTINGS` of `packages/render/src/quality.ts`).
Studio is the tier for a 4K screen, a 4K film, and a still. It has each effect of High, with the
full pixel ratio of the screen, a larger shadow map, and more samples of the blur, the contact
shade, and the haze. The automatic tier never takes it, because its GPU time does not fit the frame
target of 9.7 on each device. The low tier has no bloom, no depth of field, and no dust motes. Only
the studio and the high tiers have the floor gloss and the full contact shade at half size (4.5),
because they read the depth many times for each pixel. The medium tier has a cheap contact shade at
a quarter size, so a phone does not look flat. The low tier has neither. The medium and the low
tiers load the color maps and the normal maps of the bodies at half size (`bodyMapScale`), because
the maps of a large cast at full size take four times the GPU memory, and a phone browser can lose
the WebGL context. A map keeps the size of its load when the tier drops later. Only the studio and
the high tiers build the fine bodies of near players (4.4), because each fine body has four times
the triangles of its body. They alone draw the fine strands of the coats (4.5). No tier has side
light shadows, because they cost GPU time in each frame and change only small shadows on the
players. Each tier keeps MSAA, because with no MSAA the outlines of the players and the hard edges
of the props and the instruments show steps (4.5). High does not use the full pixel ratio of a
Retina screen, because the GPU time grows with the pixels and the frame target of 9.7 comes first.
The image is a little softer.

The glow of the bloom keeps its size in the picture at each resolution: an image twice as high takes
one more level (`bloomLevelsAt()` of `packages/render/src/post.ts`). Thus a 4K film looks as its
preview does.

- A touch screen (`(pointer: coarse)`) or a small screen starts at the medium tier, and other
  devices at the high tier. The app does not read the GPU name, because Safari on iOS gives only
  "Apple GPU".
- The automatic tier drops one step when the frames are slow for a time window (`followFrame()` in
  `app/settings.ts`). The steps are High, Medium, Medium at the pixel ratio 1.25 and then 1.0
  (`medium-125`, `medium-100`), and Low (`LOWER_TIER`). The pixel count goes down before the post
  effects, because it is a smooth lever and the post effects make the look of the film. The settings
  show a step as "Auto (Medium)". On a screen with the device pixel ratio 1, the two steps change
  nothing, so the drop to Low takes two more windows. It measures the time between frames, because
  the work time of a frame does not hold the GPU time. It measures only during play, with a visible
  tab, with no build of a scene, and with the setting "Auto". The slices of a build make the frames
  slow on each GPU. The tier only goes down, so the quality does not go down and up many times.
- The limit of a slow window follows the refresh rate of the display (`slowWindow()`). The browser
  gives no refresh rate, so a window reads it from its fast intervals: a window with at least
  `RATE_SHARE` of its intervals near the interval of 120, 144, 165, or 240 Hz measures against that
  display. Its mean interval must stay within `SLOW_SHARE` of the display interval, so the app aims
  at 120 fps on a display at 120 Hz. Any other window measures against 60 Hz. No frame limiter or
  fixed step caps the rate at 60 fps: the setting "Frame rate" draws at each refresh in the mode
  "Auto".
- A steady 30 fps or 50 fps does not drop the tier (`slowWindow()`), because energy saver modes
  and 50 Hz displays cap the rate, and a lower tier does not make these frames faster.
- A manual setting overrides the automatic tier. The setting "Frame rate" draws at each refresh
  ("Auto"), or caps the rate at 60 or 30 fps (`frameDue()`).
- A change of the tier compiles the new post passes in the next frames, one step in each frame
  (`PostPipeline.setTier()`). The post effects keep the old tier until the GPU links the new
  programs, because a frame that links a program waits on the main thread.
- The app needs WebGL2 (`probeWebgl2()` of `app/webgl.ts`). With no WebGL2, a full-page message
  replaces the stage and the UI.
- Supported browsers: the current and the previous major versions of Chrome, Firefox, and Safari
  (macOS and iOS), and Android Chrome.

## 2.7 Privacy

The site of the fork on GitHub Pages loads no analytics, sets no cookies, and has no service
worker. It sends no page view and no event to a service. The page, the sounds, and the demo
pieces come from the site itself. The settings of the studio panels (2.5) and the camera cues
stay in the local storage. The images and the videos of the user stay in IndexedDB (4.5,
backdrop). No file of the user leaves the browser.

The GitHub Pages build has no server: it sets no `PAWCHESTRA_API` and no `PAWCHESTRA_ACCOUNTS`
(`apps/web/vite.config.ts`). Thus it shows no top nav and no sign-in. A build with the server
adds the sign-in. A sign-in at a provider writes one word into the session storage of the tab
until the return, and for "Save to the library" also the file of the device (10.2).

An agent tool can load a MIDI file from a URL that the agent gives (12.5). The request sends no
cookie and no referrer, and the host gets the IP address and the browser name, as for a link
that the user opens. The page `/privacy` tells this fact.

The page `/privacy` (7.4) gives these facts to the visitors, from `PRIVACY` of
`tools/site/src/site-pages.ts`. A change of this section updates that page in the same commit.

These facts hold for a visitor who does not sign in. A sign-in (section 10) sets a session cookie,
and the server then stores the data of the account. 10.9 lists that data and the changes of
`/privacy`.

## 2.8 UI spec

The prototype [`prototype/ui.html`](../prototype/ui.html) and its screenshots show the layout,
and `reference/mockup.png` is the target of the stage. The CSS of the app is in `ui/ui.css`.

The controls use the shapes of the sticker design system of adjiebrotots.com (its `DESIGN.md`),
so that a visitor from that site sees one family of pages. The colors stay the warm colors of the
stage, because the blue and navy of the site did not match the spotlight. A sticker has a flat
fill, a 2 px outline in `--outline`, a hard offset shadow (`--pop-0` to `--pop-4`), and a corner
from the scale. A hover lifts it by one step and can tilt it, and a press pushes it down to
`--pop-0`. A control that is on, such as play, the current tab, or a pressed toggle, has the soft
gold fill `--accent` with the dark ink `--on-accent`. The app loads no font file, so it keeps the
system font, with bold labels in place of the DM Sans of the site. The handwriting of the site is
not used, because each text of the app gives a fact.

**Tokens**

| Token | Value |
|---|---|
| `--bg-overlay` | `rgba(16, 13, 11, 0.72)`, with `backdrop-filter: blur(10px)` |
| `--panel` | `#17130f` |
| `--panel-2` | `#241e18` (a raised row, such as the current demo) |
| `--page` | `#0f0c0a` (the ground of a page of the top nav) |
| `--nav-height` | 56 px (the top nav, with the server), else 0 |
| `--panel-glass` | `rgba(21, 18, 16, 0.96)`, with `backdrop-filter: blur(16px)` (the floating panel of the drawer) |
| `--line-faint` | `rgba(255, 240, 220, 0.06)` (the line between two rows of a list, and the hover of a seat row) |
| `--line` | `rgba(255, 240, 220, 0.14)` (the outline of a quiet control) |
| `--outline` | `#d8c3a0` (the warm cream 2 px outline of a sticker, and the focus ring) |
| `--pop-c`, `--pop-0` to `--pop-4` | `#7a5a2c` (a deep amber), and offsets of 1, 2, 3, 4, and 6 px: 0 pressed, 1 small parts (a tab, a tooltip), 2 round buttons, 3 panels and the bar, 4 the hover of a large part |
| `--text` | `#efe8dc` |
| `--text-dim` | `#b5aa99` |
| `--accent` | `#e7b45a` (the warm gold of the spotlight) |
| `--accent-strong` | `#f0c676` (hover) |
| `--on-accent` | `#1a140d` (an icon or a text on `--accent`) |
| `--link` | `#e7b45a` (a link of text) |
| `--danger` | `#e0796a` |
| `--title-shade` | `rgba(11, 9, 8, 0.8)` (the darkest part of the title shade) |
| `--track` | `rgba(255, 240, 220, 0.22)` (the track of a slider, where it is not filled) |
| Font | `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` |
| `--font-serif` | `"Palatino Linotype", Palatino, "Book Antiqua", "Iowan Old Style", Georgia, "Noto Serif", serif` (the piece title) |
| Font sizes | 12 px for times (tabular numbers), 13 px for secondary text, 14 px body. The piece title is `clamp(24px, 2.5vw, 36px)` (32 px at 1280 px), and the composer `clamp(13px, 1.15vw, 16px)` |
| Radius | 14 px for panels and rows, 16 px for the drawer, the bar, and dialogs, 10 px for buttons and tooltips. A round icon button, a tab, and a pill are fully round |
| Control size | at least 40 px for the controls of the bar and the first screen. 32 px for the compact controls in the drawer, in messages, and in dialogs (tabs, M, S, segmented buttons, close, the link "Credits"). At least 44 px for every control on a touch screen |
| Focus | a 3 px ring in `--outline`, with a 3 px offset, and the button radius on a slider |
| Button states | the change takes `--t-fast` with the small overshoot `--ease-pop` (none with reduced motion, which also stops the lift and the tilt). An icon button of the bar is only its icon at rest. A hover makes it a round gold sticker with `--pop-2` that lifts 1 px and tilts 8°. A press moves it 2 px down and right with `--pop-0`. The play buttons are always gold stickers |

**Components**

The modules of `ui/` and `app/` hold the sizes, the places, and the motions. Each motion is
instant with reduced motion. Each text keeps the contrast 4.5:1 of WCAG AA over the scene.

- **Title**: the logo line, the piece title, and the composer. The logo line shows no mark. It
  holds the name "Orchestra" (`APP_NAME`) as the `h1` of the page for a screen reader, because the
  page is the app (`createLogo()` of `ui/title.ts`). The piece title is an `h2`. The title has no link to the repository, so the top left of the stage stays
  clear. The site pages link to the repository (7.4). A build with no top nav puts "Share" below
  the composer. `index.html` holds the title lines of the default demo, and the app keeps that
  header, so the piece title paints with the first paint (7.2). A hash that names a demo clears
  the lines before the first paint, and the app writes the title of its demo. The full-page
  message of 2.6 removes the header. In Cinematic mode, the header shows only the logo (2.3). With
  the server and the launch flag, the logo moves into the top nav.
- **Top nav**: a bar of `--nav-height` with no panel and no line at its foot, so it blends into the
  hall (2.3). The logo has the inset of the title (`--title-left`), so that it stands above the
  title. The group at the right ("Share", "Sign in", or the account) ends at the inset of the bar
  and the drawer (`--bar-gap`), so that its right edge makes one line with theirs. The capitals of
  each item (the links and "Sign in") center on the middle line of the nav. A soft shade in
  `--title-shade` from the top edge, deeper than the nav, keeps 4.5:1 for its text over a light part
  of the scene. On a page, the nav takes `--page`. Each link is an `a` with the path of its page, so
  a click with a modifier key opens a new tab. The current link has `aria-current="page"` and a
  short gold line just below its text. "Share" is a round button with only the icon "share" and no
  line, and its status line shows below it, so the nav does not move. "Sign in" is a gold pill with
  dark text, as the play button. A page shows no piece, so "Share" hides there. On a phone, the
  account shows only its disc.
- **Pages**: one column of at most 1200 px on `--page`, with serif headings and panels of
  `--panel` (10.2). The renders of the pages are frames of the app in `apps/web/public/pages/`, and
  they load lazily with the page, so the first download does not hold them.
- **Title shade**: one fixed gradient in `--title-shade` from the top-left corner of the frame
  covers the title and fades out below it and right of it (`.title::before` of `ui/ui.css`), with a
  tight text shadow on the letters. It keeps 4.5:1 for each line over a white animal, and it has no
  visible shape: it fades out with an ease right of the title and below it (`--shade-fade-x`,
  `--shade-fade-y`). With the top nav, it starts at the top of the window, so that it and the shade
  of the nav make one shade. A shade that starts below the nav shows a straight edge there. In
  Cinematic mode it covers only the logo line. A shade for each line, with a level from a read of
  the frame behind it, shows as a dark smudge on the light beam, and the read costs time on the main
  thread. `tools/measure/e2e/title-shade.e2e.ts` checks the contrast and the edges.
- **Title card**: in Cinematic mode, the song start shows the composer in spaced gold capitals, a
  short gold rule, and the piece title in the serif, centered in the lower part of the frame, as
  the main title of a film (`ui/title-card.ts`). A window in portrait shows it in the top bar of
  the letterbox, just above the frame. Its opacity is a function of the song time
  (`TITLE_CARD`, `titleCardLevel()` of `app/title-card.ts`), so a pause holds it and a seek is
  correct. It fades in after the count-in and fades out a few seconds later. With reduced motion
  it shows and hides with no fade. A soft shade keeps 4.5:1 over the stage. The fields of the
  render panel (2.5, render) can change both lines. A screen reader skips
  it (`aria-hidden`), because the live region of the title reads the piece. Free mode has no card,
  because the title shows there.
- **End card**: at the song end, after the bow of the conductor, the card shows the composer, the
  piece title, "Play again", and "Next: {title}" with a ring that counts down (`END_CARD` of
  `app/end-card.ts`). At the end of the count, the next demo of `DEMO_IDS` starts, and the last demo
  goes back to the first. A tap or a key stops the count, and the ring goes. The end of a
  performance is the moment of the next choice, and a stop with no next step ends the session. The
  opacity is a function of the song end and the time since the transport stopped there
  (`endCardView()`), as `titleCardLevel()` is of the song time, so a seek back or a play hides it. A
  file of the user has no next demo, so its card shows only "Play again". The card shows in both
  modes, with no fade with reduced motion.
- **Bar**: a sticker with the outline and `--pop-3` on `--bg-overlay`. "Cinematic camera" is
  pressed in Cinematic mode, and then it stays a gold sticker. The slider thumb is a small gold
  sticker. A line divides the volume from the buttons of the view. At the song end, play becomes
  "Play again" (6.5), and the end card offers the next demo. The seek bar seeks only when the
  samples are ready (`app/seek.ts`). The volume gain is the square of the position (6.8). The
  drawer button says "Open the drawer" or "Close the drawer", and the full screen button "Full
  screen" or "Exit full screen". Each control stays inside the bar at each width. From 900 px, the
  controls stand in the groups of the mockup. From 700 px to 899 px, the groups do not fit, so the
  controls stand closer. The volume slider shrinks to half its width before a control leaves the
  bar.
- **First screen**: a round play button below the front edge of the stage, so that it does not cover
  the orchestra. In Free mode, the camera frame shrinks until the stage is clear of it
  (`clearFirstScreen()`). Cinematic mode keeps its full frame (2.5). Only a wide window less than
  600 px tall, such as a phone in landscape, puts the first screen at the right of the stage,
  because the stage above it would be too small. Reason: in a taller window, the side place puts the
  stage left of the middle, the button on the balconies, and the intro line over the stage. A ring
  shows the load progress of the bytes, and the load text counts the files (`loadText()`). Until the
  first play, an intro line tells what the app does, "Watch as a film" starts the piece in Cinematic
  mode, and "Select music" opens the demo list. The line names the classical music before the MIDI
  file, because most visitors have no MIDI file. The film is the best view of the app, and its icon
  in the bar has no text and no tooltip on a touch screen, so the first screen names it. While the
  drawer shows the demo list, "Select music" has nothing to open, so it hides. "Watch as a film"
  keeps the height of the line, so that the first screen keeps its size. A wide window opens the
  drawer at the demo list at start, so there the film button shows with no "Select music".
  ASD-STE100 has no verb "choose", so the buttons say "Select". The AI has its place on the page
  "Create" (10.2). `index.html` holds the same load state as static HTML and the style sheets in its
  head (inline in the build, 7.2), so the first paint shows no unstyled page.
- **Drawer**: a floating sticker panel in `--panel-glass`, nearly opaque, so that its dim text keeps
  4.5:1 over white fur. With the top nav, a wide drawer starts at the bottom edge of the nav, so the
  gap below the nav controls is the same as the gap above them. Only the panel of the current tab
  scrolls. The arrow keys, Home, and End move between the tabs, as the tabs pattern of WAI-ARIA
  says. While the drawer is open in Free mode, the camera moves its frame with `setViewOffset()`
  (`stageCover()`), and the canvas fills the window, so the opaque canvas shows no edge. The tabs
  are round chips with bold text. The current tab is a gold sticker with `--pop-1` and a tilt of
  2°, as a sticker of the site. A wide window opens the drawer at start (`isWideLayout()`), so that
  the stage does not move at the click on play. The change to Cinematic mode closes it (2.3).
  - **Demos**: a row with the title, the composer, and the length, and no cover. The current row
    is raised: `--panel-2`, the outline, and `--pop-2`. A long title
    wraps, because an ellipsis would hide a part of it. The current row has a level meter from the
    notes of the score (`meterLevels()`), so the UI owns no audio code. The meter has a column of
    its own, so the text does not move. After a file of the user plays, a row "Your file:
    {title}" at the top of the list plays it again, so that the user can go back to it after a
    demo. The row holds the file in memory only, so a reload removes it (2.7). With the server,
    a line below the row tells that the file stays on the device, and the button "Save to the
    library" uploads the file (10.2).
  - **Search and categories**: above the list, a search field and the segmented buttons "All",
    "Full", and "Chorus" stay in place while the list scrolls. The search ignores case and
    accents, and finds the country, the title, the composer, and the English and native titles of
    an anthem. Each word of the search must match. "Full" also shows the demos that are not
    anthems.
  - **Anthem rows**: the first line shows the flag (`FlagIcons`, drawn by `drawFlag()` when the
    row comes into view, 4.5), the country, and a tag "Full" or "Chorus". The second line shows
    the title of the anthem.
  - **File button**: "Open a MIDI file", with the second line "From this device, or drop it on the
    page" ("From this device" on a touch screen). It stands below the demo list, because it also
    selects a piece. It is a dashed drop region of the site, and its icon stands on a small gold
    tile with the outline. It does not say "Upload", because the file stays on the device.
  - **Seats**: a row for each seat with a dot in the fur color, the seat name, the animal line, and
    the toggle buttons "Mute" and "Solo" ("Mute {name}", "Solo {name}"). Only a screen reader reads
    the source line. The dot is small and faint while its seat is silent, and full with a soft glow
    while it plays (`seatLevels()`). A dark fur gets a lighter glow that keeps 3:1 (`ringColor()`).
  - **Settings**: "Scene" (Concert hall, Wood hall, Town, Island, 4.5), "Section size" (Auto, One
    per part, Full, 3.8), the checkbox "No pig", "Show notes" (Off, Note lights, Sheet music,
    `NOTES_OPTIONS`), "Quality" (Auto, Studio, High, Medium, Low, with "Auto" on a line of its own),
    "Frame rate" (Auto, 60 fps, 30 fps), and "Wireframe" (Off, On, 4.5). "Scene" comes first and
    "Section size" next, because both change what stands on the stage. "Auto" names its current
    value, such as "Auto (High)". `SETTING_HELP` gives the help lines. A counter beside "Frame rate"
    shows the drawn rate (`measuredFrameRate()`). The note lights and the sheet music take one
    place, so "Show notes" selects one of them or none (11.6). "Wireframe" starts off, and the page
    does not store its state (2.7).
  - **No pig**: the checkbox builds the scene again with no pig on the stage (4.3), and the local
    storage keeps it. Reason: a pig on the stage can offend the audience of some pieces, such as a
    national anthem.
  - **Scene pictures**: each button of "Scene" is a card with a picture of its venue above its name,
    and the current scene has a gold line around its picture. The cards stand in two columns. A
    picture shows the venue with its empty stage and its light effects, and no players and no
    props, because they depend on the piece. A hidden stage left a black floor. The pictures are
    crops of a frame of the app at 192 × 120 px in `apps/web/public/scenes/` (`pnpm
    scene-pictures`). The crop of a hall shows the room and the whole stage, and the crop of the
    town and the island shows the scenery above the stage. The pictures load lazily, so the first
    download does not hold them (7.2).
  - **Credits**: the link "Credits" at the end of the tab "Settings" is a `button` with
    `aria-haspopup="dialog"`, because it opens a native `<dialog>` and goes to no page. The dialog
    has the layout of the end credits of a film: a title card with the author, then "Now playing"
    (8.2), "Sounds" (6.2, 6.8), and "Other pieces" (7.3, 8.1), and an end card with the copyright
    line and "Third-party licenses" (`creditTexts()`). Each link opens a new tab, so that the music
    does not stop.
- **Note lights**: "Note lights" of the setting "Show notes" shows a roll of the notes of the piece
  in a strip above the bar (`NoteLights` of `ui/note-lights.ts`). Each seat has a lane, with the
  name of the seat list at the left of its lane. The time runs to the right, and the keys of the
  seat give the height of a note in its lane. The notes move to the left through a play line in
  `--accent`. A note that starts throws sparks, and a held note has a flare and leaves embers
  (`sparkAt()`, `emberAt()` of `app/note-lights.ts`).
  - **Lanes.** One roll for all seats does not show the instrument of a note. The roll has a lane
    of `ROLL_HEIGHT.lane` for each seat, up to a share of the height of the window
    (`noteLightsHeight()`).
  - **Names.** The name of a seat stands in spaced capitals, as the composer line of the title
    card, with a lamp between the name and the lane. While the seat plays, the name is bright in
    a soft glow, the lamp shines, and a beam goes from the lamp to the play line. The lamp grows
    for a moment at the start of each note. Plain names do not fit the lights of the roll.
  - **Colors.** Each family of the orchestra has one color (`TONE_COLORS`), so the lanes of a family
    read as a group. Many fur colors are near to each other, so they do not tell the lanes apart. A
    silent seat (6.6) is gray and gives no light.
  - **No state.** The song time alone gives each bar, spark, and ember, with seeded paths. Thus
    the lights follow a seek, a pause, and the speed. All players of a section give one note
    (`noteTrack()`), so the section size does not change the roll.
  - **Place.** The strip takes no pointer, and a screen reader skips it. It fades in at the start
    of the piece, so that it does not cover the first screen. While the bar hides, the roll moves
    down into its place, as the captions of a video player do. The roll ends at the left of the
    open drawer of a wider screen. The camera fits the stage above the roll (`stageCover()`, 2.5),
    so that the roll does not cover the front row of the stage.
  - **Reduced motion.** The roll shows pages that stay in their place. The play line moves across
    a page, and no spark and no ember shows (`rollView()`).
  - **Controls.** "Show notes" of the tab "Settings" and the key N toggle the lights (2.4), and
    its help line tells what the lights are. The sheet music takes the place of the lights, so a
    change to one turns the other off (11.6).
  - **Load.** The lights start off, and the page does not store their state (2.7). The module
    loads at the first use, so the first download does not hold it (7.2).
- **Phone**, narrower than 700 px: the drawer is a sheet above the bar with a drag handle, and a
  selection closes it. The speed menu, the volume, and full screen move into the group "Playback"
  below the setting "Scene" in the tab "Settings", so that the page has one control of each kind.
  The bar shows no duration, so that the seek bar is longer.
- **Messages**: a sticker at the bottom center above the bar, with a bar in `--danger`. A message
  closes
  after a few seconds, with "Close the message", or with Escape. It stays while it has the pointer
  or the focus (`followMessage()`). A new message or a new piece replaces it. The failure texts
  end with "Check the connection.", because the button "Try again" stands next to them.
- **Build cover**: the canvas fades out before a build and in after the first render. A change
  of the venue turns a postcard in place of the fade (`Postcard` of `ui/postcard.ts`):
  - The card copies a part of the last frame of the stage (`copyFrame()`, `copiedBox()`): the
    largest box of the part of the window that no panel covers, with the middle of the camera
    frame at its middle. The stage is thus in the middle of the card, and no panel shows on it.
  - The card shrinks with a white border into the middle of the free part (`CARD_SCALE`), and the
    stage around it goes dark.
  - The card turns over to the picture of the new venue, and stays while the app builds the
    venue, for at least `POSTCARD_MS.hold`. Then it grows until it covers the box that it copied,
    and fades into the live view.
  - The steps animate only the transform and the opacity, so the compositor runs them while a
    build blocks the page. The card stands over the canvas and below the UI.
  - The pictures in `apps/web/public/scenes/postcards/` (`pnpm scene-pictures`) show the venue as
    the live view shows it just after a change: the default view, with the empty stage and the
    light effects. They show no player, no prop, and no baked shadow of them, because these depend
    on the piece, and the players fade in on a clean stage. The conductor stand stays, because it
    is part of the stage. Each picture is the box of `copiedBox()` at the window of
    `POSTCARD_CAPTURE` with the open drawer on the tab "Settings". The window is larger than a
    common window, so the picture has room around the view middle. The tool reads the geometry
    from the app, and it fails when the geometry differs from the constant.
  - At the cover, `placePicture()` puts the view middle of the picture on the view middle of the
    window, and scales the picture by the ratio of the stage size on the screen, live against
    capture. The stage size is the frame height (`ViewFrame.scale` times the canvas height) over
    the default distance, because the field of view is vertical and fixed, and the distance
    changes with the aspect only (4.5, camera). The card thus ends on the place and at the scale of
    the live canvas, in each window size. A box that the picture cannot cover, such as the box of a
    window much wider or larger than the capture window, makes the picture larger until it covers
    the box. The border scale stays on a wrapper of the picture, so that the steps run on the
    compositor. The pictures load at the first pointer or focus on the setting "Scene", so the
    first download does not hold them (7.2). The small picture of the setting shows until the
    large picture loads.
  - The fade stays for each other build, with reduced motion (2.5), when the stage draws no frame
    in `FRAME_COPY_WAIT_MS`, and when the free part of the window is too small for a card
    (`MIN_CARD_SCALE`), as above the open sheet of a phone.
- **Page title**: "{title}, {composer} · Orchestra" for a demo, and "{title} · Orchestra" for a
  file (`pageTitle()`). The default demo keeps the title of the start page (7.4).
- **Tooltips** are the note bubble of the site: a gold sticker with the outline, `--pop-1`, and a
  tail that points at the control, also when the edge of the window moves the bubble
  (`ui/tooltip.ts`). They name the action and its key: "Play (Space)", "Pause (Space)", "Play again (Space)",
  "Seek (← →, Home)", "Mute (M)", "Volume (↑ ↓)", "Cinematic camera (C)", "Full screen (F)", "Exit
  full screen (F)", and "Speed", "Share the link of this piece", and "Open the drawer" with no key.
  The tooltip of the seek bar adds the time under the pointer before its text, "1:23 · Seek (← →,
  Home)", and follows the pointer. The tooltips keep their keys, although the mockup shows only the
  names, because they are the only visible hint of the keys. A tooltip follows WCAG 1.4.13, and
  never shows for a touch. A bar that hides hides only the tooltips of its own controls. A screen
  reader skips it, because `aria-label` and `aria-keyshortcuts` give the name and the key.
- **Icons**: inline SVG, 20 × 20, stroke width 2.2 as the icons of the site, round caps and joins,
  `currentColor` (`ui/icons.ts`). "Cinematic camera" shows an open clapperboard. It reads as film at
  20 px, with the stroke weight of the other icons. A movie camera with two reels is too busy at
  20 px, a frame with filled letterbox bars reads as a card, a film strip reads as a media file, and
  a still camera looks like a button that takes a photo. "Note lights" shows three notes of a roll
  below a spark. "Sheet music" shows three staff lines and one note. A play line through three
  notes reads as letters at 20 px.

**Seat texts**

| Section | Name | One player | Section | Name | One player |
|---|---|---|---|---|---|
| violin | Violins | Violin | horn | Horns | Horn |
| viola | Violas | Viola | trumpet | Trumpets | Trumpet |
| cello | Cellos | Cello | trombone | Trombones | Trombone |
| contrabass | Contrabasses | Contrabass | tuba | Tuba | Tuba |
| harp | Harp | Harp | timpani | Timpani | Timpani |
| piano | Piano (see below) | Piano | percussion | Percussion | Percussion |
| flute | Flutes | Flute | choir | Choir | Voice |
| oboe | Oboes | Oboe | sound-only | Other sounds | Other sounds |
| clarinet | Clarinets | Clarinet | | | |
| bassoon | Bassoons | Bassoon | | | |

`app/seat-text.ts` makes the texts.

- A seat with one player takes the name in the column "One player". The soloist (3.8) that does
  not sit at a keyboard adds "soloist", for example "Flute soloist", because "Solo flute" would
  make the solo button read "Solo Solo flute". A chamber group of 4.2 names no soloist.
- A seat of the section "piano" takes the name of its first program (`keyboardName()`): programs 0
  to 5 "Piano", 6 "Harpsichord", 7 "Clavinet", 8 "Celesta", 16 to 20 "Organ", 21 and 23
  "Accordion", and 22 "Harmonica". The piano model stays.
- If more than one seat of a section has a name, the name gets the number of the seat in that
  section, from 1: "Violins 1", "Violin 2", "Choir 3". The soloist gets no number, and the other
  seats of its section do not count it.
- The animal line gives the number of players and their species: "5 rabbits", "1 deer", "8 red
  foxes" (`animalText()`). The sound-only seat shows "No animal".
- The source line names the ports (from 0), the channels (1 to 16), and the programs or kits
  (from 0) of the seat (`sourceLine()`): "Port 0, channels 7 and 10, program 47, kit 48". The
  sound-only seat names only its programs and kits (3.7): "Programs 80 and 81". A list of three
  or more items uses commas and "and": "channels 1, 2, and 9".

**Message texts**

| Case | Text |
|---|---|
| Not a valid MIDI file | This file is not a valid MIDI file. |
| Format 2 | This MIDI file uses format 2. The player supports format 0 and format 1 only. |
| More than 4 MB | This file is larger than 4 MB. Select a smaller file. |
| No notes | This MIDI file has no notes. |
| No WebGL2 (a full-page message) | This browser cannot show the orchestra, because it does not support WebGL2. Use a current version of Chrome, Firefox, or Safari. |
| Above the full-page message: the name (24 px) and one line about the app (16 px, dim) | Orchestra (`APP_NAME`) / An orchestra of animals plays your MIDI file. |
| Demo file failure (with a "Try again" button) | The demo did not load. Check the connection. |
| Load failure (with a "Try again" button) | The instruments did not load. Check the connection. |
| Audio failure after the load, for example during play (with a "Try again" button) | An error stopped the music. Try again. |
| Load progress before the file of the first piece shows | Loading |
| Load progress before the list of the preset files is known | Loading instruments |
| Load progress | Loading instruments: {done} of {total} |
| Load progress after a long load, when the sizes are known (megabytes of 1,000,000 bytes, one decimal) | Loading instruments: {done} of {total} ({arrived} of {sum} MB) |
| Second line of the load text while the piece waits for its samples | The music starts after the load. |
| Drop overlay | Drop the MIDI file to play it. |
| First screen, until the first play of the session | An orchestra of animals plays classical music. It also plays your MIDI file. |
| First screen, the button that opens the demo list | Select music |
| First screen, the button that starts the piece in Cinematic mode | Watch as a film |
| Top nav, the button that copies or shares the link of the page | Share |
| Top nav, the links of the pages, with the server | Stage / Discover / Create |
| Bar, on a page of the top nav | Show the stage |
| Over the stage in Free mode, after a change of the view | Reset view |
| Over the stage in Free mode, until the first drag | Drag to look around |
| Demo list, the row of the last file of the user | Your file: {title} |
| Demo list, the search field | Search the music |
| Demo list, the category buttons | All / Full / Chorus |
| Demo list, the tag of an anthem row | Full / Chorus |
| Demo list, no row matches the search | No piece matches the search. |
| End card, the two buttons | Play again / Next: {title} |
| Label above a clicked animal (`PICK_LABEL_MS`) | {seat name}, {animal line} |
| Below the frame of Cinematic mode on a phone in portrait | Turn the phone for a larger film. |
| Status after the link is in the clipboard | The link is copied. |
| Status after the browser did not copy the link | The link did not copy. Copy it from the address bar. |

**Accessibility**

- Each control is a `button`, an `input type="range"`, or a `select`, with an `aria-label`. A demo
  row has the label of its title, its composer, and its spoken length (`demoRowLabel()`). An
  anthem row has the label of its country, its title, its category, and its spoken length.
- Each toggle button has `aria-pressed`. Each tab has `role="tab"` and `aria-selected`.
- The seek bar has an `aria-valuetext`, for example "1 minute 23 seconds of 5 minutes 16 seconds".
- The canvas has `role="img"` and the `aria-label` "An orchestra of animals on a stage".
- Polite `aria-live` regions announce the load progress, the messages, and the title of each new
  piece.
- The focus order is the top nav, the title, the bar, then the drawer. A page that a link of the
  nav shows takes the focus (`tabIndex` -1), so a screen reader starts at its top.
- When a focused play button of the first screen or a focused message goes away, the play button
  of the bar gets the focus. When the drawer closes with the focus in it (Escape, or a selection in
  the sheet of a phone), the drawer button gets the focus. The change to Cinematic mode gives the
  focus to the drawer button only when the focus came into the drawer from the keyboard
  (`closeDrawerForFilm()`). Else the focus goes, so that the bar hides, no tooltip stays on the
  film, and Space pauses. The drawer records the kind of each focus when it comes, because
  Chromium shows a focus from a click as a keyboard focus after the next key press.
- A row of the music list that a click focused shows no focus ring, also after Space or an arrow
  key. A Tab into the list shows the ring.
- In Free mode, the bar stays visible while a control of the bar has the keyboard focus
  (`:focus-visible`), while the pointer is over it, and while the drawer is open. In Cinematic
  mode, the focus or the pointer on the bar or the drawer keeps the bar
  and the drawer, and an open drawer does not (2.3). The title does not hide. The hidden controls
  stay in the focus order.
