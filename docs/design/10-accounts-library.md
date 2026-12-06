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
screens (11.7, 11.8). The menu "Score" of the editor (11.7) is a plan. Round 8 built the list
"Discover" with its reports (10.2, 10.8), and the screens of 10.2 and 11.8 as they are now.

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
7. Show a public piece in the list "Discover", play the pieces of other users there, and report a
   piece.

These rules limit the scope:

- **The player needs no server.** A build with no server shows no account control, and each feature
  of sections 1 to 9 works as before. The build constant `PAWCHESTRA_ACCOUNTS` puts the account
  controls in the build, and the launch flag shows them to a visitor (10.11). The copy on GitHub
  Pages and the smoke test use the build with no server.
- **A public piece is not listed by default.** A person needs its link. The list "Discover" shows
  a public piece only after its owner selects "Show in Discover". The list needs moderation, so
  it has the reports, the hide rule, and the admin commands of 10.8. No search engine lists a
  piece (10.4).
- **No copy of a piece of another user**, no comments, and no shared editing.
- **A file on the device stays local.** A dropped file plays with no upload (2.1). Only "Upload a
  MIDI file" and "Save to the library" send a file to the server.

## 10.2 Screens

The account button stands at the right of the top nav (2.3). The library is on the page
"Create", and the list "Discover" is on the page "Discover". A full-width page gives a list room
for its columns, and the stage keeps only the player. In Cinematic mode, the nav hides with the
bar, so the film needs no new rule.

```text
┌ Page "Create", signed in ──────────────────────────────────────────────────┐
│ Create                                                                     │
│ Make new music for the orchestra, and keep your music in one place.        │
│ ┌ Make music with AI ─────────────────────────────┬──────────────────┐     │
│ │ [ Describe the music                          ] │ (render: brass)  │     │
│ │ Length  AI model                   [Make music] │                  │     │
│ └─────────────────────────────────────────────────┴──────────────────┘     │
│ [ Upload a MIDI file: it goes to your library, and it stays private ]      │
│ Your library  6 of 100                         [ Search your library  ]    │
│      Title              Visibility       Length   Changed                  │
│  >   Spring walk        (lock) Private     0:48   Today       Edit [⋯]     │
│  ▂▅  Sonata in C        (globe) Discover   3:20   3 days ago  Edit [⋯]     │
│ An uploaded file goes to the server. Your music stays private until...     │
└────────────────────────────────────────────────────────────────────────────┘
```

```text
┌ Dialog "Share", a public piece ───────┐
│ Share                             [x] │
│ (globe) Public                        │
│ Each person with the link can open    │
│ this music.                           │
│ Link                                  │
│ [ https://…/m/7k2m9x4q8r1t ] [Copy]   │
│ [x] Show in Discover                  │
│ Public name (optional) [ Fox      ]   │
│ ┌ Share image ─────────┐ [Use the     │
│ │ (1200 × 630 preview) │  current     │
│ └──────────────────────┘  view]       │
│ ───────────────────────────────────── │
│ [ Make private ]                      │
└───────────────────────────────────────┘
```

**Each screen has one main action.** The main action is the gold button: "Sign in to start",
"Make music", "Make public", "Copy link", and "Save". A screen shows only the controls of its state,
so a user does not read a control that cannot act.

**Components.** The screens use the components of 2.8 with no change of their style: the file
button, the segmented control, the demo row, and the modal dialog. A dialog of the library is
440 px wide, and a wide dialog 520 px, as in the prototype (`.library-dialog`). A row has the
class `library-row`. The class `piece` is a row of the credits (2.8), and it gave the rows a dim
title.

**Pages.** "Discover" shows its heading with the search field, a featured demo with a large
render of the stage, the classics (the demos) in two columns, the list "Discover" of the
community, a band that leads to "Create", and a footer with "Open source", "Credits", and
"Privacy" (`DiscoverPage` of `library/discover-page.ts`). The search field filters the classics
on the page and searches the community on the server. "Create" holds the AI, the upload, and
the library (`CreatePage` of `library/create-page.ts`). The tab "Music" of the drawer keeps the
demos and the file button, so the player works with no page. The hash `#library` shows "Create".

**The way to the AI.** The form "Make music with AI" stands in its card at the top of "Create"
(11.8). The first screen and the drawer have no AI button, so the player shows only the controls
of the music, and the link "Create" of the nav is the one way to the AI.

**Create, signed out.** The heading "Make music for the orchestra", one line of text, the gold
button "Sign in to start", the line "Your music stays private until you share it.", and a render
of the strings. Below it, "How it works" gives three steps, each with a render
(`PAGE_TEXTS.steps`). Thus a visitor sees what the AI does before a sign-in.

**Sign-in dialog.** A modal dialog of 2.8. Its first line tells why the user signs in: the line
of the library, or the line of the action that needs the account (`SIGN_IN_REASONS`). Then it has
one button for each provider that the server has (`ServerConfig.providers`): "Continue with
Google" and "Continue with GitHub". Each button shows the mark of its provider. The GitHub mark
of 2.8 has `--github-mark`. The Google "G" has its standard colors, as the brand rules of Google
ask (`assets/google-g/README.md`). A sign-in also makes the account, so the dialog has no second
form, and one line tells this. A click turns all buttons off and sends the browser to the
provider. The provider sends the browser back to the same path with the hash `#library`. On a
local server, the dialog also shows "Dev sign-in: Fox" and "Dev sign-in: Bear" (10.7). The last
line links to `/privacy`.

**The action continues after the sign-in.** The sign-in dialog opens for one of four intents
(`SignInIntent` of `library/intent.ts`): the library, "Make music with AI", "Save to the library",
or a report. After a sign-in that stays on the page, the action runs at once: the AI form takes the
focus, the file uploads, or the report dialog opens. A sign-in at a provider leaves the page, so
`keepIntent()` writes the intent, one word, into the session storage of the tab. The first load of
the panel after the return reads and removes it (`takeIntent()`). The intent `make` then shows
"Create" with the focus in the AI form.

**The file of "Save to the library" stays through the sign-in.** For the intent `save`,
`keepFile()` also writes the name and the bytes of the file into the session storage, as base64
text. The dialog tells this fact in one line when the server has a provider. After the return,
`takeFile()` reads and removes the file, and the panel uploads it as after a sign-in that stays
on the page. The file stays on the device until then: no request holds it before the sign-in.
Each first load of the panel removes a kept file, also after a sign-in that did not finish, and
the browser removes it with the tab. A file is at most `LIMITS.uploadBytes`, which is below the
room of the session storage. When the browser kept no file, the status line of the library tells
the user to select "Upload a MIDI file", which stands above the library.

**Account button.** The account button is at the right of the top nav: a disc with the first
letter of the name, the name, and a chevron. A phone shows only the disc. It opens the account
menu. The disc has no photo, because a photo of Google or GitHub loads from a different site
(2.7). With the launch flag on (10.11), "Sign in" stands in the top nav from the first paint
(`TopNav`), so the user does not wait
for the chunk `library`. A click loads the chunk, and the sign-in dialog opens after the panel
reads the session. When the panel finds a session, the account button takes the place of "Sign
in" (`SESSION_EVENT`). Thus a signed-in user sees "Sign in" until that read ends. A failed read
tries again at the click, and a second failure shows "The server did not answer. Try again."

**Create, signed in.**

- **Make and upload.** The card "Make music with AI" (11.8) and the wide button "Upload a MIDI
  file" with its help line stand above the library, because they add the music of the library.
- **Search.** A library with `SEARCH_MIN` or more pieces shows the field "Search your library"
  in the head line of "Your library". It keeps the rows whose title or composer holds the text.
  Escape clears the text.
