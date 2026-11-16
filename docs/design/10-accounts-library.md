# 10. Accounts and library

This section adds accounts, a library of music for each user, links to the music, and a server.
Section 11 adds the score (the sheet music), the editor, and the AI. The prototype
[`prototype/library.html`](../prototype/library.html) shows the screens of both sections with the
tokens of 2.8.

The rounds of 10.13 build sections 10 and 11, and each round makes the text of its part the
current state. Round 1 built the workspace (10.12), the server with its database and the sign-in
(10.7), the routes `config`, `me`, and `dev/sign-in` (10.6), and the local run (10.11). Round 3
built the tables of the pieces (10.5), the routes of the pieces and of the share image (10.6),
the page of a link (10.4), the access checks, the limits, and the admin tool (10.8). Round 4
built the screens of 10.2 with no AI part, the links of 10.3 in the app, the share image of 10.4,
and the privacy page of 10.9. Round 5 built the routes of the revisions, the AI routes, the AI
keys, and the deploy build (10.11). Round 6 built the score editor, the versions, and the AI
screens (11.7, 11.8). The menu "Score" of the editor (11.7) is a plan.

## 10.1 Scope

- **Piece.** A piece is one music item of a library: a title, a composer, an owner, a visibility,
  and one or more revisions.
- **Revision.** A revision is one saved state of a piece: MIDI bytes, and for a score also its
  score text (11.2). The UI says "version". The **head** is the revision that plays.
- **Library.** The library of a user holds the pieces that the user owns.

A user can do these tasks:

1. Sign in with a Google account or a GitHub account, and sign out.
2. Upload a MIDI file into the library, and play each piece of the library on the stage.
3. Rename and delete a piece, and download its MIDI file.
4. Set a piece to private or to public.
5. Copy a link to a piece. A public link opens for each person, with a link preview (Open Graph).
6. See the score of each piece, edit it by hand or with an AI model, and make new music with an AI
   model (section 11).

These rules limit the scope:

- **The player needs no server.** A build with no server shows no account control, and each
  feature of sections 1 to 9 works as before. The build constant `PAWCHESTRA_ACCOUNTS` turns the
  account controls on (10.11). The copy on GitHub Pages and the smoke test use the build with no
  server.
- **No public list.** No page lists the public pieces, and no search finds them. A person needs
  the link. A list needs moderation, which the project does not have.
- **No copy of a piece of another user**, no comments, and no shared editing.
- **A file on the device stays local.** A dropped file plays with no upload (2.1). Only "Upload a
  MIDI file" and "Save to the library" send a file to the server.

## 10.2 Screens

The account controls stand in the tab "Music" of the drawer, because the library is music. The
page has no account button over the stage, so the stage stays clear and Cinematic mode needs no
new rule (2.3).

```text
┌ Drawer ──────────────────────────────┐   ┌ Dialog "Share" ───────────────────────┐
│ [Music] Seats  Settings          [x] │   │ Share                             [x] │
│ ┌──────────┬───────────┐             │   │ [ Private | Public ]                  │
│ │  Demos   │  Library  │             │   │ Each person with the link can open    │
│ └──────────┴───────────┘             │   │ this music.                           │
│ (F) Dev Fox              [Account v] │   │ [ https://…/m/7k2m9x4q8r1t ] [Copy]   │
│ ──────────────────────────────────── │   │ Public name (optional) [ Fox      ]   │
│ Spring walk                 0:48 [⋯] │   │ ┌ Share image ─────────┐              │
│ Private · Score                      │   │ │ (1200 × 630 preview) │ [Use the     │
│ Sonata in C            ▂▅▃  3:20 [⋯] │   │ └──────────────────────┘  current     │
│ Public · MIDI file                   │   │                           view]       │
│ ──────────────────────────────────── │   └───────────────────────────────────────┘
│ [ Upload a MIDI file ]               │
│ [ Make music with AI ]               │
└──────────────────────────────────────┘
```

**Music tab.** With accounts, the top of the tab has the switch "Demos" and "Library", a
segmented control of 2.8. "Demos" shows the demo list and the file button of 2.8. "Library" shows
the library. The switch keeps its value while the page lives. The hash `#library` opens the
drawer at "Library".

**Library, signed out.** The heading "Your library", one line of text, and the button "Sign in".

**Sign-in dialog.** A modal dialog of 2.8 with one button for each provider that the server has
(`ServerConfig.providers`): "Continue with Google" and "Continue with GitHub". Each button shows
the mark of its provider. The GitHub mark of 2.8 has `--github-mark`. The Google "G" has its
standard colors, as the brand rules of Google ask (`assets/google-g/README.md`). A click sends
the browser to the provider. The provider sends the browser back to the same path with the hash
`#library`. On a local server, the dialog also shows "Dev sign-in: Fox" and "Dev sign-in: Bear"
(10.7). The last line links to `/privacy`.

**Library, signed in.**

- **Head row.** A disc with the first letter of the name, the name, and the button "Account". The
  disc has no photo, because a photo of Google or GitHub loads from a different site (2.7).
- **Rows.** A row has the layout of a demo row (2.8): the title, a second line, the level meter of
  the current row, and the length. The second line gives the visibility and the kind of the head:
  "Private · Score" or "Public · MIDI file". A click plays the piece and writes its link into the
  address bar (10.3). The newest change comes first.
- **Row menu.** The button "More actions for {title}" opens a menu: "Share", "Edit the score"
  (11.7), "Rename", "Download the MIDI file", and "Delete". "Rename" makes the title of the row a
  text field: Enter saves it, and Escape cancels. "Delete" opens a dialog that names the piece.
- **Buttons.** "Upload a MIDI file" and "Make music with AI" (11.8) stand below the list, as the
  file button stands below the demo list. A line below them tells that the file goes to the
  server.
- **States.** The load shows "Loading your library". A failure shows its text with "Try again".
  An empty library shows one line that names the two buttons.

**Account menu.** The button "Account" opens a menu. Its head shows the name and the email
address. Its items are "Public name", "AI keys" (11.8), "Sign out", and "Delete account". "Public
name" opens a dialog with the name field of the dialog "Share". "Delete account" opens a dialog,
and its red button deletes the user with each piece.

**Upload.** "Upload a MIDI file" opens the file dialog with `MIDI_FILE_TYPES`. The page checks the
file with the file rules of 3.3 and with `LIMITS.uploadBytes` before the request, so a bad file
costs no upload. A row "Uploading {file name}" shows during the request. Then the piece plays, and
its row is the current row. After a file of the device plays (2.8), its row "Your file: {title}"
shows the button "Save to the library", which uploads that file. A signed-out user gets the
sign-in dialog first. A sign-in at a provider leaves the page, so the user selects the file again
after it.

**Share.** The dialog has four parts.

- **Visibility.** The segmented control "Private" and "Public", with one help line for each
  value. A change to "Public" needs the checkbox "I have the right to share this music." and the
  button "Make public", and the help line of "Public" shows above them. A change to "Private"
  acts at once. The dialog keeps its top edge and grows down when the checkbox shows, so that it
  does not jump.
- **Link.** A read-only field with the link (10.3) and the button "Copy link" with the status
  line of 2.8. A touch device gets the share sheet of the system (`shareLink()`, 2.2). While the
  piece is private, a line tells that the link opens only for the owner.
- **Public name.** A text field. The name shows with each public piece of the user. With no
  name, a public piece shows no person. The account name of Google or GitHub is the real name of
  most users, so the app never shows it to a different person.