- **Rows.** The library is a table with the columns "Title", "Visibility", "Length", and
  "Changed" (`PAGE_TEXTS.columns`). A row has a play mark, the title, the state, the length, the
  date of the last change (`changedText()`), "Edit", and "More actions for {title}". A lock shows
  for "Private". A gold globe shows for "Public" and for "In Discover". The current row shows
  bars in its play mark. A click plays the piece on the stage and writes its link into the
  address bar (10.3). The newest change comes first. A phone shows no state and no date.
- **Edit.** "Edit {title}" opens the score editor (11.7). The editor holds the versions and the
  changes with AI, so the row needs no button for them.
- **Row menu.** "More actions for {title}" opens a menu: "Share", "Rename", "Download the MIDI
  file", and "Delete". "Delete" opens a dialog that names the piece.
- **Rename.** A dialog with the fields "Title" and "Composer (optional)", "Cancel", and "Save".
  Enter saves. An uploaded file has no composer (10.6), so the owner writes it here.
- **Count and foot.** The count of the pieces, such as "6 of 100", follows the heading "Your
  library". One line at the foot of the page tells that an uploaded file goes to the server.
- **Status line.** A polite live region below the table shows the result of an action for
  `STATUS_MS` (`StatusLine`).
- **States.** The load shows "Loading your library". A failure shows its text with "Try again".
  An empty library shows two lines that name the two ways to add music, and no table. A search
  with no result shows "No music matches".

**Account menu.** Its head shows the name and the email address. Its items are "Public name", "AI
keys" (11.8), "Sign out", and "Delete account". "Public name" opens a dialog with the name field
of the dialog "Share". "Delete account" opens a dialog, and its red button deletes the user with
each piece.

**Upload.** "Upload a MIDI file" opens the file dialog with `MIDI_FILE_TYPES`. The page checks the
file with the file rules of 3.3 and with `LIMITS.uploadBytes` before the request, so a bad file
costs no upload. A row "Uploading {file name}" shows during the request. Then the piece plays, and
its row is the current row. After a file of the device plays (2.8), its row "Your file: {title}"
shows the button "Save to the library", which uploads that file. A signed-out user gets the
sign-in dialog first. The line "This file stays on your device." stands above the button, because
a build with the server can upload a file, and a file that only plays stays local. A file above
`LIMITS.uploadBytes` gets its text at the row in place of the button, before the sign-in dialog
(`LibraryHost.showSaveError()`). Thus nobody signs in for a file that the library cannot keep.

**Share.** The dialog shows the state of the piece at its top, and then only the controls of
that state. Thus no control shows a state that the server does not have, and a private piece
shows no link that other people cannot open.

- **A private piece.** The state "Private" with a lock, one line that tells how to share, the
  checkbox "I have the right to share this music.", and the button "Make public". The button is
  off until the checkbox is on.
- **A public piece.** The state "Public" with a gold globe. Below it stand the link (10.3) with
  "Copy link", the checkbox "Show in Discover", the public name, the share image, and the button
  "Make private" below a line.
- **Link.** A read-only field and the gold button "Copy link" with the status line of 2.8. A
  touch device gets the share sheet of the system (`shareLink()`, 2.2). After "Make public", the
  focus is on "Copy link".
- **Show in Discover.** The checkbox acts at once, and a status line tells the result. A change
  to private also removes the piece from "Discover".
- **Public name.** A text field. The name shows with each public piece of the user. With no
  name, a public piece shows no person. The account name of Google or GitHub is the real name of
  most users, so the app never shows it to a different person. A save shows "Saved".
- **Share image.** A preview of the image of 10.4 and the button "Use the current view".
- **Size.** The dialog keeps its top edge and grows down at the change to "Public", so that it
  does not jump.

A change to public that an agent asks for (12.5) opens a separate dialog of the agent chip. It
holds only the visibility part: the help line, the checkbox, and "Make public", with the same
texts of `LIBRARY_TEXTS`. The agent asks for one change, so the dialog shows no link, no public
name, and no share image. Thus the user answers one question, and the chunk `agent` loads no
code of the dialog "Share".

**Discover.** The list "From the community" of the page "Discover" shows the public pieces that
their owners listed, the newest first (`DiscoverPanel` of `library/discover.ts`). Each visitor
sees it, with no session.

- **Rows.** A row has the title, the second title line of a link ("{composer} · Shared by {public
  name}", `sharedText()`), and the length. A click plays the piece and writes its link into the
  address bar, as a link does.
- **Search and pages.** The search field of the page sends its text `SEARCH_DELAY_MS` after the
  last key. "Show more" adds the next page of `DISCOVER.pageSize` pieces.
- **Row menu.** "Copy link", and "Report" for a piece of a different user.
- **Report.** A dialog with one radio button for each reason (`REPORT_REASONS`), "Cancel", and
  "Send the report". The report holds no free text, so a report needs no moderation. A
  signed-out user gets the sign-in dialog first. The status line then thanks the user.
- **States.** The load, a failure with "Try again", an empty list with the way to add music, and
  a search with no result.
- **Fresh list.** The list loads at the first show of "Discover". After a change of the user that
  the list can show, such as "Show in Discover", a rename, or a delete, the next show loads it
  again past the cache of the browser.

**A link opens.** The first screen shows the piece as it shows a demo. The title paints with the
first paint (10.4), and the large play button starts the piece. The second title line is the
composer. With a public name, it is "{composer} · Shared by {public name}", or "Shared by {public
name}" with no composer. A link with no piece for this user shows the default demo and one
message. The end card of a piece of a library shows only "Play again", as for a file (2.8).

**"Discover" shows the piece of a link.** The list shows the piece of a link of another person
as its current row. When the list does not hold the piece, it is the first row
(`LibraryHost.linkedPiece`): a public piece that its owner did not list, or a piece of a later
page. Thus the visitor of a link gets "Copy link" and "Report", a way back to the piece after a
different selection, and more music below it.

**Phone.** A page fills the width below the nav, and the classics of "Discover" stand in one column.
A dialog fills the width. Each control keeps 44 px. Each text field has a font of 16 px on a touch
screen, because Safari on iOS zooms the page into a smaller font.

**Keyboard and accessibility.**

- Each link of the nav is an `a`, and each row and each button is a `button`. The row menus and the
  account menu follow the menu button pattern of WAI-ARIA. The button has `aria-haspopup="menu"` and
  `aria-expanded`. The arrow keys move between the items, and Escape goes back to the button.
- A row of the library has the label "{title}, {state}, {date}, {spoken length}".
- Each dialog is a `ModalDialog` of 2.8, so the focus goes in and comes back. Each dialog starts
  with the focus on its main control.
- A polite live region tells each result: the upload, the copy of the link, the change of the
  visibility, the place in "Discover", and a report.
- A text field never loses its text at a failure.

**Built parts.** `LibraryPanel` of `library/panel.ts` holds the states, the account button, the
rows, the upload, and the sign-in flow. It makes the pages `DiscoverPage` and `CreatePage`, and
puts its controls into them. It also makes the `DiscoverPanel` and gives it the stage, the
sign-in, and the report. `Menu` of `library/menu.ts` is the menu button pattern.
`library/dialogs.ts` holds the sign-in dialog, the dialogs "Share", "Rename", and "Report this
music", the dialogs that ask before a delete, and the field of the public name. The chunk
`editor` (10.10) holds the score editor, the form "Make music with AI", and the dialog "AI
keys" (`library/editor/`, 11.7, 11.8). The panel makes them at the first use, and gives them an
`EditorContext`: the host, the AI facts of `/api/config` and `/api/me`, and the changes of the
list.