- **Share image.** A preview of the image of 10.4 and the button "Use the current view".

A change to public that an agent asks for (12.5) opens a separate dialog of the agent chip. It
holds only the visibility part: the help line, the checkbox, and "Make public", with the same
texts of `LIBRARY_TEXTS`. The agent asks for one change, so the dialog shows no link, no public
name, and no share image. Thus the user answers one question, and the chunk `agent` loads no
code of the dialog "Share".

**A link opens.** The first screen shows the piece as it shows a demo. The title paints with the
first paint (10.4), and the large play button starts the piece. The second title line is the
composer. With a public name, it is "{composer} · Shared by {public name}", or "Shared by {public
name}" with no composer. A link with no piece for this user shows the default demo and one
message. The end card of a piece of a library shows only "Play again", as for a file (2.8).

**Phone.** The library is in the sheet of the drawer, and a selection closes the sheet (2.8). A
dialog fills the width. Each control keeps 44 px, also the field of "Rename". Each text field has
a font of 16 px on a touch screen, because Safari on iOS zooms the page into a smaller font.

**Keyboard and accessibility.**

- The switch, each row, and each button are `button` elements. The row menu and the account menu
  follow the menu button pattern of WAI-ARIA. The button has `aria-haspopup="menu"` and
  `aria-expanded`. The arrow keys move between the items, and Escape goes back to the button.
- A row has the label "{title}, {visibility}, {kind}, {spoken length}".
- Each dialog is a `ModalDialog` of 2.8, so the focus goes in and comes back.
- A polite live region tells each result: the upload, the copy of the link, and the change of the
  visibility.
- A text field never loses its text at a failure.

**Built parts.** `LibraryPanel` of `library/panel.ts` holds the states, the head row, the rows,
and the upload. `Menu` of `library/menu.ts` is the menu button pattern, and `library/dialogs.ts`
holds the sign-in dialog, the dialog "Share", the dialogs that ask before a delete, and the field
of the public name. The chunk `editor` (10.10) holds the score editor and the dialogs "Make music
with AI" and "AI keys" (`library/editor/`, 11.7, 11.8). The panel makes them at the first use,
and gives them an `EditorContext`: the host, the AI facts of `/api/config` and `/api/me`, and the
changes of the list.

- **Session.** The panel reads `/api/config` and `/api/me` at its first show, and then the list.
  An answer `signed-out` to a later request shows "Your session ended. Sign in again." and the
  signed-out library.
- **Meter.** The current row takes the level meter of the demo list (`DemoList.meter`).
- **Rename.** A move of the focus also saves the title. A failed save shows the field again with
  the new text.
- **Save to the library.** The file that plays gives its bytes and its score, so the stage only
  takes the new title and the link. A user with no session gets the sign-in dialog, and selects
  the button again after the sign-in.
- **Share image.** The first change to "Public" makes the image only for the piece on the stage.
  "Use the current view" for another piece opens it on the stage first, with no play.
- **Live regions.** The help line of the visibility and the status line of "Copy link" are polite
  live regions. The title of the page (2.8) reads an uploaded piece when it shows.
- **Delete.** A delete of the piece on the stage keeps the music, and the address goes back to
  the start page.

**Texts**

| Case | Text |
|---|---|
| Music tab, the switch | Demos / Library |
| Library, signed out | Your library / Sign in to save MIDI files, to make music with AI, and to share a link. / Sign in |
| Sign-in dialog, the buttons | Continue with Google / Continue with GitHub |
| Sign-in dialog, a local server | Dev sign-in: Fox / Dev sign-in: Bear / Only a local server shows the dev sign-in. |
| Sign-in dialog, the last line | The sign-in sets a cookie for your session. Read the privacy page. |
| Sign-in dialog, no provider | The sign-in is not set up on this server. |
| A sign-in that did not finish | The sign-in did not finish. Try again. |
| Library, load | Loading your library |
| Library, load failure (with "Try again") | The library did not load. Check the connection. |
| Library, empty | Your library is empty. Upload a MIDI file, or make music with AI. |
| Library, the buttons | Upload a MIDI file / Make music with AI |
| Library, below the buttons | An uploaded file goes to the server. It is private until you share it. |
| Second line of a row | {Private or Public} · {MIDI file or Score} |
| Row menu | Share / Edit the score / Rename / Download the MIDI file / Delete |
| Row "Your file", the button | Save to the library |
| Upload, the row | Uploading {file name} |
| Upload, a large file | This file is larger than 1 MB. The library keeps files of at most 1 MB. |
| Upload, failure | The upload did not finish. Check the connection. |
| Library at its limit | Your library is full. Delete music to add more. |
| Delete dialog | Delete "{title}" and all its versions? You cannot undo this. / Delete / Cancel |
| Account menu | Public name / AI keys / Sign out / Delete account |
| Delete account dialog | Delete your account and all your music? You cannot undo this. / Delete account / Cancel |
| Share, the values | Private: Only you can open this music. / Public: Each person with the link can open this music. |
| Share, the change to public | I have the right to share this music. / Make public |
| Share, a private link | The link opens only for you while the music is private. |
| Share, the name | Public name (optional) / It shows with your public music. With no name, the music shows no person. |
| Share, the image | Share image / Use the current view / The image shows in the preview of the link. |
| A link with no piece for this user | No music is at this link. It can be private or deleted. |
| A session that ended | Your session ended. Sign in again. |
| A server failure | The server did not answer. Try again. |

## 10.3 Links

A piece has the link `<site>/m/<id>`, for example `https://www.pawchestra.com/m/7k2m9x4q8r1t`.

- **Path.** The link is a path, because a crawler does not send a hash to the server. The server
  writes the Open Graph tags of 10.4 for each path. `PIECE_PATH` of `app/piece-link.ts` is `/m/`.
- **Id.** The id has 12 characters of the lower-case Crockford base 32 alphabet
  (`PIECE_ID_ALPHABET` of `library/api.ts`). `newPieceId()` of `packages/server/src/ids.ts` takes
  the low 5 bits of each of 12 bytes from the random source of the system. The id holds 60 bits,
  so a person cannot guess an id. Lower case only keeps a typed link correct. `PIECE_ID_PATTERN`
  lets the server and the page refuse each other text before a request.
- **Head.** The link always plays the head. A link to an old revision does not exist, because a
  shared link must show what the owner shows.
- **Options.** `#film=1` starts Cinematic mode as for a demo (2.2): `/m/<id>#film=1`.
- **Address bar.** A selection writes the link of the piece with `history.replaceState()`
  (`pieceLink()`). A demo writes `/#demo=<id>`, a piece of a library writes `/m/<id>`, and a file
  of the device writes `/`. Thus "Copy link" of the settings (2.2) gives the link of each piece.
- **Read.** `linkTarget()` reads the path and the hash at the start and at `popstate`. A path
  `/m/<id>` wins over a hash `demo`. `App.openLink()` then loads the piece with
  `library/piece-client.ts`. A link with no piece shows the default demo, writes its hash, and
  shows the message of 10.2. `index.html` does not preload the default demo on a `/m/` path, and
  it keeps the title lines of the server.
- **Library hashes.** `#library` (`LIBRARY_HASH`) opens the drawer at "Library", and
  `#sign-in-error` (`SIGN_IN_ERROR_HASH`) also shows "The sign-in did not finish. Try again."
  The app reads them after the first piece shows, because a new piece clears the message, and
  then removes them from the address.
- **Page title.** "{title}, {composer} · Pawchestra", or "{title} · Pawchestra" with no composer
  (`pageTitle()`).
- **Static build.** A build with no server has no `/m/` path. Its demo links stay hash links.

## 10.4 Open Graph

The server answers `GET /m/<id>` with the HTML of the start page and new share tags
(`pieceHtml()` of `packages/server/src/page/piece-html.ts`).

- **Template.** The template is the built `index.html`. Two comment pairs mark the parts that the
  server replaces. `<!--share-->` and `<!--/share-->` stand around the title, the description,
  the canonical link, the Markdown link, and the Open Graph and Twitter tags of 7.4. The theme
  color, the icons, and the manifest stand above the block. `<!--title-->` and `<!--/title-->`
  stand around the two title lines of the header (2.8). The server writes each block again from
  the piece, and the marks stay. A template with no pair of marks gives the status 500.
- **Template source.** `routes/page.ts` gets a `TemplateSource` (`page/template.ts`).
  `devTemplate()` reads `<BETTER_AUTH_URL>/index.html` from the dev server of Vite at each
  request, so the page has the values of `INDEX_VALUES` and a change of `index.html` shows at
  once. `fileTemplate()` reads a built file one time, for the function (10.11).
- **Tags of a public piece.** `og:title` and the title are the page title of 10.3, from
  `pageTitle()` of `app/page-title.ts` with the title lines of a demo. `og:url` and the canonical
  link are the link, on the origin of `BETTER_AUTH_URL`. The description is "{composer}. Shared by
  {public name}. An orchestra of animals plays this music in your browser.", with no sentence
  for a missing value. `og:image` is the share image of the piece with its time as the query `v`,
  or `SHARE_IMAGE` (7.4) for a piece with no image. The size is `SHARE_IMAGE_SIZE`, and
  `twitter:card` is `summary_large_image`. The page has no Markdown link, because the Markdown
  copy tells about the start page.
- **Title lines of a public piece.** The first line is the title. The second line is "{composer}
  · Shared by {public name}", with no part for a missing value (`sharedLine()`, 10.2).
- **Other pieces.** A private piece and a missing id get the same answer, also for the owner:
  the tags of the start page, empty title lines, and the status 404. The route reads no session.
  A crawler sends no cookie, and one answer for both cases tells nobody that a private id
  exists. The app then loads the piece with the session of the owner, or shows the default demo,
  and writes the title. Each other path under `/m/` gets the same answer.
- **No index.** Each `/m/` page has `<meta name="robots" content="noindex">` at the end of the
  share block, because the project has no moderation for pages that a search engine lists.
- **Escape.** Each value goes through `escapeHtml()` of `tools/site-pages.ts`, in a tag text and
  in an attribute.
- **Cache.** A public page sends `Cache-Control: public, max-age=60`. Each other answer sends
  `private, no-store`.

**Share image of a piece.** The browser of the owner makes the image, because only a browser
draws the stage with its cast. A server image would need a rasterizer and a font for each script
of a title.

- `shareImage()` of `library/share-image.ts` renders one frame of the stage. In the same task,
  it draws the canvas into a 2D canvas of 1200 × 630 with a cover fit of the frame of the camera
  (`StageScene.frame`). The crop stays inside the canvas, because the frame of an open drawer
  moves to the left. Thus the user frames the image with the camera of Free mode.
- On top, it draws a shade from the top (`--title-shade`), and the paw and the wordmark in
  `--accent` (`WORDMARK_PATH`). Then it draws the title in `--font-serif` and the composer. The
  system fonts draw each script.
- It writes a JPEG and lowers the quality in the steps of `JPEG_QUALITIES` until the file fits
  `LIMITS.shareImageBytes`.
- The first change to "Public" makes the image, and "Use the current view" makes it again.
- The server accepts only a JPEG of exactly `SHARE_IMAGE_SIZE` from the owner. `jpegSize()` of
  `packages/server/src/jpeg.ts` reads the size from the frame header of the file, with no image
  library. Each other body gives 400 `invalid`. The server serves the image with
  `X-Content-Type-Options: nosniff` and the time of the image as the `ETag`. A public piece sends
  `public, max-age=60`, as its page does, and the owner of a private piece gets
  `private, no-cache`.

## 10.5 Data

The database is PostgreSQL. `packages/server/src/db/schema.ts` holds the tables for Drizzle. The
five tables of better-auth (`user`, `session`, `account`, `verification`, `rate_limit`) come from
its schema tool (10.7). Each time is a `timestamptz`. Each foreign key deletes its rows with the
parent row, except `ai_usage.user_id`, which becomes null.

| Table | Fields | Notes |
|---|---|---|
| `user` | the fields of better-auth, and `public_name` (text, null) | The server stores no photo URL. |
| `piece` | `id` (text, key), `owner_id` (user), `title`, `composer`, `visibility`, `head_number` (int), `kind`, `duration_sec` (int), `share_image` (bytea, null), `share_image_at` (null), `created_at`, `updated_at` | `kind` and `duration_sec` copy the head, so the list needs no join. |
| `revision` | `piece_id`, `number` (int, from 1), `kind`, `origin`, `parent` (int, null), `note` (text), `midi` (bytea), `score_text` (text, null), `created_at` | The key is (`piece_id`, `number`). `score_text` is set for the kind `score`. |
| `ai_key` | `user_id`, `provider`, `nonce` (bytea), `secret` (bytea), `last4` (text), `updated_at` | The key is (`user_id`, `provider`). `secret` holds the encrypted key and its 16-byte tag. 11.8 gives the encryption. |
| `ai_usage` | `id` (int identity), `user_id` (null), `account_key` (text), `provider`, `model`, `key_source`, `task`, `input_tokens`, `output_tokens`, `calls`, `result`, `created_at` | One row for each AI request. `account_key` is the HMAC of the email address (11.8). `key_source` is `user`, `server`, or `fake`. `task` is `generate` or `edit`. `result` is `running`, `ok`, `invalid`, `error`, or `stopped`. The limits of 11.8 count these rows. |
| `rate_bucket` | `key` (text, key), `window_start`, `count` | A fixed window counter for the write limits of 10.8. |
| `rate_limit` | `id` (text, key), `key` (text, unique), `count`, `last_request` (bigint, ms) | The rate limit of better-auth (10.7). `key` is the IP address and the path. |

```typescript
/** Who can open a piece. */
type Visibility = 'private' | 'public';
/** What a revision holds: the bytes of a MIDI file, or a score text with its MIDI bytes (11.5). */
type RevisionKind = 'midi' | 'score';
/** How a revision came. */
type RevisionOrigin = 'upload' | 'manual' | 'ai-generate' | 'ai-edit' | 'restore';
```

- **Bytes in the database.** The MIDI bytes and the share image are `bytea` values. The largest
  demo file has 236 kB, so the rows stay small. One store gives one access check for the fields
  and the bytes, and the local database needs no second service.
- **MIDI bytes of each revision.** A revision of the kind `score` also stores the MIDI bytes that
  the server made from its text (11.4). Thus a link plays with no score engine, and a later
  change of the converter does not change saved music.
- **No silent loss.** A save adds a revision and never changes one. Only the owner deletes a
  revision, with a dialog (11.7).
- **Two values of the visibility.** `private` and `public` are the values, with `private` as the
  default. A third value such as "unlisted" has no effect while no page lists the pieces (10.1).