- **Session.** The panel reads `/api/config` and `/api/me` when the chunk loads, and then the
  list. An answer `signed-out` to a later request shows "Your session ended. Sign in again." and
  the signed-out library.
- **Current row.** The row of the piece on the stage shows bars in its play mark, on "Create",
  in "Discover", and in the classics (`LibraryPanel.showCurrent()`). The level meter stays in the
  demo list of the drawer.
- **Save to the library.** The file that plays gives its bytes and its score, so the stage only
  takes the new title and the link. After the upload, the row "Your file" loses its button, and
  "Create" shows with the focus on the new row (`LibraryHost.showSavedFile()`).
  Thus the user sees the result, and a second click cannot upload the file again.
- **Share image.** The first change to "Public" makes the image only for the piece on the stage.
  "Use the current view" for another piece opens it on the stage first, with no play.
- **A new piece of the AI.** Its row comes first on "Create", and the status line names it
  (`LibraryHost.showLibrary()`). Then it plays on the stage, as each play from a page does.
- **Delete.** A delete of the piece on the stage keeps the music, and the address goes back to
  the start page.

**Texts**

| Case | Text |
|---|---|
| Top nav | Stage / Discover / Create / Sign in |
| Discover, the head | Discover / Find music to watch on the stage: the classics, and the music that people share. / Search by title, composer, or name |
| Discover, the sections | Featured / Of a spring morning: a short, bright piece for the full orchestra. / Play on the stage / Classics / From the community / The newest first / No classic piece has this text. |
| Discover, the band and the footer | Make your own music / Describe a piece in a few words, or upload a MIDI file. The orchestra plays it on the stage, and you can share it here. / Go to Create / Open source / Credits / Privacy |
| Create, signed out | Make music for the orchestra / Describe a piece in a few words, or upload a MIDI file. The animals play it on the stage, and you can share it in Discover. / Sign in to start / Your music stays private until you share it. / How it works |
| Create, the steps | Describe the music / The orchestra plays it / Change it, and share it (each with its line in `PAGE_TEXTS.steps`) |
| Create, signed in | Create / Make new music for the orchestra, and keep your music in one place. |
| Sign-in dialog, the first line | Sign in to make music with AI, to save your MIDI files, and to share your music. / Sign in to make music with AI. / Sign in to save this file to your library. / Sign in to report this music. |
| Sign-in dialog, the buttons | Continue with Google / Continue with GitHub |
| Sign-in dialog, a local server | Dev sign-in: Fox / Dev sign-in: Bear / Only a local server shows the dev sign-in. |
| Sign-in dialog, the last line | The sign-in sets a cookie for your session. Read the privacy page. |
| Sign-in dialog, no provider | The sign-in is not set up on this server. |
| A sign-in that did not finish | The sign-in did not finish. Try again. |
| Sign-in dialog, the line of "Save to the library" with a provider | Your file stays in this browser during the sign-in. It goes to the server only after you sign in. |
| After a sign-in at a provider for "Save to the library", with no kept file | You are signed in, but the browser did not keep your file. To save it, select "Upload a MIDI file". |
| Library, load | Loading your library |
| Library, load failure (with "Try again") | The library did not load. Check the connection. |
| Library, empty | Your library is empty. / Make music with AI, or upload a MIDI file. Your music then shows here. |
| Create, the upload | Upload a MIDI file / It goes to your library, and it stays private until you share it. |
| Library, the head | Your library / {n} of 100 / Search your library / No music matches "{text}". |
| Library, the columns | Title / Visibility / Length / Changed |
| Library, the foot | An uploaded file goes to the server. Your music stays private until you share it. |
| Second line of a row | {Private, Public, or In Discover} · {Today, Yesterday, {n} days ago, or the date} |
| Row, the buttons | Edit {title} (visible text: Edit) / More actions for {title} |
| Row menu | Share / Rename / Download the MIDI file / Delete |
| Rename dialog | Rename / Title / Composer (optional) / Give the music a title. / Cancel / Save |
| Row "Your file", the line and the button | This file stays on your device. / Save to the library |
| Upload, the row | Uploading {file name} |
| Upload, a large file | This file is larger than 1 MB. The library keeps files of at most 1 MB. |
| Upload, failure | The upload did not finish. Check the connection. |
| Library at its limit | Your library is full. Delete music to add more. |
| Delete dialog | Delete "{title}" and all its versions? You cannot undo this. / Delete / Cancel |
| Account button, the label | Account: {name} |
| Account menu | Public name / AI keys / Sign out / Delete account |
| Delete account dialog | Delete your account and all your music? You cannot undo this. / Delete account / Cancel |
| Share, a private piece | Private / Only you can open this music. / To share this music, make it public. You then get a link for other people. / I have the right to share this music. / Make public |
| Share, a public piece | Public / Each person with the link can open this music. / Link / Copy link / Make private |
| Share, the list | Show in Discover / The list Discover shows this music to each visitor. / Discover now shows this music. / Discover does not show this music now. |
| Share, the name | Public name (optional) / It shows with your public music. With no name, the music shows no person. / Saved |
| Share, the image | Share image / Use the current view / The image shows in the preview of the link. |
| Discover, a search with no result | No music matches "{text}". |
| Discover, load | Loading Discover / Discover did not load. Check the connection. / Show more |
| Discover, empty | Discover has no music yet. / To add your music, open Share in your library, and select "Show in Discover". |
| Discover, the row menu | Copy link / Report |
| Discover, a piece that is not public now | This music is not public now. |
| Report dialog | Report this music / What is wrong with "{title}"? / It uses music with no right to share it / Its title or its name is offensive / It is spam / It has a different problem / Cancel / Send the report |
| After a report | Thank you. The project owner will check this music. |
| A link with no piece for this user | No music is at this link. It can be private or deleted. |
| A session that ended | Your session ended. Sign in again. |
| A server failure | The server did not answer. Try again. |

## 10.3 Links

A piece has the link `<site>/m/<id>`, for example `https://www.pawchestra.com/m/7k2m9x4q8r1t`.

- **Path.** The link is a path, because a crawler does not send a hash to the server. The server
  writes the Open Graph tags of 10.4 for each path. `PIECE_PATH` of `app/piece-link.ts` is `/m/`.
- **Id.** The id has 12 characters of the lower-case Crockford base 32 alphabet
  (`PIECE_ID_ALPHABET` of `contract/api.ts`). `newPieceId()` of `apps/server/src/ids.ts` takes
  the low 5 bits of each of 12 bytes from the random source of the system. The id holds 60 bits,
  so a person cannot guess an id. Lower case only keeps a typed link correct. `PIECE_ID_PATTERN`
  lets the server and the page refuse each other text before a request.
- **Head.** The link always plays the head. A link to an old revision does not exist, because a
  shared link must show what the owner shows.
- **Options.** `#film=1` starts Cinematic mode as for a demo (2.2): `/m/<id>#film=1`.
- **Address bar.** A selection writes the link of the piece with `history.replaceState()`
  (`pieceLink()`). A demo writes `/#demo=<id>`, a piece of a library writes `/m/<id>`, and a file
  of the device writes `/`. Thus "Share" (2.2) gives the link of each piece. A page of the top
  nav keeps its own path (2.3), and the stage writes the link of its piece again.
- **Read.** `linkTarget()` reads the path and the hash at the start and at `popstate`. A path
  `/m/<id>` wins over a hash `demo`. `App.openLink()` then loads the piece with
  `library/piece-client.ts`. A link with no piece shows the default demo, writes its hash, and
  shows the message of 10.2. `index.html` does not preload the default demo on a `/m/` path, and
  it keeps the title lines of the server.