- **Built columns.** The migration `drizzle/0001_library.sql` adds `piece`, `revision`, and
  `rate_bucket`. A bytes column is a custom type of Drizzle for `bytea`. `composer` and `note` are
  empty texts by default. The index `piece_owner_updated_idx` on (`owner_id`, `updated_at`) serves
  the list. `revision.parent` has no foreign key. A row of `rate_bucket` has no foreign key: its
  key holds the user id, and the next window writes over it. The migration `drizzle/0002_ai.sql`
  adds `ai_key` and `ai_usage` with the index `ai_usage_source_created_idx`. The migration
  `drizzle/0003_usage_account.sql` adds `account_key` with the index
  `ai_usage_account_created_idx`, and keeps a usage row with a null `user_id` after a delete. The
  migration `drizzle/0004_rate_limit.sql` adds `rate_limit`.
- **No image in a list.** `PIECE_COLUMNS` of `access.ts` reads each field of `piece` and the flag
  `hasShareImage` in place of the image bytes. Thus a list of 100 pieces and each access check read
  no image. Only `GET .../share.jpg` reads the bytes.

`LIMITS` of `src/library/api.ts` holds the limits. The server refuses a request above a limit,
and the page checks the same limit first. `AI_LIMITS` of the same file holds the limits of 11.8.

| Constant | First value | Reason |
|---|---|---|
| `uploadBytes` | 1,000,000 | About four times the largest demo. The local player keeps `MAX_FILE_BYTES` (3.3). |
| `pieces` | 100 for each user | The list has no paging. |
| `revisions` | 50 for each piece | The versions list has no paging. |
| `userBytes` | 50,000,000 for each user | The sum of the MIDI bytes and the score texts. |
| `scoreChars` | 400,000 | The score text of a symphony movement has about 160,000 characters (11.3). |
| `titleChars`, `noteChars`, `nameChars` | 120, 500, 40 | The title and the composer, the note of a revision, and the public name. |
| `shareImageBytes` | 400,000 | A JPEG of 1200 × 630 at a good quality. |
| `bodyBytes` | 1,500,000 | The largest request: an upload as base64 text. |

## 10.6 HTTP API

All routes are under `/api` on the origin of the site. A body is JSON unless the table says
bytes. The session cookie identifies the user. `src/library/api.ts` holds the types of each body,
and the server and the page import them, so the two sides cannot differ. It also holds `Problem`
(11.4), because an error body gives it: `notation/` imports the type from there. `MeUser`,
`MeUpdate`, `DevSignInRequest`, `AiModelInfo`, `PieceList`, `PieceUpload`, and `PieceUpdate` name
the inline types of the block and the table below. The types of 11.5, 11.7, and 11.8 are also
there: `ScoreAnswer`, `RevisionList`, `ScoreSave`, `RevisionRestore`, `SaveRequest`, `AiKeyInfo`,
`AiKeyList`, `AiKeySave`, `GenerateRequest`, `EditRequest`, `EditScope`, `AiEvent`, `AiPhase`,
`AiErrorCode`, `AI_LIMITS`, `AI_PROVIDERS`, and `AI_BAR_COUNTS`.

```typescript
interface PieceSummary {
  id: string;
  title: string;
  composer: string;
  visibility: Visibility;
  /** The kind and the number of the head. */
  kind: RevisionKind;
  revision: number;
  durationSec: number;
  hasShareImage: boolean;
  /** ISO 8601. */
  updatedAt: string;
}

interface PieceDetail extends PieceSummary {
  /** True if the caller owns the piece. */
  owner: boolean;
  /** The public name of the owner, or `null`. */
  sharedBy: string | null;
}

interface RevisionInfo {
  number: number;
  kind: RevisionKind;
  origin: RevisionOrigin;
  parent: number | null;
  note: string;
  createdAt: string;
}

interface Me {
  user: { id: string; name: string; email: string; publicName: string | null } | null;
  /** The AI keys of the user, with the last four characters only (11.8). */
  keys: { provider: AiProvider; last4: string }[];
  /** The free AI requests that remain today, or 0 with no server key (11.8). */
  freeLeft: number;
}

interface ServerConfig {
  providers: ('google' | 'github')[];
  devSignIn: boolean;
  ai: { serverKey: boolean; models: { id: string; label: string }[]; defaultModel: string };
}

interface ApiError {
  error: { code: ErrorCode; message: string; fileError?: FileError; problems?: Problem[] };
}
```

| Route | Who | Request | Answer |
|---|---|---|---|
| `GET /api/config` | all | | `ServerConfig` |
| `GET`, `POST /api/auth/*` | all | the routes of better-auth (10.7) | |
| `POST /api/dev/sign-in` | all, local server only | `{ user: 'fox' \| 'bear' }` | 204 with the session cookie |
| `GET /api/me` | all | | `Me` |
| `PATCH /api/me` | user | `{ publicName: string \| null }` | `Me` |
| `DELETE /api/me` | user | | 204, and the cookie goes |
| `GET /api/pieces` | user | | `{ pieces: PieceSummary[] }`, the newest change first |
| `POST /api/pieces` | user | `{ fileName: string; midi: string }` (base64) | 201 `PieceDetail` |
| `GET /api/pieces/:id` | reader | | `PieceDetail` |
| `PATCH /api/pieces/:id` | owner | `{ title?, composer?, visibility? }` | `PieceDetail` |
| `DELETE /api/pieces/:id` | owner | | 204 |
| `GET /api/pieces/:id/midi` | reader | | the MIDI bytes of the head (`audio/midi`) |
| `GET /api/pieces/:id/score` | reader | | `{ revision: number; kind: RevisionKind; text: string \| null }` |
| `PUT /api/pieces/:id/share-image` | owner | JPEG bytes | 204 |
| `GET /api/pieces/:id/share.jpg` | reader | | the JPEG |
| `GET /api/pieces/:id/revisions` | owner | | `{ revisions: RevisionInfo[] }` |
| `POST /api/pieces/:id/revisions` | owner | 11.7 | 201 `PieceDetail` |
| `GET /api/pieces/:id/revisions/:n/midi`, `.../score` | owner | | as the routes of the head |
| `DELETE /api/pieces/:id/revisions/:n` | owner | | 204. The head gives 409. |
| `GET /api/ai/keys` | user | | `AiKeyList` |
| `PUT /api/ai/keys/:provider` | user | `{ key }` (11.8) | `AiKeyInfo` |
| `DELETE /api/ai/keys/:provider` | user | | 204 |
| `POST /api/ai/generate`, `POST /api/ai/edit` | user | 11.8 | an event stream |
| `GET /m/:id` | all | | the HTML of 10.4 |

- **Reader.** The owner reads each of the pieces of the owner. Each other caller, also with no
  session, reads only a public piece.
- **Built routes.** `routes/pieces.ts` serves the list, the upload, the read, the update, the
  delete, and the MIDI bytes of the head. `routes/share-image.ts` serves the share image, and
  `routes/page.ts` serves `/m/`. `routes/revisions.ts` serves the score and the revisions,
  `routes/keys.ts` the AI keys, and `routes/ai.ts` the AI requests.
- **Upload.** The steps are in this order: the session, the write limits (10.8), the schema, the
  file name, the size of the base64 text, the decode, `buildScore()` with the section size `auto`
  (3.3), `LIMITS.pieces`, and `LIMITS.userBytes`. The title comes from `fileTitle()` (8.2): the
  sequence name, or the file name with no extension. The composer is always empty, because the
  second line of `fileTitle()` is the file name, and a link would show it to each person. The
  piece is private, and its first revision has the kind `midi` and the origin `upload`.
  `durationSec` is the rounded length of the score.
- **Update.** A `PATCH` changes only the fields that it gives, and it sets `updatedAt`. A title
  that is empty after the clean of 10.8 gives 400 `invalid`. A composer can be empty.
- **MIDI answer.** The answer has an `ETag` of the revision number, `Cache-Control: private,
  no-cache`, `nosniff`, and `Content-Disposition: attachment` with the title as the file name. A
  request with the same `If-None-Match` gets 304. "Download the MIDI file" reads this route.
- **Score answer.** `text` is `null` for the kind `midi`. The page then makes the text from the
  MIDI bytes (11.3).
- **JSON for the upload.** One body form for each write keeps the client and the checks simple. A
  file of 1 MB is 1.4 MB as base64 text, below the 4.5 MB body limit of a Vercel function.

| Status | `code` | Case |
|---|---|---|
| 400 | `invalid` | A body that does not match its schema, or a share image that is not a JPEG of `SHARE_IMAGE_SIZE`. `message` names the field. |
| 401 | `signed-out` | The route needs a user. |
| 404 | `not-found` | No piece for this caller: a missing id, or a piece that the caller cannot read. |
| 409 | `conflict` | The parent of a save is not the head (11.7), or a delete of the head. |
| 409 | `limit` | A limit of `LIMITS` for the user. |
| 413 | `too-large` | A body above `LIMITS.bodyBytes`, or bytes above their limit. |
| 422 | `file` | The file rules refuse the MIDI bytes. `fileError` gives the reason of 3.3. |
| 422 | `score` | The score text has problems. `problems` lists them (11.4). |
| 429 | `rate` | A rate limit (10.8, 11.8). |
| 500 | `server` | Each other failure. The message holds no detail of the server. |

The page shows its own text for each code (10.2, 11). `message` is for a developer.

## 10.7 Auth

The server uses better-auth with its Drizzle adapter (`createAuth()` of
`packages/server/src/auth.ts`). The page uses no client library of better-auth: three `fetch`
calls do the work (`library/auth-client.ts`), so the lazy chunk stays small.

| Step | Request |
|---|---|
| Sign in | `POST /api/auth/sign-in/social` with `{ provider, callbackURL, errorCallbackURL }`. The answer gives the URL of the provider, and the page goes there. |
| Come back | The provider calls `GET /api/auth/callback/<provider>`. better-auth sets the cookie and sends the browser to `callbackURL`: the path of the page with `#library`. A failure goes to the same path with `#sign-in-error`. A callback with an expired or unknown state has no path, so it goes to `/#sign-in-error` (`SIGN_IN_ERROR_URL`). |
| Sign out | `POST /api/auth/sign-out`. |

- **Providers.** `socialProviders` holds Google only with `GOOGLE_CLIENT_ID` and
  `GOOGLE_CLIENT_SECRET`, and GitHub only with `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. The
  scopes are the defaults: the name and the email address. The redirect URL of each OAuth client
  is `<site>/api/auth/callback/<provider>`.
- **One user for one email address.** `account.accountLinking` trusts only Google, because Google
  gives only verified addresses. A GitHub account can hold an address that nobody verified, so a
  GitHub sign-in joins an existing user only when GitHub marks the address as verified. Thus a
  sign-in with Google and a later sign-in with GitHub at the same verified address give one user.
- **Least data.** The app calls no API of a provider. Thus database hooks remove the access
  token, the refresh token, and the ID token before the server writes an `account` row, and
  `account.updateAccountOnSignIn` is off. The hooks also keep the photo URL of the user, the IP
  address, and the user agent of a session empty. `telemetry` is off.
- **Session.** One cookie, `pawchestra.session_token` (`advanced.cookiePrefix`): `HttpOnly`,
  `SameSite=Lax`, and the path `/`. In production, `advanced.useSecureCookies` adds `Secure`, and
  better-auth then adds the prefix `__Secure-` to the name. The session lasts 30 days, and a use after one day renews it
  (`session.expiresIn`, `session.updateAge`). The cookie cache is off, so a sign-out and a
  deleted account end each session at the next request.
- **Additional field.** `user.additionalFields.publicName` adds the field to the schema, with
  `input: false`. Only `PATCH /api/me` writes it.
- **Origin check.** better-auth refuses a write from an origin outside `trustedOrigins`: the
  value of `BETTER_AUTH_URL`. The `csrf()` middleware of Hono refuses a form body from a different
  origin with 403. A JSON body from a different origin needs a CORS preflight, which the server
  does not answer. The cookie is `SameSite=Lax`, so a form of a different site sends no cookie.
- **Rate limit.** The rate limit of better-auth is on in production, and off in the dev entry.
  Its rule for a sign-in path is 3 requests in 10 seconds for one IP address and path. It reads
  the address from `x-forwarded-for`, which Vercel writes (`advanced.ipAddress.ipAddressHeaders`).
  The option `disableIpTracking` stays off, because it turns off the rate limit too. The store is
  the table `rate_limit` (`storage: 'database'`), because a memory store counts the requests of
  one function instance only.
- **Schema.** `db/schema.ts` holds the five tables of better-auth 1.7 (10.5) in snake_case
  columns. The tables come from the context of better-auth (`auth.$context.tables`),
  which needs no download of a CLI. A probe compares the two after an update of better-auth.
  `drizzle-kit generate` writes the SQL of `drizzle/` (`db:generate`).
- **Delete.** `DELETE /api/me` deletes the `user` row in one transaction. The foreign keys remove
  the sessions, the accounts, the pieces, the revisions, and the AI keys. The usage rows stay
  with a null `user_id`, so a delete does not reset the AI limits of 11.8.

**Dev sign-in.** A machine with no OAuth client still needs a user, so that a person and an agent
can check each screen. `PAWCHESTRA_DEV_SIGN_IN=1` turns on `emailAndPassword` of better-auth and
the route `POST /api/dev/sign-in` (`routes/dev-sign-in.ts`). The route signs in one of two fixed
users of `DEV_USERS`, "Dev Fox" and "Dev Bear", with `auth.api.signInEmail()`. When that gives
401, it makes the user with `auth.api.signUpEmail()`, which also signs in. It gives the cookie of
that answer to the browser. Two users let a check prove that Bear cannot read a private piece of
Fox. `readEnv()` of `env.ts` refuses the variable for the production entry (10.11), so production
never has a password sign-in.

## 10.8 Security

- **Access check on each read.** `readablePiece(db, id, userId)` of `access.ts` gives a piece
  only to its owner, or to each caller when it is public. `ownedPiece()` gives it only to its
  owner. Each route of a piece calls one of the two before it reads a field or a byte. A piece
  that the caller cannot read gives 404, as a missing id does.
- **Ids.** `readablePiece()` and `ownedPiece()` refuse an id that does not match
  `PIECE_ID_PATTERN` before they query, with the answer of a missing id.
- **Uploads.** The MIDI bytes go through `buildScore()` with each file rule of 3.3. The size
  check comes before the decode. The server stores the bytes as they came, and it never runs or
  renders them.
- **Body size.** The `bodyLimit()` middleware of Hono refuses a body above `LIMITS.bodyBytes`
  before the route reads it.
- **Schemas.** A zod schema checks each JSON body. A title, a composer, a note, and a public name
  lose their control characters and their outer spaces, and keep at most their limit.
- **Write limits.** A user makes at most `WRITE_LIMITS.perMinute` writes and
  `WRITE_LIMITS.uploadsPerHour` uploads (`limits.ts`). Each write route of a piece counts: the
  upload, the update, the delete, and the share image. A fixed window counter of `rate_bucket`
  counts them with one `INSERT ... ON CONFLICT` statement, and a refused request counts too. A
  save, a restore, and the delete of a revision count, and so do the save and the removal of an AI
  key. AI requests have their own limits (11.8). The count of the database also holds on a host
  that starts many function instances.
- **Library limits.** `LIMITS.pieces` and `LIMITS.userBytes` count in the transaction of the
  write: the upload, the save of a generated piece, and a save or a restore of a revision.
  `lockLibrary()` of `limits.ts` first takes `pg_advisory_xact_lock` of the user, then counts.
  Thus two parallel writes cannot both pass a limit, also on several instances. The lock has the
  user id as its key, so two users do not wait for each other.
- **Cross-site scripting.** The page writes each text of a user with `textContent` (`setText()`
  of `ui/dom.ts`), never as HTML. The server writes a title only through `escapeHtml()` (10.4).
  A warning text of the score engine holds a part of the score text (11.4), so the page never
  puts it into the DOM as HTML.
- **Bytes of a user.** The MIDI answer is an attachment. The share image is a JPEG that the
  server checked. Both send `nosniff`.
- **Secrets.** An AI key is stored encrypted, and no route returns it (11.8). A log line holds no
  key, no cookie, and no email address.
- **Rights.** A user is responsible for the music that the user shares, and the dialog "Share"
  asks for the right to share. `/about` names the contact page for a report (7.4). The project
  owner removes a piece or a user with `pnpm --filter @pawchestra/server admin` (`admin.ts`):
  `show-piece <id>`, `delete-piece <id>`, and `delete-user <email>`. The tool opens the database
  of `DATABASE_URL`, or PGlite, applies no migration, and prints no email address.

## 10.9 Privacy

2.7 stays true for a visitor who does not sign in: no cookie, and no request with personal data.
An account adds these facts, and `PRIVACY` of `tools/site-pages.ts` tells them.

| Data | Where | Why |
|---|---|---|
| Name and email address from Google or GitHub | the table `user` | To show the name to the user, and to join two sign-ins of one person. |
| Public name | the table `user` | The user sets it. It shows with public pieces. |
| Session cookie | the browser, and the table `session` | To keep the user signed in for 30 days. |
| MIDI files, score texts, share images | the tables `piece` and `revision` | The library. |
| AI keys of the user | the table `ai_key`, encrypted | To call the AI service for the user. |
| AI requests: an HMAC of the email address, the model, the tokens, and the time | the table `ai_usage` | To count the AI limits of 11.8, also after a delete of the account. |
| IP address of a request to `/api/auth/` | the table `rate_limit`, until better-auth deletes the rows of past windows | To stop a flood of sign-in requests (10.7). |
| AI prompts and score texts | the AI service that the user selects (11.8) | To make or change music. The request holds no name and no email address. |

- The sign-in sends the browser to Google or to GitHub, and that site gets the request of the
  browser. The app loads nothing from these sites on any other page.
- "Delete account" removes each row of the user at once. Only the usage rows stay, with no user
  id and with the HMAC of the email address, which only the server can join with an address.
- The privacy page replaces "It has no account and no sign-in." with these facts. It replaces
  "It sets no cookies." with "It sets a cookie only after you sign in.". The section "Your MIDI
  files" says that a file stays in the browser until the user uploads it.
- Vercel Web Analytics counts a page view for each `/m/<id>` path. The id names no person.

## 10.10 First download

The first download (7.2) grows by at most 3 kB after gzip. It gets only the parts that show
before a click. These are the switch of the tab "Music", the button and the key of the sheet
music (11.6), `app/piece-link.ts`, and the `import()` calls. A commit states its size change
(7.2).

| Chunk | Holds | Loads at |
|---|---|---|
| `library` | `src/library/`: the chunk `panel` (the panel, the menus, the dialogs, the share image, and `library.css`), the chunk `piece-client`, and their common chunk with `api.ts`, `client.ts`, and `texts.ts` | The first show of "Library", `#library`, or "Save to the library". A `/m/` path loads only `piece-client` and the common chunk. |
| `sheet` | `src/sheet/`, `src/notation/`, and abcjs (149 kB after gzip) | The first use of "Sheet music" or of the editor (11.6) |
| `editor` | `src/library/editor/`: the score editor with the versions and the AI panel, the dialogs "Make music with AI" and "AI keys", and `editor.css`. It shares `sheet/sheet.ts`, `notation/`, and abcjs with the chunk `sheet` through a common chunk. | "Edit the score", "Make music with AI", or "AI keys" (11.7, 11.8) |