- **Library hashes.** `#library` (`LIBRARY_HASH`) shows the page "Create", and
  `#sign-in-error` (`SIGN_IN_ERROR_HASH`) also shows "The sign-in did not finish. Try again."
  The app reads them after the first piece shows, because a new piece clears the message, and
  then removes them from the address.
- **Page title.** "{title}, {composer} · Pawchestra", or "{title} · Pawchestra" with no composer
  (`pageTitle()`).
- **Static build.** A build with no server has no `/m/` path. Its demo links stay hash links.

## 10.4 Open Graph

The server answers `GET /m/<id>` with the HTML of the start page and new share tags
(`pieceHtml()` of `apps/server/src/page/piece-html.ts`).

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
  `pageTitle()` of `contract/page-title.ts` with the title lines of a demo. `og:url` and the canonical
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
- **Escape.** Each value goes through `escapeHtml()` of `contract/html.ts`, in a tag text and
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
  `apps/server/src/jpeg.ts` reads the size from the frame header of the file, with no image
  library. Each other body gives 400 `invalid`. The server serves the image with
  `X-Content-Type-Options: nosniff` and the time of the image as the `ETag`. A public piece sends
  `public, max-age=60`, as its page does, and the owner of a private piece gets
  `private, no-cache`.

## 10.5 Data

The database is PostgreSQL. `apps/server/src/db/schema.ts` holds the tables for Drizzle. The
five tables of better-auth (`user`, `session`, `account`, `verification`, `rate_limit`) come from
its schema tool (10.7). Each time is a `timestamptz`. Each foreign key deletes its rows with the
parent row, except `ai_usage.user_id`, which becomes null.

| Table | Fields | Notes |
|---|---|---|
| `user` | the fields of better-auth, and `public_name` (text, null) | The server stores no photo URL. |
| `piece` | `id` (text, key), `owner_id` (user), `title`, `composer`, `visibility`, `head_number` (int), `kind`, `duration_sec` (int), `share_image` (bytea, null), `share_image_at` (null), `listed_at` (null), `created_at`, `updated_at` | `kind` and `duration_sec` copy the head, so the list needs no join. `listed_at` is the time when the owner put the piece into "Discover", or null. |
| `revision` | `piece_id`, `number` (int, from 1), `kind`, `origin`, `parent` (int, null), `note` (text), `midi` (bytea), `score_text` (text, null), `created_at` | The key is (`piece_id`, `number`). `score_text` is set for the kind `score`. |
| `report` | `piece_id`, `reporter_id` (user), `reason`, `created_at` | The key is (`piece_id`, `reporter_id`): one report for each user and piece (10.8). |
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
  default. The place in "Discover" is the separate field `listed_at`, so each check of the access
  reads only the visibility. One field gives the flag and the order of the list. The server
  clears it at a change to private.
- **Built columns.** The migration `drizzle/0001_library.sql` adds `piece`, `revision`, and
  `rate_bucket`. A bytes column is a custom type of Drizzle for `bytea`. `composer` and `note` are
  empty texts by default. The index `piece_owner_updated_idx` on (`owner_id`, `updated_at`) serves
  the list. `revision.parent` has no foreign key. A row of `rate_bucket` has no foreign key: its
  key holds the user id, and the next window writes over it. The migration `drizzle/0002_ai.sql`
  adds `ai_key` and `ai_usage` with the index `ai_usage_source_created_idx`. The migration
  `drizzle/0003_usage_account.sql` adds `account_key` with the index
  `ai_usage_account_created_idx`, and keeps a usage row with a null `user_id` after a delete. The
  migration `drizzle/0004_rate_limit.sql` adds `rate_limit`. The migration
  `drizzle/0005_discover.sql` adds `piece.listed_at` with the index `piece_listed_idx`, and the
  table `report`.
- **No image in a list.** `PIECE_COLUMNS` of `access.ts` reads each field of `piece` and the flag
  `hasShareImage` in place of the image bytes. Thus a list of 100 pieces and each access check read
  no image. Only `GET .../share.jpg` reads the bytes.

`LIMITS` of `packages/core/src/contract/api.ts` holds the limits. The server refuses a request above a limit,
and the page checks the same limit first. `AI_LIMITS` of the same file holds the limits of 11.8,
and `DISCOVER` the page size, the longest search text, and the hide rule of the list (10.8).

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
bytes. The session cookie identifies the user. `packages/core/src/contract/api.ts` holds the types of each body,
and the server and the page import them, so the two sides cannot differ. It also holds `Problem`
(11.4), because an error body gives it: `notation/` imports the type from there. `MeUser`,
`MeUpdate`, `DevSignInRequest`, `AiModelInfo`, `PieceList`, `PieceUpload`, `PieceUpdate`,
`DiscoverList`, and `PieceReport` name the inline types of the block and the table below. The types of 11.5, 11.7, and 11.8 are also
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
  /** True if the list "Discover" shows the piece. */
  listed: boolean;
  /** ISO 8601. */
  updatedAt: string;
}

/** One piece of the list "Discover". */
interface DiscoverPiece {
  id: string;
  title: string;
  composer: string;
  durationSec: number;
  /** The public name of the owner, or `null`. */
  sharedBy: string | null;
  /** ISO 8601. */
  listedAt: string;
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
| `PATCH /api/pieces/:id` | owner | `{ title?, composer?, visibility?, listed? }` | `PieceDetail` |
| `DELETE /api/pieces/:id` | owner | | 204 |
| `GET /api/pieces/:id/midi` | reader | | the MIDI bytes of the head (`audio/midi`) |
| `GET /api/pieces/:id/score` | reader | | `{ revision: number; kind: RevisionKind; text: string \| null }` |
| `PUT /api/pieces/:id/share-image` | owner | JPEG bytes | 204 |
| `GET /api/pieces/:id/share.jpg` | reader | | the JPEG |
| `GET /api/pieces/:id/revisions` | owner | | `{ revisions: RevisionInfo[] }` |
| `POST /api/pieces/:id/revisions` | owner | 11.7 | 201 `PieceDetail` |
| `GET /api/pieces/:id/revisions/:n/midi`, `.../score` | owner | | as the routes of the head |
| `DELETE /api/pieces/:id/revisions/:n` | owner | | 204. The head gives 409. |
| `GET /api/discover` | all | the queries `q` and `before` | `{ pieces: DiscoverPiece[]; next: string \| null }` |
| `POST /api/pieces/:id/report` | user | `{ reason }` (`ReportReason`) | 204 |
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
  `routes/keys.ts` the AI keys, `routes/ai.ts` the AI requests, and `routes/discover.ts` the
  list "Discover" and the reports.
- **Upload.** The steps are in this order: the session, the write limits (10.8), the schema, the
  file name, the size of the base64 text, the decode, `buildScore()` with the section size `auto`
  (3.3), `LIMITS.pieces`, and `LIMITS.userBytes`. The title comes from `fileTitle()` (8.2): the
  sequence name, or the file name with no extension. The composer is always empty, because the
  second line of `fileTitle()` is the file name, and a link would show it to each person. The
  piece is private, and its first revision has the kind `midi` and the origin `upload`.
  `durationSec` is the rounded length of the score.
- **Update.** A `PATCH` changes only the fields that it gives, and it sets `updatedAt`. A title
  that is empty after the clean of 10.8 gives 400 `invalid`. A composer can be empty. `listed`
  stays true only for a public piece, and a change to private clears it. A piece that stays
  listed keeps its `listed_at`, and thus its place in the list.
- **Discover.** `routes/discover.ts` gives one page of `DISCOVER.pageSize` pieces, the newest
  `listed_at` first. `q` keeps the pieces whose title or composer holds the text, with no
  wildcard. `before` is the `next` value of the page before: the `listed_at` of its last piece.
  The answer names no caller, so it sends `Cache-Control: public, max-age=20`
  (`LIST_MAX_AGE_SEC`). The page reads past that cache after a change of the user (10.2).
- **Report.** The route needs a user and a public piece, and it counts as a write (10.8). A
  second report of the same user replaces the first. A report of an own piece stores nothing.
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
`apps/server/src/auth.ts`). The page uses no client library of better-auth: three `fetch`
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
  upload, the update, the delete, the share image, and a report. A fixed window counter of `rate_bucket`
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
  asks for the right to share. `/about` names the contact page for a report (7.4).