- A `/m/` path loads only `library/piece-client.ts` before the first frame of the piece: two
  requests at the same time give the piece and its MIDI bytes. The panel loads when the drawer
  shows it.
- The first download of the build with the server grew by about 2 kB after gzip: the switch, the
  load of the chunks, the host of the panel, and the link code. With `ACCOUNTS` off, `openLink()`,
  `openPiece()`, and the load of the chunk `library` stop at once, so the minifier drops their
  code, and the build with no server grew by about 0.9 kB.
- The page asks `/api/me` only when the library panel or the piece client needs the user. Thus a
  visitor who never opens the library makes no request to the server, and the page stores no
  flag.
- Each chunk imports its own CSS file, so the inline CSS of `index.html` (7.2) does not grow.
- A lazy chunk that imports a module of the first download can make a common chunk
  (`docs/agents/workflow.md`). Check the chunks after each new `import()`.
- The app loads the chunk `editor` (`LibraryHost.loadEditor()`), so the chunk `library` has no
  `import()`. An `import()` in a lazy chunk needs the preload helper of Vite, which then leaves
  the entry chunk as a common chunk of the first download.
- The chunk `editor` imports no module of the first download. The app gives it `buildScore()` as
  `LibraryHost.checkBytes` for `checkScoreWith()` (11.4). `midi/smf.ts` imports no parser,
  because the test helper `parseTestFile()` stands in `midi/test-file.ts`.

## 10.11 Server, local run, and deploy

The server is one Hono app (`createApp()` of `packages/server/src/app.ts`) with two entries.

| Entry | Use | Database | Dev flags |
|---|---|---|---|
| `src/dev.ts` | The local server, on Node with `@hono/node-server` | PGlite in `packages/server/.data/`, or `DATABASE_URL` | on by default |
| `src/vercel.ts` | The function on Vercel | `DATABASE_URL` (PostgreSQL) | refused |

**Local run with no secret.** `pnpm dev` starts the server and the dev server of Vite
(`tools/dev.ts`), and stops both at its end.

- The server listens on `127.0.0.1` at `PAWCHESTRA_PORT`. With no `DATABASE_URL`, it opens
  PGlite, the embedded PostgreSQL (`openDatabase()` of `db/client.ts`). It applies the migrations
  of `drizzle/` at its start, also to a `DATABASE_URL`. PGlite speaks the SQL of the production
  database, so one schema and one set of migrations serve both.
- With no variable, the dev entry uses a fixed dev secret, the dev sign-in (10.7), and the
  offline AI model (11.8). Thus a clean clone runs each screen with no account at Google, GitHub,
  or an AI service. The offline model serves the free requests as a key of the server does, so
  `ServerConfig.ai.serverKey` is true with it.
- `tools/dev.ts` reads `.env` when it exists, and gives Vite `PAWCHESTRA_API`, the URL of the
  server. `vite.config.ts` then sets the build constant `PAWCHESTRA_ACCOUNTS` (`ACCOUNTS` of
  `app/accounts.ts`) and proxies `/api/` and `/m/` to the server, in the dev server and in `vite
  preview`. The browser sees one origin, so the cookie and the origin check work as in
  production. Vite takes the port of `BETTER_AUTH_URL` with `--strictPort`, because a different
  port is a different origin.
- The server reads the template of 10.4 from `<BETTER_AUTH_URL>/index.html`, which the dev server
  answers (`devTemplate()`). The function gives `createApp()` the `fileTemplate()` of the built
  `index.html`.
- `pnpm dev:static` starts only Vite, as before. `tools/smoke.ts` and `tools/round-checks.sh`
  start no server, so they check the player with no accounts.

| Variable | Read by | Meaning | With no value |
|---|---|---|---|
| `PAWCHESTRA_PORT` | server | The port of the local server. | 8787 |
| `BETTER_AUTH_URL` | server | The origin of the site. | `http://localhost:5173`. Production stops. |
| `BETTER_AUTH_SECRET` | server | The secret of the sessions, 32 or more random characters. | a dev value. Production stops. |
| `DATABASE_URL` | server | The PostgreSQL database. | PGlite. Production stops. |
| `PAWCHESTRA_DB_DIR` | server | The folder of PGlite, or `memory`. | `packages/server/.data/pglite` |
| `PAWCHESTRA_DB_POOL` | server | The largest number of database connections of one instance. | `DB_POOL_SIZE` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | server | The OAuth client of Google. | no Google button |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | server | The OAuth app of GitHub. | no GitHub button |
| `PAWCHESTRA_DEV_SIGN_IN` | server | `1` turns on the dev sign-in. | on in the dev entry. Production stops with `1`. |
| `PAWCHESTRA_KEY_SECRET` | server | 32 bytes as base64, for the AI keys of the users (11.8). | a dev value. Production stops. |
| `AI_GATEWAY_API_KEY`, `OPENROUTER_API_KEY` | server | The AI keys of the server (11.8). | no free requests |
| `PAWCHESTRA_AI_FAKE` | server | `1` uses the offline model (11.8). | on in the dev entry with no AI key. Production stops with `1`. |
| `AI_FREE_PER_DAY`, `AI_FREE_TOTAL_PER_DAY` | server | The free requests of 11.8. | `AI_LIMITS` |
| `PAWCHESTRA_API` | Vite | The URL of the server. It turns on the accounts and the proxy. | a build with no accounts |
| `PAWCHESTRA_ACCOUNTS` | Vite | `1` turns on the accounts in a build for a host with the function. | off |

`.env.example` lists each variable with an empty value. The server reads `.env` of the root with
`--env-file-if-exists`, and git ignores that file.

**Deploy.** No deploy happens until the project owner starts one (9.1). `src/vercel.ts` is
built, and the deploy changes in these ways:

- `tools/vercel-output.ts` (`pnpm vercel-output`) writes `.vercel/output/` in the Build Output
  API of Vercel, version 3. `static/` holds `dist/`. `functions/api.func/` holds one bundle of
  `src/vercel.ts`, which Vite builds, with `dist/index.html` as the template. The bundle leaves
  out PGlite through dynamic imports. `config.json` holds the routes of `vercel.json`, and the
  routes `^/api/(.*)$` and `^/m/(.*)$` to `/api` stand before `handle: filesystem`.
- `.vc-config.json` of the function sets `nodejs24.x`, `supportsResponseStreaming`, and
  `maxDuration: 300` (`MAX_DURATION_SEC`). One deadline of `AI_LIMITS.taskSeconds` ends each
  AI task with all its calls (11.8), so its stream ends with `done` or `error` before the
  function stops. The output tool refuses a deadline at or above the function limit.
- `tools/deploy-vercel.sh --accounts` builds with `PAWCHESTRA_ACCOUNTS=1`, runs the output tool,
  and deploys the function with `vercel deploy --prebuilt`. With no option, it deploys the static
  site as before. Vercel runs no build.
- The function exports the listener of `getRequestListener(app.fetch)` of `@hono/node-server`,
  with response streaming on for the event streams of 11.8.
- The Vercel project needs a PostgreSQL database and the variables of the table.
  `pnpm --filter @pawchestra/server db:migrate` applies the migrations before a deploy.
- `tools/serve-output.ts` (`pnpm serve-output`) serves `.vercel/output/` on one local port, 4190
  by default, so that a person checks the bundle with no deploy. The bundle refuses each dev
  flag, so the tool gives it a database with one public piece (`seedPiece()` of `db/seed.ts`) and
  prints the link. The database is PGlite behind the PostgreSQL socket of
  `@electric-sql/pglite-socket` (`openSocketDatabase()` of `db/socket.ts`). That socket serves
  one connection at a time, so the tool sets `PAWCHESTRA_DB_POOL=1`.

## 10.12 Workspace

The repository is a pnpm workspace (`pnpm-workspace.yaml`).

| Package | Folder | Holds |
|---|---|---|
| `pawchestra` | the root | The player, the tools, and each module of `src/`. |
| `@pawchestra/server` | `packages/server/` | The server: Hono, better-auth, Drizzle, the AI SDK, and the routes. |

- **The player stays at the root.** The root of a pnpm workspace is a package of the workspace.
  More than 100 tools, the docs, and the checks name `src/` and `tools/`. A move into a
  subfolder changes each of them and gives the user nothing.
- **One set of checks.** `tsconfig.json` includes `packages/`, and the lint and the format
  scripts read it too. Thus `tools/round-checks.sh` checks the workspace with no change of its
  steps.
- **Dependencies by package.** A package that the browser loads is a dependency of the root:
  only abcjs is new. Each server package is a dependency of `@pawchestra/server`, so the build of
  the player cannot import one.
- **Shared code.** The server imports these parts of `src/` with relative paths: `midi/`,
  `score/`, `notation/` (11.9), `library/api.ts`, `fileTitle()` of `app/file-rules.ts` (8.2), and
  `pageTitle()` and `SHARE_IMAGE` of `app/page-title.ts` (10.4). It also imports `escapeHtml()`
  of `tools/site-pages.ts`. Each one is pure or holds only types and constants, so one function
  gives each text on both sides. A workspace package for them would move the pure core out of
  `src/` (7.1).
- **Node runs the server from its TypeScript files**, as it runs the tools. The server code
  follows `docs/agents/code.md`.

| Package | Version | License | Use |
|---|---|---|---|
| `abcjs` | 6.7.2 | MIT | The score engine (11.1), in the browser and on the server |
| `hono` | 4.13.18 | MIT | The routes |
| `@hono/node-server` | 2.1.8 | MIT | The local server and the listener of the function |
| `better-auth` | 1.7.25 | MIT | The sign-in and the sessions |
| `drizzle-orm` | 0.45.4 | Apache-2.0 | The queries |
| `pg` | 8.23.1 | MIT | The PostgreSQL driver of production |
| `zod` | 4.6.7 | MIT | The body schemas |
| `ai` | 7.0.173 | Apache-2.0 | The AI SDK, with the Vercel AI Gateway provider |
| `@openrouter/ai-sdk-provider` | 3.1.0 | Apache-2.0 | The OpenRouter provider |
| `@electric-sql/pglite` (dev) | 0.5.16 | Apache-2.0 | The local database |
| `@electric-sql/pglite-socket` (dev) | 0.2.19 | Apache-2.0 | The database of `tools/serve-output.ts` |
| `drizzle-kit` (dev) | 0.31.11 | MIT | The migration files |
| `@types/pg` (dev) | 8.23.1 | MIT | The types of `pg` for the typecheck |