- **Moderation of "Discover".** Four rules keep the list safe with no moderator at each hour.
  The owner lists each piece with a separate checkbox, after the checkbox of the right to share.
  The list shows only a title, a composer, and a public name as text, and the page writes them
  with `textContent`. A signed-in user reports a piece with one of four fixed reasons, and a
  report holds no free text. A piece with `DISCOVER.hideReports` reports of different users
  leaves the list at once, and it stays public for its link. A new account costs a sign-in at
  Google or GitHub, so a false hide costs three accounts, and the project owner clears it.
- **Admin tool.** The project owner acts with `pnpm --filter @pawchestra/server admin`
  (`admin.ts`): `reports` lists the reported pieces, `show-piece <id>`, `unlist-piece <id>`,
  `clear-reports <id>`, `delete-piece <id>`, and `delete-user <email>`. The tool opens the
  database of `DATABASE_URL`, or PGlite, applies no migration, and prints no email address.

## 10.9 Privacy

2.7 stays true for a visitor who does not sign in: no cookie, and no request with personal data.
An account adds these facts, and `PRIVACY` of `tools/site/src/site-pages.ts` tells them.

| Data | Where | Why |
|---|---|---|
| Name and email address from Google or GitHub | the table `user` | To show the name to the user, and to join two sign-ins of one person. |
| Public name | the table `user` | The user sets it. It shows with public pieces. |
| Session cookie | the browser, and the table `session` | To keep the user signed in for 30 days. |
| MIDI files, score texts, share images | the tables `piece` and `revision` | The library. |
| Reports: the user id, the piece, the reason, and the time | the table `report` | To hide a reported piece, and to let the project owner check it (10.8). |
| The intent of a sign-in, one word | the session storage of the tab, from the click on a provider to the return | To continue the action of the user after the sign-in (10.2). |
| The file of "Save to the library" | the session storage of the tab, from the click on a provider to the return | To upload the file after the sign-in, with no second selection (10.2). The file stays on the device until then. |
| AI keys of the user | the table `ai_key`, encrypted | To call the AI service for the user. |
| AI requests: an HMAC of the email address, the model, the tokens, and the time | the table `ai_usage` | To count the AI limits of 11.8, also after a delete of the account. |
| IP address of a request to `/api/auth/` | the table `rate_limit`, until better-auth deletes the rows of past windows | To stop a flood of sign-in requests (10.7). |
| AI prompts and score texts | the AI service that the user selects (11.8) | To make or change music. The request holds no name and no email address. |

- The sign-in sends the browser to Google or to GitHub, and that site gets the request of the
  browser. The app loads nothing from these sites on any other page.
- "Delete account" removes each row of the user at once, also the reports of the user. Only the
  usage rows stay, with no user id and with the HMAC of the email address, which only the server
  can join with an address.
- "Discover" shows a listed piece to each visitor: its title, its composer, its length, and the
  public name of its owner. It never shows the account name or the email address. A visitor who
  opens "Discover" sends one request for the list, with no personal data.
- The privacy page replaces "It has no account and no sign-in." with these facts. It replaces
  "It sets no cookies." with "It sets a cookie only after you sign in.". The section "Your MIDI
  files" says that a file stays in the browser until the user uploads it.
- Vercel Web Analytics counts a page view for each `/m/<id>` path. The id names no person.

## 10.10 First download

The first download (7.2) grows by at most 3 kB after gzip. It gets only the parts that show
before a click. These are the top nav with its paths (`ui/top-nav.ts`, `app/pages.ts`), the
setting "Show notes" and the key S of the sheet music (11.6), `app/piece-link.ts`, and the
`import()` calls. A commit states its size change (7.2).

The top nav shows the account also on the stage, so the chunk `library` loads
`LIBRARY_PRELOAD_MS` after the first piece shows (`main.ts`). "Sign in" is part of the first
download, so it shows before the chunk. The first frames of the stage run
before it. A failure of this load shows no message, and the first use loads the chunk again.

| Chunk | Holds | Loads at |
|---|---|---|
| `library` | `apps/web/src/library/`: the chunk `panel` (the panel, the pages "Discover" and "Create", the list "Discover", the menus, the dialogs, the share image, and `library.css`), the chunk `piece-client`, and their common chunk with `api.ts`, `client.ts`, and `texts.ts` | `LIBRARY_PRELOAD_MS` after the first piece shows, or before it at the first show of a page, `#library`, or "Save to the library". A `/m/` path loads `piece-client` and the common chunk first. |
| `sheet` | `apps/web/src/sheet/`, `packages/core/src/notation/`, and abcjs (149 kB after gzip) | The first use of "Sheet music" or of the editor (11.6) |
| `editor` | `apps/web/src/library/editor/`: the score editor with the versions and the AI panel, the form "Make music with AI", the dialog "AI keys", and `editor.css`. It shares `sheet/sheet.ts`, `notation/`, and abcjs with the chunk `sheet` through a common chunk. | "Create" for a user, "Edit", "Edit the score", or "AI keys" (11.7, 11.8) |

- A `/m/` path loads only `library/piece-client.ts` before the first frame of the piece: two
  requests at the same time give the piece and its MIDI bytes. The panel loads when the drawer
  shows it.
- The first download of the build with the server grew by about 2 kB after gzip: the switch, the
  load of the chunks, the host of the panel, and the link code. With `ACCOUNTS` off, `openLink()`,
  `openPiece()`, and the load of the chunk `library` stop at once, so the minifier drops their
  code, and the build with no server grew by about 0.9 kB.
- The page asks `/api/me` only when the chunk `library` loads or the piece client needs the
  user. Thus a visitor who never opens the library or "Discover" makes no request to the server,
  and the page stores no flag.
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

The server is one Hono app (`createApp()` of `apps/server/src/app.ts`) with two entries.

| Entry | Use | Database | Dev flags |
|---|---|---|---|
| `src/dev.ts` | The local server, on Node with `@hono/node-server` | PGlite in `apps/server/.data/`, or `DATABASE_URL` | on by default |
| `src/vercel.ts` | The function on Vercel | `DATABASE_URL` (PostgreSQL) | refused |

**Local run with no secret.** `pnpm dev` starts the server and the dev server of Vite
(`tools/site/src/dev.ts`), and stops both at its end.

- The server listens on `127.0.0.1` at `PAWCHESTRA_PORT`. With no `DATABASE_URL`, it opens
  PGlite, the embedded PostgreSQL (`openDatabase()` of `db/client.ts`). It applies the migrations
  of `drizzle/` at its start, also to a `DATABASE_URL`. PGlite speaks the SQL of the production
  database, so one schema and one set of migrations serve both.
- With no variable, the dev entry uses a fixed dev secret, the dev sign-in (10.7), and the
  offline AI model (11.8). Thus a clean clone runs each screen with no account at Google, GitHub,
  or an AI service. The offline model serves the free requests as a key of the server does, so
  `ServerConfig.ai.serverKey` is true with it.