Each license permits the use in this project (7.3). `tools/licenses.ts` adds abcjs to
`BUNDLED_PACKAGES`, and lists the dependencies of the server in a second group, "Server". It
fails when a dependency of either `package.json` has no entry. `drizzle-orm` ships no license
file, so its entry gives the Apache-2.0 text of `LICENSE` of the root (`NO_LICENSE_FILE`). The
four dev packages get no entry, as each tool that the site does not ship (7.3). The mark of Google is a trademark, with
its rules in `assets/google-g/README.md`.

## 10.13 Rounds

Six rounds build sections 10 and 11. Each round ends with `tools/round-checks.sh` and its design
text. A "done" check needs only `pnpm dev` and a browser, with no secret.

```text
1 base ──┬── 2 score core and sheet (web) ──┬── 4 library screens (web) ──┬── 6 editor and AI
         └── 3 library API (server) ────────┴── 5 score API, AI, deploy ──┘   screens (web)
```

Rounds 2 and 3 can run at the same time in two worktrees, and so can rounds 4 and 5. In each
pair, the two rounds change different files. The web round owns `src/`, and the server round
changes only one file of `src/`: the API types of `src/library/api.ts`, which the web round does
not change.

**Round 1: base.** It runs alone. It is built.

- **Goal.** The workspace, each new dependency of all rounds, the server with the database and
  the sign-in, and the local run.
- **Owns.** `pnpm-workspace.yaml`, `package.json`, `pnpm-lock.yaml`, `tsconfig.json`,
  `.gitignore`, `.env.example`, `vite.config.ts` (the constant and the proxy), `tools/dev.ts`,
  `tools/licenses.ts`, `assets/google-g/README.md`, `docs/agents/commands.md`, `CONTRIBUTING.md`,
  and `packages/server/` with `env.ts`, `app.ts`, `dev.ts`, `auth.ts`, `db/`, `drizzle/`, and the
  routes `config`, `me`, and `dev-sign-in`. It also makes `src/library/api.ts` with the types of
  10.6.
- **Done when.** `pnpm dev` runs with no `.env` file. `http://localhost:5173/api/config` shows
  `devSignIn: true`. In the console of the page, `POST /api/dev/sign-in` with the user `fox` and
  then `GET /api/me` give "Dev Fox". The default demo plays as before, and
  `tools/round-checks.sh` passes.

**Round 2: score core and sheet.** After round 1, beside round 3.

- **Goal.** The pure module `notation/`, the sheet strip with the play cursor for each piece, and
  its controls (11.2 to 11.6, 11.9).
- **Owns.** `src/notation/`, `src/sheet/`, `src/midi/` (the writer moves to `midi/smf.ts`),
  `src/score/timeline.ts` (the ticks of a note), and the controls in `src/app/` and `src/ui/`:
  the bar button, the key S, the setting, and the place of the strip. It edits the design files
  02, 03, 07, and 11, and it adds `notation/` to the pure modules of `AGENTS.md`.
- **Done when.** The key S shows the score of the default demo. During play, the gold cursor
  stays on the notes that sound, also after a seek and at the speed 0.5×. A solo of a seat shows
  only its staff. A dropped MIDI file shows its score.

**Round 3: library API.** After round 1, beside round 2. It is built.

- **Goal.** The routes of the pieces and of the share image, with the access checks and the
  limits. The page of a link with its tags (10.3 to 10.8).
- **Owns.** `packages/server/src/` (`access.ts`, `ids.ts`, `limits.ts`, `routes/pieces.ts`,
  `routes/share-image.ts`, `routes/page.ts`, `page/piece-html.ts`, `admin.ts`), a migration,
  `src/library/api.ts`, and the marks of 10.4 in `index.html`. It edits the design file 10.
- **Done when.** From the console of the page: Fox uploads a demo file with `POST /api/pieces`,
  lists it, and makes it public. In a private window, the source of `/m/<id>` holds the title in
  `og:title`. After a change to private, the same request gives the status 404 and the tags of
  the start page. Bear gets 404 for the private piece of Fox.

**Round 4: library screens.** After rounds 2 and 3, beside round 5. It is built.

- **Goal.** Each screen of 10.2, the links of 10.3 in the app, the share image, and the privacy
  page (10.9).
- **Owns.** `src/library/` (with no `editor/`), `src/app/piece-link.ts`, the changes of
  `src/app/app.ts`, `src/main.ts`, `src/ui/drawer.ts`, `src/ui/demo-list.ts`, and `src/ui/ui.ts`,
  `tools/site-pages.ts`, and `tools/size.ts` when the size report needs the new chunks. It edits
  the design files 02, 07, and 10.
- **Done when.** In the browser: "Library", "Sign in", and "Dev sign-in: Fox" show the library. An
  uploaded file plays and has a row. "Share" makes it public, and the copied link plays the
  piece in a private window with its title. After a change to private, that window shows "No
  music is at this link." The share image shows at `/api/pieces/<id>/share.jpg`. "Sign out" and
  "Delete" work. The first download grows by at most 3 kB.

**Round 5: score API, AI, and deploy build.** After rounds 2 and 3, beside round 4. It is built.

- **Goal.** The routes of the revisions, the AI routes with the offline model, the AI keys, and
  the usage limits (11.7, 11.8). The deploy build of 10.11, with no deploy.
- **Owns.** `packages/server/src/` (`routes/revisions.ts`, `routes/ai.ts`, `routes/keys.ts`,
  `ai/`), a migration, `tools/vercel-output.ts`, `tools/serve-output.ts`,
  `tools/deploy-vercel.sh`, `vercel.json`, `src/library/api.ts`, and the scripts of
  `package.json`. It imports `src/notation/` and changes no other file of `src/`. It edits the
  design files 09 and 11, and its report gives each needed change of 10.11, because round 4 owns
  the design file 10.
- **Done when.** From the console: `POST /api/ai/generate` streams its events and ends with a
  piece that `GET /api/pieces` lists. A prompt with the word "broken" shows one repair. A save of
  a changed score text gives revision 2, and its MIDI route gives new bytes. A text with a short
  bar gives 422 with the problem. A saved AI key shows only `last4`. `tools/serve-output.ts`
  serves the built site, and the link of its piece plays there and has its tags.

**Round 6: editor and AI screens.** After rounds 4 and 5, beside the agent tools of section 12.
It is built, with no menu "Score" (11.7).

- **Goal.** The score editor, the versions, and the AI screens (11.7, 11.8).
- **Owns.** `src/library/`, `src/notation/edit.ts`, `src/notation/score-check.ts`, `src/sheet/`,
  `src/midi/test-file.ts`, and small hooks in `src/app/app.ts`: the host functions of the editor
  and the source of the score text of the strip. It edits the design files 10 and 11.
- **Done when.** In the browser: "Edit the score" opens the editor of an uploaded piece. A
  selected note moves up with the arrow key, Space plays the change, and "Save" makes version 2.
  "Restore" of version 1 makes version 3 with the first sound. "Change the score" with the
  offline model changes the bars of the page. "Make music with AI" makes a piece that plays and
  shows in the library. "AI keys" saves a key and shows only its last four characters.