- `tools/site/src/dev.ts` reads `.env` when it exists, and gives Vite `PAWCHESTRA_API`, the URL of the
  server. `apps/web/vite.config.ts` then sets the build constant `PAWCHESTRA_ACCOUNTS` (`ACCOUNTS`
  of `app/accounts.ts`) and proxies `/api/` and `/m/` to the server, in the dev server and in `vite
  preview`. The browser sees one origin, so the cookie and the origin check work as in
  production. Vite takes the port of `BETTER_AUTH_URL` with `--strictPort`, because a different
  port is a different origin.
- The server reads the template of 10.4 from `<BETTER_AUTH_URL>/index.html`, which the dev server
  answers (`devTemplate()`). The function gives `createApp()` the `fileTemplate()` of the built
  `index.html`.
- `pnpm dev:static` starts only Vite, as before. `tools/measure/src/smoke.ts` and `tools/measure/round-checks.sh`
  start no server, so they check the player with no accounts.

| Variable | Read by | Meaning | With no value |
|---|---|---|---|
| `PAWCHESTRA_PORT` | server | The port of the local server. | 8787 |
| `BETTER_AUTH_URL` | server | The origin of the site. | `http://localhost:5173`. Production stops. |
| `BETTER_AUTH_SECRET` | server | The secret of the sessions, 32 or more random characters. | a dev value. Production stops. |
| `DATABASE_URL` | server | The PostgreSQL database. | PGlite. Production stops. |
| `PAWCHESTRA_DB_DIR` | server | The folder of PGlite, or `memory`. | `apps/server/.data/pglite` |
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
| `PAWCHESTRA_SERVER_FEATURES` | server | `1` or `0` fixes the launch flag, and the server does not read Vercel Flags. | on in the dev entry. Vercel Flags in production. |
| `FLAGS` | `@vercel/flags-core` | The SDK key of Vercel Flags, for a deploy whose OIDC token does not reach the flags. | the OIDC token of the deploy |

`.env.example` lists each variable with an empty value. The server reads `.env` of the root with
`--env-file-if-exists`, and git ignores that file.

**Launch flag.** The flag `server-features` of Vercel Flags (`SERVER_FEATURES_FLAG` of
`flags.ts`) hides the features that need the server until their launch. It is off in Production,
and on in Preview and Development. A visitor with the flag off gets the player of a build with
no server: no top nav, no "Sign in", no "Discover" or "Create", no library, and no AI.

```text
 Vercel Flags        Function (createApp)                 Browser
 server-features --> launchGate() on /api/* and /m/* <--- GET /api/flags at the start
                     off: 404, and /m/ goes to /          stores the answer (FLAGS_KEY)
                     on:  each route                      loads again when it changed
```

- The gate reads the flag for each request under `/api/` and `/m/` (`flagReader()`). With the
  flag off, each route of the API but `GET /api/flags` answers 404, as a path with no route does,
  and the page of a link sends the browser to `/`. Thus the API is closed, and not only hidden.
- The reader takes the first value of this list: `PAWCHESTRA_SERVER_FEATURES`, the override of
  the Vercel Toolbar (the cookie `vercel-flag-overrides`, which `decryptOverrides()` verifies),
  and Vercel Flags (`flagsClient` of `@vercel/flags-core`). A failure of Vercel Flags gives off.
- `GET /.well-known/vercel/flags` gives the flag to the Flags Explorer of the Vercel Toolbar, but
  only for a request that Vercel signed (`verifyAccess()`). There a team member turns the flag on
  for one browser on the production site.
- `ACCOUNTS` of `app/accounts.ts` comes from the stored answer, so each module gets one value from
  the first paint. An inline script of `index.html` (`navScript()` of `apps/web/vite.config.ts`)
  sets the class `has-nav` from the same value. `checkFeatureFlags()` asks `GET /api/flags` at the
  start, and when the answer differs, it stores it and loads the page again one time. A browser with
  no stored value shows no server feature, so nothing moves for a visitor with the flag off.
- Each visit makes one request to the function and one flag request, which Vercel bills.

**Deploy.** No deploy happens until the project owner starts one (9.1). `src/vercel.ts` is
built, and the deploy changes in these ways:

- `tools/site/src/vercel-output.ts` (`pnpm vercel-output`) writes `.vercel/output/` in the Build Output
  API of Vercel, version 3. `static/` holds `dist/`. `functions/api.func/` holds one bundle of
  `src/vercel.ts`, which Vite builds, with `dist/index.html` as the template. The bundle leaves
  out PGlite through dynamic imports. `config.json` holds the routes of `vercel.json`, and the
  routes `^/api/(.*)$`, `^/m/(.*)$`, and `^/\.well-known/vercel/flags$` to `/api` stand before
  `handle: filesystem`.
- `.vc-config.json` of the function sets `nodejs24.x`, `supportsResponseStreaming`, and
  `maxDuration: 300` (`MAX_DURATION_SEC`). One deadline of `AI_LIMITS.taskSeconds` ends each
  AI task with all its calls (11.8), so its stream ends with `done` or `error` before the
  function stops. The output tool refuses a deadline at or above the function limit.
- `tools/site/deploy-vercel.sh --accounts` builds with `PAWCHESTRA_ACCOUNTS=1`, runs the output tool,
  and deploys the function with `vercel deploy --prebuilt`. With no option, it deploys the static
  site as before. Vercel runs no build.
- The function exports the listener of `getRequestListener(app.fetch)` of `@hono/node-server`,
  with response streaming on for the event streams of 11.8.
- The Vercel project needs a PostgreSQL database, the variables of the table, and the flag
  `server-features` (`vercel flags`).
  `pnpm --filter @pawchestra/server db:migrate` applies the migrations before a deploy.
- `tools/site/src/serve-output.ts` (`pnpm serve-output`) serves `.vercel/output/` on one local port, 4190
  by default, so that a person checks the bundle with no deploy. The bundle refuses each dev
  flag, so the tool gives it a database with one public piece (`seedPiece()` of `db/seed.ts`) and
  prints the link. The database is PGlite behind the PostgreSQL socket of
  `@electric-sql/pglite-socket` (`openSocketDatabase()` of `db/socket.ts`). That socket serves
  one connection at a time, so the tool sets `PAWCHESTRA_DB_POOL=1`.

## 10.12 Workspace

The repository is a pnpm workspace (`pnpm-workspace.yaml`).

| Package | Folder | Holds |
|---|---|---|
| `pawchestra` | the root | The root scripts and the configs of the workspace. |
| `@pawchestra/web` | `apps/web/` | The player: the app modules of 7.1, the HTML entries, `public/`, and `vite.config.ts`. |
| `@pawchestra/core` | `packages/core/` | The pure core of 7.1: `midi/`, `score/`, `notation/`, `seating/`, `models/`, `pose/`, `shots/`, `lens/`, `contract/`, and `math.ts`. |
| `@pawchestra/render` | `packages/render/` | The Three.js scene of 7.1 (`scene/`): the stage, the venues, the lights, the camera, the quality tiers, and the post passes. |
| `@pawchestra/audio` | `packages/audio/` | The audio of 7.1 (`audio/`): the `Player`, the decode Worker, the worklet processor, and the output chain (6.8). |
| `@pawchestra/server` | `apps/server/` | The server: Hono, better-auth, Drizzle, the AI SDK, and the routes. |
| `@pawchestra/site` | `tools/site/` | The site tools: the dev server, the build steps of the site, the deploy, and the trees of a commit (`ref-tree.ts`, `base-tree.sh`, `link-modules.sh`). |
| `@pawchestra/measure` | `tools/measure/` | The checks and the measures: the frame rate, the frozen shots, the smoke test, the size, Lighthouse, the screenshots, the e2e tests of `e2e/`, and the round checks. |
| `@pawchestra/rig` | `tools/rig/` | The tools of a body (4.4): the rig and pose probes, the body module, the close views, the Blender and Python scripts, and `ruff.toml`. |
| `@pawchestra/oxlint-plugin` | `tools/oxlint-plugin/` | The lint plugins: the anti-slop rules and the rules of the workspace. |

- **A thin root.** The root holds `tools/`, `demos/`, `assets/`, `docs/`, and the
  configs of the workspace. Each root script keeps its name: `pnpm build` and `pnpm dev:static`
  forward to `@pawchestra/web`, and `pnpm dev` starts the server and the Vite dev server of the
  app (`tools/site/src/dev.ts`). The Vite config sets the root of the app to `apps/web/` and reads
  `.env` of the repository. The build writes `dist/` at the root of the repository, because the
  deploy, `pnpm vercel-output`, and the tools read that folder. A tool finds the folder of the
  app of a tree with `webRoot()` of `tools/site/src/dev-server.ts`, so a tree of an older commit, with
  the app at its root, still works. A path of the app in the design, such as `index.html` or
  `vite.config.ts`, starts at `apps/web/`.
- **One set of checks.** `tsconfig.json` includes `packages/` and `apps/`, and the lint and
  the format scripts read them and `tools/` too. Each package of `tools/` has its own
  `tsconfig.json`, which `pnpm typecheck` runs. Thus `tools/measure/round-checks.sh` checks the workspace with no change
  of its steps. `tsconfig.base.json` holds the shared compiler options, and each `tsconfig.json`
  extends it. `pnpm typecheck` also runs `packages/core/tsconfig.json`, which has no DOM lib and
  no Node types, so the compiler refuses a DOM call or a Node global in the pure core (7.1). It
  runs the `tsconfig.json` of render and of audio too, with the DOM lib and the client types of
  Vite, so a Node global in the browser code does not compile. The `tsconfig.json` of the server
  has the Node types and no DOM lib, so a browser global in the server does not compile. The
  `tsconfig.json` of the app has the DOM lib and the client types of Vite.
- **Source packages.** A package of the workspace has `"exports": { "./*": "./src/*" }`, no
  build step, and no barrel file. An import names the file, such as
  `@pawchestra/core/score/score.ts`, and no relative import goes across the root of a package:
  the rule `pawchestra/no-relative-import-across-packages` of `@pawchestra/oxlint-plugin`
  refuses one. The rule reads only the imports of a script, so an asset import with `?url` can
  go up to `assets/`. Node runs the TypeScript file through the link in `node_modules`, and Vite bundles it. pnpm
  links a workspace package with a relative link, so `tools/site/link-modules.sh` gives the tree of
  a commit a folder of links: there, `@pawchestra/core` is the core of that commit. The user
  asked for the restructure on 2026-12-05, and the compiler now enforces the pure core.
- **Dependencies by package.** Each server package is a dependency of `@pawchestra/server`, so
  the build of the player cannot import one. Each package lists only the outside packages that it
  imports: the core lists abcjs and three, render lists three, audio lists spessasynth_core, and
  the app lists abcjs, three, and `@vercel/analytics`. Each package of `tools/` lists the
  packages that its scripts import. The root lists the tools of the checks (oxlint, oxfmt,
  TypeScript, Vite, and Vitest), each package of the workspace, three, and Playwright, so that a
  probe in `scratch/` and `pnpm exec playwright` work. Each internal dependency uses
  `workspace:*`: render, audio, the app, and the server depend on the core, and the app depends
  on render and audio.
- **The tools packages.** Each tools package keeps its TypeScript in `src/`, and its shell
  scripts, Python scripts, and configs at its root. A root script runs the file of the package,
  such as `node tools/measure/src/frame.ts`, and keeps its name and its options. The packages
  form layers, so that they make no cycle: `site` imports no other tools package, `measure`
  imports `site`, and `rig` imports both. The Vite config of the app imports the build steps of
  `@pawchestra/site`, and these read data of the app, such as the specs of the agent tools. pnpm
  warns about that cycle, so `pnpm-workspace.yaml` sets `ignoreWorkspaceCycles`. A tool finds a
  script in the tree of a commit with `toolPath()` of `tools/site/src/ref-tree.ts`: the path in
  its package, or `tools/<name>` in an older tree. In an older tree, `link-modules.sh` also
  links the packages of the tools of the working tree and gives `@pawchestra/site`,
  `@pawchestra/measure`, and `@pawchestra/rig` with `src` at `tools/`, so a new script runs there.
- **Shared code.** The server imports these parts of `@pawchestra/core`: `score/`, `notation/`
  (11.9), `contract/api.ts`, `fileTitle()` of `contract/file-title.ts` (8.2), `pageTitle()` and
  `SHARE_IMAGE` of `contract/page-title.ts` (10.4), and `escapeHtml()` of `contract/html.ts`.
  Each one is pure or holds only types and constants, so one function gives each text on both
  sides. The server imports no file of `apps/web/` or `tools/`.
- **Node runs the server from its TypeScript files**, as it runs the tools. The server code
  follows `docs/agents/code.md`.
- **pnpm.** `packageManager` and `devEngines.packageManager` of `package.json` pin pnpm 12. pnpm
  reads its settings only from `pnpm-workspace.yaml`: the default catalog with the version of each
  outside dependency (each `package.json` names it with `catalog:`, so two packages cannot get two
  versions), the overrides of 6.1, the supply-chain settings (`minimumReleaseAge`,
  `strictDepBuilds`, and `blockExoticSubdeps`, the defaults of pnpm 12), and `allowBuilds`. The
  user asked for this restructure of the workspace on 2026-12-05. `allowBuilds` denies the install
  script of esbuild, which works with the binary of its platform package. `trustPolicy:
  no-downgrade` stays off: it rejects six locked entries, and an exclude list for them is a
  decision of the owner.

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
| `flags` | 4.6.1 | MIT | The overrides and the discovery of the Vercel Toolbar |
| `@vercel/flags-core` | 1.12.0 | MIT | The launch flag of Vercel Flags |
| `@electric-sql/pglite` (dev) | 0.5.16 | Apache-2.0 | The local database |
| `@electric-sql/pglite-socket` (dev) | 0.2.19 | Apache-2.0 | The database of `tools/site/src/serve-output.ts` |
| `drizzle-kit` (dev) | 0.31.11 | MIT | The migration files |
| `@types/pg` (dev) | 8.23.1 | MIT | The types of `pg` for the typecheck |

Each license permits the use in this project (7.3). `tools/site/src/licenses.ts` adds abcjs to
`BUNDLED_PACKAGES`, and lists the dependencies of the server in a second group, "Server". It
fails when a dependency of the app, of a package that the app bundles, or of the server has no
entry. A package of the workspace
(`@pawchestra/*`) is code of this repository and gets no entry. `drizzle-orm` ships no license
file, so its entry gives the Apache-2.0 text of `LICENSE` of the root (`NO_LICENSE_FILE`). The
four dev packages get no entry, as each tool that the site does not ship (7.3). The mark of Google is a trademark, with
its rules in `assets/google-g/README.md`.

## 10.13 Rounds

Rounds 1 to 6 build sections 10 and 11, and round 8 adds "Discover" and the screens as they are
now. Round 7 builds the agent tools (12.9). Each round ends with `tools/measure/round-checks.sh` and its
design text. A "done" check needs only `pnpm dev` and a browser, with no secret.

```text
1 base ──┬── 2 score core and sheet (web) ──┬── 4 library screens (web) ──┬── 6 editor and AI
         └── 3 library API (server) ────────┴── 5 score API, AI, deploy ──┘   screens (web)
```

Rounds 2 and 3 can run at the same time in two worktrees, and so can rounds 4 and 5. In each
pair, the two rounds change different files. The web round owns `apps/web/`, and the server round
changes only one file outside `apps/server/`: the API types of `packages/core/src/contract/api.ts`,
which the web round does not change.

**Round 1: base.** It runs alone. It is built.

- **Goal.** The workspace, each new dependency of all rounds, the server with the database and
  the sign-in, and the local run.
- **Owns.** `pnpm-workspace.yaml`, `package.json`, `pnpm-lock.yaml`, `tsconfig.json`,
  `.gitignore`, `.env.example`, `apps/web/vite.config.ts` (the constant and the proxy),
  `tools/site/src/dev.ts`, `tools/site/src/licenses.ts`, `assets/google-g/README.md`, `docs/agents/commands.md`,
  `CONTRIBUTING.md`, and `apps/server/` with `env.ts`, `app.ts`, `dev.ts`, `auth.ts`, `db/`,
  `drizzle/`, and the routes `config`, `me`, and `dev-sign-in`. It also makes
  `packages/core/src/contract/api.ts` with the types of 10.6.
- **Done when.** `pnpm dev` runs with no `.env` file. `http://localhost:5173/api/config` shows
  `devSignIn: true`. In the console of the page, `POST /api/dev/sign-in` with the user `fox` and
  then `GET /api/me` give "Dev Fox". The default demo plays as before, and
  `tools/measure/round-checks.sh` passes.

**Round 2: score core and sheet.** After round 1, beside round 3.

- **Goal.** The pure module `notation/`, the sheet strip with the play cursor for each piece, and
  its controls (11.2 to 11.6, 11.9).
- **Owns.** `packages/core/src/notation/`, `apps/web/src/sheet/`, `packages/core/src/midi/` (the
  writer moves to `midi/smf.ts`), `packages/core/src/score/timeline.ts` (the ticks of a note), and
  the controls in `apps/web/src/app/` and `apps/web/src/ui/`: the bar button, the key S, the
  setting, and the place of the strip. It edits the design files 02, 03, 07, and 11, and it adds
  `notation/` to the pure modules of `AGENTS.md`.
- **Done when.** The key S shows the score of the default demo. During play, the gold cursor
  stays on the notes that sound, also after a seek and at the speed 0.5×. A solo of a seat shows
  only its staff. A dropped MIDI file shows its score.

**Round 3: library API.** After round 1, beside round 2. It is built.

- **Goal.** The routes of the pieces and of the share image, with the access checks and the
  limits. The page of a link with its tags (10.3 to 10.8).
- **Owns.** `apps/server/src/` (`access.ts`, `ids.ts`, `limits.ts`, `routes/pieces.ts`,
  `routes/share-image.ts`, `routes/page.ts`, `page/piece-html.ts`, `admin.ts`), a migration,
  `packages/core/src/contract/api.ts`, and the marks of 10.4 in `index.html`. It edits the design file 10.
- **Done when.** From the console of the page: Fox uploads a demo file with `POST /api/pieces`,
  lists it, and makes it public. In a private window, the source of `/m/<id>` holds the title in
  `og:title`. After a change to private, the same request gives the status 404 and the tags of
  the start page. Bear gets 404 for the private piece of Fox.

**Round 4: library screens.** After rounds 2 and 3, beside round 5. It is built.

- **Goal.** Each screen of 10.2, the links of 10.3 in the app, the share image, and the privacy
  page (10.9).
- **Owns.** `apps/web/src/library/` (with no `editor/`), `apps/web/src/app/piece-link.ts`, the
  changes of `apps/web/src/app/app.ts`, `apps/web/src/main.ts`, `apps/web/src/ui/drawer.ts`,
  `apps/web/src/ui/demo-list.ts`, and `apps/web/src/ui/ui.ts`, `tools/site/src/site-pages.ts`, and
  `tools/measure/src/size.ts` when the size report needs the new chunks. It edits the design files 02, 07, and
  10.
- **Done when.** In the browser: "Library", "Sign in", and "Dev sign-in: Fox" show the library. An
  uploaded file plays and has a row. "Share" makes it public, and the copied link plays the
  piece in a private window with its title. After a change to private, that window shows "No
  music is at this link." The share image shows at `/api/pieces/<id>/share.jpg`. "Sign out" and
  "Delete" work. The first download grows by at most 3 kB.

**Round 5: score API, AI, and deploy build.** After rounds 2 and 3, beside round 4. It is built.

- **Goal.** The routes of the revisions, the AI routes with the offline model, the AI keys, and
  the usage limits (11.7, 11.8). The deploy build of 10.11, with no deploy.
- **Owns.** `apps/server/src/` (`routes/revisions.ts`, `routes/ai.ts`, `routes/keys.ts`,
  `ai/`), a migration, `tools/site/src/vercel-output.ts`, `tools/site/src/serve-output.ts`,
  `tools/site/deploy-vercel.sh`, `vercel.json`, `packages/core/src/contract/api.ts`, and the scripts of
  `package.json`. It imports `packages/core/src/notation/` and changes no other file of `apps/web/`
  or `packages/`. It edits the design files 09 and 11, and its report gives each needed change of
  10.11, because round 4 owns the design file 10.
- **Done when.** From the console: `POST /api/ai/generate` streams its events and ends with a
  piece that `GET /api/pieces` lists. A prompt with the word "broken" shows one repair. A save of
  a changed score text gives revision 2, and its MIDI route gives new bytes. A text with a short
  bar gives 422 with the problem. A saved AI key shows only `last4`. `tools/site/src/serve-output.ts`
  serves the built site, and the link of its piece plays there and has its tags.

**Round 6: editor and AI screens.** After rounds 4 and 5, beside the agent tools of section 12.
It is built, with no menu "Score" (11.7).

- **Goal.** The score editor, the versions, and the AI screens (11.7, 11.8).
- **Owns.** `apps/web/src/library/`, `packages/core/src/notation/edit.ts`,
  `packages/core/src/notation/score-check.ts`, `apps/web/src/sheet/`,
  `packages/core/src/midi/test-file.ts`, and small hooks in `apps/web/src/app/app.ts`: the host
  functions of the editor and the source of the score text of the strip. It edits the design files
  10 and 11.
- **Done when.** In the browser: "Edit the score" opens the editor of an uploaded piece. A
  selected note moves up with the arrow key, Space plays the change, and "Save" makes version 2.
  "Restore" of version 1 makes version 3 with the first sound. "Change the score" with the
  offline model changes the bars of the page. "Make music with AI" makes a piece that plays and
  shows in the library. "AI keys" saves a key and shows only its last four characters.

**Round 8: Discover and the screens.** After round 6 and the agent tools of section 12. It is
built.

- **Goal.** The list "Discover" with its reports, and screens that a new user reads with no help:
  the ways to the AI, the sign-in that continues the action, the library, and the dialog "Share"
  (10.2, 10.8, 11.8).
- **Owns.** `apps/web/src/library/`, `apps/web/src/ui/music-switch.ts`,
  `apps/web/src/ui/first-screen.ts`, `apps/web/src/ui/file-picker.ts`, the hooks of
  `apps/web/src/app/app.ts` and `apps/web/src/ui/ui.ts`, `apps/server/src/routes/discover.ts`,
  `admin.ts`, a migration, and `tools/site/src/site-pages.ts`. It edits the design files 02, 10, and 11.
- **Done when.** In the browser, with no session: "Make music with AI" of the first screen opens
  the sign-in dialog with its reason. After "Dev sign-in: Fox", the AI dialog opens, and the new
  piece plays and shows in "Library". "Share" makes it public, and "Show in Discover" puts it
  into "Discover". Bear plays it there and reports it. `admin reports` lists the piece.
