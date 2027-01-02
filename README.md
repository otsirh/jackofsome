# jackofsome

Small web tools for tedious tasks. Nothing to install, no sign-up, no payment.

```bash
npm install
npm run dev
```

`npm test` runs the tests, `npm run e2e` tries the whole site in real browsers (see "Browser tests"), and
`npm run build` makes a static site in `apps/web/dist`.

## Architecture

```
apps/web/          The shell: home page, addresses, language. Knows nothing about PDF.
packages/kit/      Shared: the ToolManifest contract, styles, dialog, files, translations, storage.
packages/pdf/      Opening a PDF, passwords, saving, drawing, copying and reading pages. Shared by the PDF tools.
packages/image/    Opening images, including HEIC and SVG, scaling down and saving. Shared by the image tools.
packages/e2e/      What the browser tests are written with. Not a part of the site.
packages/deploy/   What uploads the site, and checks that it is live. Not a part of the site.
tools/<id>/        One folder per tool. Everything that belongs to it is inside.
  manifest.ts      Name, icon, color, which files it accepts and how it loads.
```

The rules that keep it simple:

1. **Tools do not know about each other.** They import only from `@jackofsome/kit`. If two tools need the same
   code, it becomes a package in `packages/`, like `packages/pdf` and `packages/image`.
2. **Each tool loads only when it is opened.** The hundredth does not slow down the first. What a tool needs later,
   such as the code that writes the file and the fonts that go into it, is fetched as soon as the need is known: a
   deploy removes the old files, a train goes into a tunnel, and whoever is working at that moment must still be able
   to save. The files that the browser keeps (see "Without a connection") do not change that: on a first visit there are
   none yet.
3. **Files never leave the browser.** There is no server, and the Content-Security-Policy in the finished build
   forbids connections to other origins (`apps/web/vite-plugins.ts`). A tool that really needs the network has to
   change this explicitly. A worker started directly from a file does not inherit the page's policy, so it is
   started with `underPagePolicy()` from `@jackofsome/kit`. The one of pdf.js is put together in the page for the same
   reason (`packages/pdf/src/worker.ts`), and so is the one that makes files of pictures
   (`packages/image/src/encodeInWorker.ts`).
4. **The home page hands out the work.** A dropped file goes to the tool whose `accepts` takes it. If there is more than
   one, the person chooses. Several files at once are routed by `acceptsMany`, and by `atMost` where a tool takes only
   so many. With a folder it is what is in it that counts. A name may say nothing, or something wrong, so `realType()`
   in `packages/kit/src/files.ts` looks at how the file begins. Text that is of no other kind, such as a log or source
   code, counts as `text/plain`. A drawing (SVG) is text too, but goes where pictures go, unless it is called `.txt`.
   The tools go by the contents too: a PDF called `.docx` opens, and a Word file called `.pdf` is told what it is.

### A new tool

1. A folder `tools/<id>/` with `package.json` (named `@jackofsome/<id>`) and `manifest.ts`. The `id` field must match
   the folder, and `accent` must be a color on which white can be read. The tints and texts that are made of it can then
   be read as well: `packages/kit/test/accent.test.ts` computes them for every tool.
2. A React component as the `default` export, taking `ToolProps`, and beside it its `messages` (see "The first visit to
   a tool"). In its styles, whatever has letters in it or is pressed counts in `rem` (see "Larger letters"). Its button
   for the finished file is a `DownloadButton` from `@jackofsome/kit`, which Ctrl+S presses too (see "Without a mouse"),
   and which has one for sharing beside it on a phone (see "Shared from a phone").
3. The name and description in all languages are in `about.ts`, and the on-screen texts in `src/locales/<language>.ts`.
4. `npm install`.
5. A test in `e2e/` that goes from a file dropped on the home page to what the tool gives back (see "Browser tests").
   And the same in short in `apps/web/e2e/offline.spec.ts`, which has every tool do its work without a connection, and
   all that the tool can say in `apps/web/e2e/narrow.spec.ts`, which looks whether it fits on a small phone, and in
   `apps/web/e2e/translated.spec.ts`, which looks whether it survives a translation.

The address `/<id>`, the card on the home page, the page for search engines and the heading that a screen reader finds
appear by themselves. The tool brings its `<main>`. Static files from npm packages (wasm and the like) are declared in
`jackofsome.assets` in `package.json` and reached with `toolAssetUrl()`. Their address changes with their content. Those
that the tool cannot do its work without are named in `jackofsome.ahead` too, and are then there without a connection.

### Dropped and pasted files

A file may be dropped or pasted anywhere on the page. `usePageFiles()` from `@jackofsome/kit` takes both, and `Dropzone`
and `TextPane` have it inside, so a new tool need not do anything for it. The box lights up as soon as a file is over
the page. Of two boxes the nearest one takes the file, and a pasted one goes where the cursor is, or else into the
first. If another file is still on its way to that box, the new one goes into the other, as long as that is empty and
the file was not dropped right on the first. What is pasted where a password goes is for that field, and never a file to
open.

Work that is open must not be lost to a file that was dropped by mistake. So with something on the page every tool
says for itself what it still takes: `resize`, `pdf-pages` and `pdf-compress` add the files, `annotate` goes over to the
new one, but asks first if there is something to lose, and `pdf-sign` and `pdf-redact` take nothing. A text in a
`TextPane` gives way only to a file dropped on that very pane, or to one from the home page, and what somebody has typed
can be brought back then (see "Work that is in no file").

A tool that has room for one file takes the first of several (`atMost`), and the shell says above it which one that was.
A dialog lies over the shell, so it says so itself (`onlyTaken` in the texts of the kit).

A folder comes as a file too, one that nothing can be read from, and only during the drop does the browser say which one
that is. So `filesOf()` marks it then, and it goes on its way like any other file. `resize`, `pdf-pages` and
`pdf-compress` open it with `openFolder()`: they take what they can open in it and in the folders inside it, in the
order that a person sees it in, and the shell says which files they left out. What a system keeps in there for itself is
passed over in silence. A Mac shows some folders as one file, such as a document of Pages, and those are not looked
into. After 5,000 files and folders it is taken for the wrong folder, perhaps the whole disk, and the person is asked
for a smaller one. The tools that have room for one file say that this is a folder.

A page is only told where a file is, and reads it when it needs to. By then the file may have been moved, or the stick
that it was on may be out, and every browser has words of its own for that. So each file is read with `readBytes()`,
which fails with a `FileError` when there is nothing to read any more, and `fileFailures` in the texts of the kit has a
sentence for every reason. Such a file is not called damaged. A browser that is asked for a picture does not tell the
two apart, so `openImage()` asks the file itself. What was there before stays: `pdf-compress` keeps a single file that
it has opened, and with several, as `resize` does, the last result of each.

A file may also be too large, and that too every browser says in its own way, or not at all. Chrome takes none of 2 GB
and more, Firefox gives a part of one of 4 GB and more, and a text of more than half a billion characters comes out
empty in Chrome. So if something goes wrong with a file of more than 200 MB, and the file is there up to its last byte,
its size is taken for the reason (`orNoRoom()` in `reading.ts`). A smaller one may just as well have met another
trouble. The four PDF tools have been tried with files of up to 1.9 GB.

Nor is there always room for what a tool makes. Chromium keeps such files in a store of its own. In a private window
that has 2 GB on a computer, and on a phone with 4 GB of memory 40 MB for all private tabs together. A file without room
is made all the same, with its size and its type, and nobody hears that there is nothing in it. What nobody has any more
goes on taking up room, and a full store does not make the browser look for it: the sixth photo of 12 megapixels came
out empty, though the five before it were long gone (measured on 2027-01-02 in Chrome 113 on Android 14 and in Chrome
134 on Android 16). So no tool makes a file with `new Blob()` or `toBlob()` by itself. `wholeBlob()` and `withRoom()`
(`blobs.ts` in the kit) look whether all of it is there. If not, they ask for memory, upon which the browser throws away
what nobody has any more, and make the file again. That it has looked they know from something that nobody had from the
start, and that is gone by then: after 20 milliseconds, or after seconds on a busy computer. Until it has looked they
ask again, for a page that has just taken hundreds of megabytes is not heard the first time. What still has no room goes
to the place that a browser keeps for the files of a site, where neither another site nor the person comes across it. In
a private window that place is only in memory, too, and has more room: 230 MB on those phones, and 10 GB on a Mac.
Otherwise it is on the disk, in a folder of the page, which takes it away when it is left. If a phone has ended the page
before that, the next one that is opened does so (`jackofsome:files:aside` tells it that there may be something). If
there is no room anywhere, the page says so, and the work stays as it is. So a tool first asks for the `finishedFile()`
of its bytes, hands that over with `downloadBlob()`, and only then says anything of a new file: "Downloaded and checked"
must not stand there if there is none.

In a tool with room for one file, the last one that comes counts: nobody should have to wait until the wrong one is
open. So the box stays on the screen while a file is being opened, and a file that is ready later than the one that came
after it takes the place of nothing. Each tool sees to that itself, and for as long as its code is still loading, the
shell does (`Loading` in `Shell.tsx`). If the first file opens while the person is still choosing another one in the
box's file picker, the box is gone, but `Dropzone` gives the tool what is chosen there all the same.

While a file is on its way, the box says "Opening…". Pictures and texts are nearly always there at once, and for them it
does so only after 0.4 seconds, because a message that comes and goes would only flicker.

A file can be there to be chosen, and still has to come from iCloud or from a network drive first. That takes minutes,
or never ends, and no browser says so. So when not a byte of a file is here after ten seconds (the same `SLOW` as for
the files of the site), the page says that it has not arrived yet, and that it will go on with it as soon as it is here.
Nothing is given up. All of this is in `packages/kit/src/late.ts`. Whoever waits for a single file has `useLate()`,
which looks into it only if it is not open by then. The box that a tool starts with has it inside, and the tool tells
the box what is being opened (`opening`): the file may have come before the tool. A tool that opens several files one
after another calls `arrivalOf()` before it begins with one, and gets a `LateError` if that one is late: then the others
go first, and this one has its turn once it is here. As long as one is late, the next ones are waited for only a second,
because they may all lie in the same place. Of several files on the home page a late one goes by its name, so that the
tool can go on with the others. Only the beginning of a file is looked at: one that stops half-way is not noticed, and
neither is a folder of which not even the list arrives.

Whatever nobody takes, the shell turns away, files as well as links (`ignoreStrayDrops()` in `Shell.tsx`): left to
itself, a browser opens them, in a new tab or in place of the page. Only text fields still take text and links.

### Files that are opened with the site

Whoever has installed the site on a computer, as Chrome and Edge offer to do, finds it there under "Open with" for every
kind of file that a tool takes. Such files come to the home page and go the same way as dropped ones. They are only
read, and nothing is ever written back into them. The system learns the kinds from `file_handlers` in
`apps/web/public/manifest.webmanifest`. What the tools take is in their own manifests, and
`apps/web/test/openWith.test.ts` makes sure that the two say the same.

The browser tests have a stand-in for a browser that does this. With the site really installed it was tried in Chromium
158 on 2026-12-26, which needs no window for it if it is asked by its DevTools protocol (`PWA.install`,
`PWA.launchFilesInApp`).

There is no `share_target`, with which a phone would offer the site for sharing a file as well: the browser sends such a
file to the address of the site, only a service worker can keep it from leaving, and if the browser has let go of that
one, the file goes to the server.

### Large texts

A log or an export can have hundreds of megabytes, and a text box lays out every line of it, anew at each letter typed.
With 100 MB that took Chromium 12 seconds and Firefox 13, and Chromium needed 7 GB of memory for it. If all of it was
one line, as programs write JSON, the tab was gone, and Safari's engine took 42 seconds for half as much (measured in
January 2027). So a box takes no more than 3 million characters, and no line of more than a million, which are the
harder ones for Safari. On a phone it is half of that, which nobody has measured on a real one (`isLarge()` in
`textBox.ts`).

Of a larger text the box shows a part of 100,000 characters and cannot be written in, and a sentence below it says so.
Everything else goes by the whole text: the comparison, the tree, "Formatted", "Copy" and "Download". A large text that
is pasted does not get into the box either. It comes like a file, and what somebody had typed there can be brought
back. Nothing changes for other texts, and one that grows while somebody types stays as it is.

Reading a file, parsing and comparing have the page's turn in between (`breathe()`), and the page says "Opening…"
meanwhile. With 100 MB it stands still for less than half a second at a time, and with 500 MB for less than two seconds
(measured on 2027-01-02 in Chromium, Firefox and Safari's engine on Linux). Only a single line is compared in one go:
two JSONs of 100 MB, each on one line, hold `diff` for up to 1.3 seconds, or 2.3 if case does not count, and with 500
MB it is five times as much. What a browser has no room for at all, such as more than half a billion characters in
Chrome, is refused with a sentence.

### Names of finished files

A finished file is called after the one it was made from: `newFileName()` from `@jackofsome/kit` puts the new ending,
such as `-signed.pdf`, in place of the old extension. Left to the browsers, a name that is too long for the system
loses that ending, or the file is not saved at all, and the page hears of neither. So the function cuts the old name
itself, to 230 bytes together with the ending: Linux and Android take 255, and a browser adds to the name while it
saves. Control characters, direction marks and the characters that Windows refuses go out too, and a name that Windows
keeps for a device, such as `aux.png`, gets a `_` in front of it.

`json` gives a file back under its own name, laid out as well as in one line (`fileName.ts` there). The data in it is
the same, and whatever reads a file such as `manifest.json` looks for exactly that name. The original does not suffer
from it: a browser puts a number behind a name that is taken. A file with another ending gets `.json`. A text that was
typed, or pasted over all of a file, is called `data.json`.

Several files are handed over in one ZIP, which `zip()` from the same package writes itself. The names in it are made in
the same way, and one that is there already gets a number (`uniqueNames()`). The archive passes for one made under Unix:
in one from DOS the `unzip` of a Mac does not know Cyrillic letters, although they are marked as UTF-8.

It is always one archive, however much goes into it. Above 4 GB or 65,535 files the numbers in a ZIP need longer fields,
which came with a later version of the format (ZIP64). They stand only where a number needs one, so any other archive
opens in old programs as well. Several archives of up to 4 GB each would only move the trouble to the person: a browser
may ask before it saves a second file, and unpacked they are several folders.

Tried on 2026-12-26 with 4.4 GB made by a script: Chromium, Firefox and WebKit put the archive together and save all of
it, and `unzip`, Python and the `ditto` of a Mac get every file out of such an archive. Windows and phones have not been
tried. Two browsers have limits of their own, whatever the size of the numbers:

- Firefox takes the whole archive into memory while it saves it. On a computer with hardly any left, the download of
  4.4 GB stood still in two of four tries, and a page hears nothing of that.
- A private window of Chromium has room for 2 GB of what a page has made. What goes beyond that is put elsewhere (see
  "Nor is there always room" above), and takes longer.

For the checksums all files are read once more, one after another. The button says meanwhile that something is being
prepared, the page goes on, and whoever leaves the tool gives the archive up.

### Several files in a list

`resize` and `pdf-compress` work on many files and hand over one for each of them. What the person sees is the same in
both and comes from the kit (`FileList.tsx`): a row for each file (`FileRow`), with what came of it, a button for that
one and a button that takes it off the list, and above them how much all of them took before and take now
(`FilesTotal`). `useDownloadAll()` is for the button that hands over all of them: a single file as it is, and several in
one ZIP. To be shared, they all stay as they are.

- The files are worked on one after another. Each needs several times its own size in memory, and on a phone Safari ends
  a page that takes too much.
- What is wrong with a file is said in its own row, and the others go on. When the work on one fails, what was made of
  it with the settings before can still be had: if the file is gone by now, nobody can make it again.
- A row that is taken off the list lets go of everything that belongs to it, and the work on it is given up. Opening a
  file cannot be called off, and one that first has to come from iCloud or a network drive may take minutes, or never
  come. So the next one waits three seconds for it to let go of its memory, and then goes on without it (`orGivenUp()`).
- A file that does not arrive lets the others go first (see "Dropped and pasted files"). Its row says so, and all that
  is finished can be downloaded without it.

### Files on an iPhone

An iPhone saves pictures, archives and JSON after a question, into its app Files. A PDF it does not save, whatever the
`download` of the link says: it shows the PDF in place of the page, and the name of the file is gone. Whoever has just
signed a contract would have to find the way back to the tool, and would have nothing. So there `downloadBlob()` hands
over a PDF of no particular type (`application/octet-stream`), and Safari saves it like the others, under its name. This
was seen in iOS 27.3. Playwright's phone does not do it by itself, so in the browser tests it is made to complain about
such a PDF (`packages/e2e/src/iphone.ts`).

### Open inside another app

Whoever follows a link in Messenger, in Viber or in a mail program often does not come to their browser, but to a view
inside that app. Whether a file can be saved there is up to the app. In the web view of macOS 27, which has the engine
of Safari, nothing came of a link to a file, or the file took the place of the tool and the work was gone: whatever the
link said, and also from inside a frame. The share sheet does not depend on the app. In the web view of iOS 27.3 it has
the file under its name, and "Save to Files" (all tried on 2026-12-26). So this is what the site does there, and nowhere
else:

- **It says so before anybody begins to work** (`apps/web/src/InsideApp.tsx`), with its address and a button that copies
  it. Nothing is in the way of whoever goes on all the same, because some apps do save files.
- **"Download" opens the share sheet of the system,** where the file can be saved or sent on. `downloadBlob()` does
  that, so it goes for every tool. A page that cannot share, as on Android, follows the link as before. Nobody can tell
  then what has become of the file, so the notice comes back.
- **A file that was finished too late waits.** The sheet opens only right after a press, in Safari's engine within two
  seconds. After that the shell says that the file is ready, with a button that hands it over at once. A tool that takes
  a while to make a file passes `useUpToDate()` along with it, so that one without the latest changes is not handed
  over.
- **The work is in a file only when the person has it.** This is what `downloadBlob()` returns in the end. Whoever
  closes the sheet does not have it, and hears no reproach.

A page cannot ask where it is open, so `isInsideApp()` goes by the name of the browser. That of a view on an iPhone or a
Mac lacks the word "Safari", that of one on Android has `wv` in it, and some apps add a name of their own. A warning in
a browser that saves files would do more harm than a view that nobody has noticed, so whatever is in doubt is a browser
(the names are in `packages/kit/test/insideApp.test.ts`). Messenger, Viber and the others have not been tried
themselves, and neither has Android.

### Shared from a phone

Whoever has signed a contract on a phone mostly wants to send it to somebody, and would first have to look for it among
everything that was ever downloaded there. So on phones and tablets a second button stands beside the one that
downloads, and opens the share sheet of the system. It comes with `DownloadButton` and with every row of a list. What a
tool says for it is only of which type its file is.

- **It goes the way of the button beside it.** Both call the same function of the tool. That one gets `'download'` or
  `'share'`, and hands it on to `downloadBlob()`. So all that holds for the one button holds for the other, and none of
  it is written twice: the check in `pdf-redact`, the questions in `pdf-sign`, a text that is still being typed, a
  second press, and a file that was finished too late and waits for a press of its own (see "Open inside another app").
  A tool that has to ask something first remembers how it was asked for the file, and the button with the answer says
  so: "Share as it is".
- **It is there only where it is of use** (`isShareable()`): on a device for fingers, in a browser that can share a file
  of this type, and not inside another app, where "Download" opens the sheet already. Chrome on Android says of any file
  that it can be shared, and then refuses all but a few types. PDF files and pictures are among those and JSON is not,
  so `json` has the button on an iPhone alone. No phone with Android was at hand to try that.
- **Several files are shared as they are,** and not in an archive, so that an iPhone can save all pictures to its photos
  at once. If the system does not take so many or such large ones, the page says so, and "Download all" is still there.
- **A single file that the sheet does not take is saved** like any other, so that nobody is left with nothing.
- **No row of buttons gets higher by it,** in any language, on any phone or tablet: `apps/web/e2e/share.spec.ts`
  compares the rows with it and without it. It has its room from the margins of the others, and from words that an icon
  beside them says as well. All of that goes by the class `btn-share`, so on a computer everything looks as it did.

It is called what the system calls it in each language, as seen in iOS 27.3, and has the sign that people know from
there: an arrow out of a box with Apple, and three points that belong together elsewhere.

### Download pressed twice

Many people press every button twice, and would get two files and wonder which one is right. So `downloadBlob()`
from `@jackofsome/kit`, the only way a tool hands over a file, gives the same one once: for a double click, for Enter
pressed twice or held down, and also when the file takes a while to be made. Pressed again a few seconds later, it comes
again.

The same file means the same name and the same bytes. What has changed is handed over however fast it is asked for, and
a press that led to a question or a mistake, and to no file, does not count. Nor does one that shares the file, if the
next is to download it. A second press is known by the clicks that the browser counts, at the speed set in the system.
Keys and fingers nobody counts, so for them it is one second. After something was dropped, pasted or chosen, the next
press is a new one.

A new PDF and a ZIP have the time in them and are never the same twice, and two blobs cannot be compared on the spot.
For these the argument `madeFrom` says what the file was made from: an object that stays the same one for as long as the
file would be the same, such as the list of pages in `pdf-pages`.

### Everything else pressed twice

The same people double-click the bin of a page, and so does a hand that shakes. By the second click the next page has
taken that place, or a dialog has opened there, or the page of a PDF has come out, on which a click puts something.
Nobody can have seen that yet. So the page never hears of such a press: `ignoreSecondPress()` from `@jackofsome/kit`
keeps it away, for the whole site at once.

- A press is the second one if it comes less than half a second after the page has shown what the first one did, at most
  30 pixels away from it, and what was pressed first is not there any more. The clicks of a mouse are counted by the
  browser, at the speed set in the system, so for them it can be longer.
- Enter and the space bar have no place, they press what has the focus. Theirs is the second one if the page itself has
  led the focus there since the first one (see "Without a mouse"). That goes for a text box as well, where Enter would
  put a line break in the place of what is marked. Only whoever has held the key down there until it repeated itself has
  seen where it led, and the next press counts at once.
- On a button that is still there every press counts, because zooming, turning and undoing take several. If the second
  one would only take back what the first one did, or do it once more in the same place, the button says `data-once`:
  a page in `pdf-pages` and "Select all", "Box", "Signature", a radio button in a form, what can be folded in `json`,
  "Swap" in `diff`, "Bring it back" below a text box. A button that opens the file picker of the browser is one of them
  without saying so: asked twice, a browser may show the picker again once it is closed.
- Half a second after a press that counted, the next one does. So whoever deletes page after page in the same place gets
  on, but by no more than two in a second. Pressing once more is little against a page that is missing unnoticed.
- The click that browsers send after something was dragged has pressed nothing, and the next one is no second press. The
  tool that was dragged in says so with `nothingPressed()`, or a page that is clicked right after it was moved would not
  be chosen.

A check box goes on and off with a double click, as it does everywhere else.

### A message while somebody works

What has come of something is said above the work: that a file is ready, that it could not be saved, which files were
left out. That may come a while after the button was pressed, and it would push the page down under a box that is just
being drawn over a name. So these messages stand in `<Notices>` from `@jackofsome/kit`, in the tools and in the shell,
and the work keeps its place on the screen:

- **As long as the mouse, a pen or a finger is down, nothing comes there and nothing goes.** What the toolbar of
  pdf-sign says is in `<Still>`, which does the same. And a page that glides somewhere by itself stops at a press:
  whatever leads it there does so through `glide()`.
- **What a message does, it does with the work as it is by then.** While nothing changes there, its buttons know only
  the work from before, and a palm may lie on a tablet for minutes. So a press on one of them lets go of everything else
  first. And a font that has arrived starts the download of pdf-sign (`Trouble`) only once nothing is held. Before that,
  a text that was just being moved was in the file in its old place.
- **What comes and what goes moves the page along,** so that the work stays where it is. Browsers do that too, but not
  near the top of a page: measured on 2026-12-26 in Chromium, Firefox and WebKit. At the very top a page cannot be
  scrolled up any further, and the place of what has gone stays empty until something else is said. A page that is all
  in the window cannot be scrolled at all, and gets longer by as much as it takes. Only what changes on the page counts
  for that. When a page gets shorter, or another one comes in its place, the browser scrolls by itself, and whoever
  chose a tool far down on the home page would see an empty page if that were made up for. A page that was just gliding
  somewhere stops half-way when it is moved. So it sets out again, or a text that somebody types would stay under the
  keyboard of a phone.
- **Whoever has done nothing since the button was pressed is led to the message:** `ref={bringIntoView}`. Whoever has
  gone on, which is to scroll, to type or to press something on the page, stays there. `UnseenNotice` then shows at the
  bottom how the message begins, with a button that leads there. A screen reader reads the message itself when it comes,
  and not this.

The bottom of the window is not always in sight: the keyboard of a phone covers it, and the page may have been made
larger. So what floats there has `ref={floatInSight}`, which keeps it at the bottom of what is seen, and off whatever
has the focus. A phone with its keyboard up leaves 370 pixels, and a message of four lines lay over the field that
somebody was filling in. Now it stands under the toolbar if there is more room, says less if there is little, and waits
under the keyboard if there is none. What has buttons of its own around a text that is being typed says `data-draft`,
and then they stay free too.

The box for a text on a page or on a picture opens where somebody has pressed, and a phone brings its keyboard up over
that place. `useAboveKeyboard()` takes the page along, by no more than it has to. Safari does not do so by itself: such
a box gets the focus with `preventScroll`, because on a computer the page is to stay where it is. It also has a strip of
up to 18 pixels over the keyboard's end of the window for its own bar, where a press only closes the keyboard, so the
text stops 24 pixels above it. This was tried in iOS 27.3 on 2026-12-26. Browsers also go to the end of a long text that
is pasted, but only as far as if there were no keyboard, and Firefox does so when the page is on its way already, which
ends that way. So once the page is at rest, it is seen whether the text is still covered. That is asked only after the
page has been drawn: a busy one that is sent the same way again and again before that goes nowhere in Safari's engine on
a Mac. And it stays where it is for as long as a finger is down: many press twice where once is enough, and the second
press would meet something else.

`packages/kit/src/atWork.ts` knows what the hands are at, for the whole site at once. A button that asks for something
is known by its looks: the one that stands out and the one right before it, or one in a message. New files ask for
something as well, and so does another language.

An iPhone does not always say that a finger was lifted. If a touch in a text brings up the menu with "Paste", or
selects a word, the page hears that the finger came down, and of its end only with the next touch, or never. That next
one is then called the second on the glass (seen in iOS 27.3 on 2026-12-27). The page would wait with its messages,
with ⌘S and with a text that is still covered, and pdf-pages would not take the page under a finger that rests. So
whatever the page hears of a text only once nobody touches it any more, such as a key or a paste, says that the finger
has gone (`lifted.ts` in the kit).

### Work that is in no file

Before work is lost, a tool asks: when the person closes the tab or follows a link (`useUnsavedGuard()` from
`@jackofsome/kit`), and before another file takes the place of the open one. Whether there is anything to lose is one
rule, so that all of them ask alike: `hasUnsavedWork()`, beside `useHistory()` in the same package. It compares the
history with where it was when the last file that the person has got was asked for:

- What is on the screen counts, unless it is what went into that file. That goes for less than the file has as well:
  whoever takes a step back after the download probably wants another file.
- An empty screen stands for what undo would bring back to it.
- What redo leads to counts too, unless it was a step of the history by then: it is in the file, or was taken back
  before the file was made.

So nobody is asked who has only opened a file, nor who has downloaded the work and undone all of it after that. Each
tool says for itself which states are blank: no boxes, no marks, or the pages as they were when they were opened.

Some files take a while to be made, and the page goes on meanwhile. Whoever deletes a page by then, or chooses another
format, gets a file without that, and nothing about it would look wrong. So every tool with such a file keeps what it
was made from, and says so if the work has changed by the time that the person has it (`<Outdated>`). It says nothing
more once the work is again as it is in the file. What is changed later is not in the file either, and everybody knows
it.

A phone loads the page anew when somebody pulls it down past its top, which is soon done by mistake while scrolling up.
An iPhone does not even ask before that: Safari has no `beforeunload` there. So as long as there is something to lose,
the page cannot be pulled (`holdPull()` in the kit). What Safari obeys was tried in iOS 27.3. It is
`overscroll-behavior-y: none` on `html`: neither `contain` holds the page there, nor `none` on `body`. Older iPhones are
said to reload in spite of it. There the page takes a pull for itself if it begins at the top, but one that begins
further down and goes on past the top still reloads. On every iPhone the button in Safari that loads the page anew does
so without a question, and so does closing the tab.

Pulled to the side past its edge, a page makes way for the one before it: in most browsers with two fingers on a
touchpad, and in Edge on Windows with one finger on the screen. As long as there is something to lose, that is held back
in the same way. Where there is a touch screen it is held back also while a file is only open (`shell.css`), or whoever
begins to move a page of it to the right would find it closed.

What takes a while, such as a file that is being read, comes into the history with `insert` or `rebase`, and never with
`set`: something may have been undone in the meantime, and `set` would take away that it can be redone.

`json` and `diff` ask nothing inside the site, because nothing is lost there: they keep their texts and the options that
were chosen until the tab is closed (`keep()` in the kit), and whoever comes back finds them as they were. All of that
stays in memory. The storage of the browser and its history would outlive the tab. So the text of a large file takes up
memory also while the person is elsewhere on the site. What is made of it, such as the tree, is let go and made anew.

Closing the tab does lose the texts, and the browser asks first, wherever on the site one is by then. But most texts are
opened from a file or pasted, and are still where they came from. So it asks only about one that somebody has typed or
changed, and that has not been copied or downloaded as it is now (`textBox.ts` in the kit). It does not ask when the box
is empty.

When such a text gives way to a file, or to "Clear", the pane says that it is not lost and has a button that brings it
back. So does Undo in the box, as long as nothing has been typed there since. Only the last such text is kept, and no
longer than until a new one is begun in the empty box. The browser cannot undo this by itself: a text that a page puts
into a box is no step for it. Worse, in Chromium and Safari the steps before it stay, and "Redo" would write letters of
the old text into the new one. So `TextPane` puts up a new box for every text that nobody has typed into it.

A selected text can be dragged from one box into another. Safari has changed both before it tells the page of the first,
and React writes what it knows into every box that it draws anew: the text would be in neither. So `keepChanges.ts` in
the shell sees to it that the page hears of the first box before the second one changes. With Undo, Chromium too changes
both at once, and then React has to hear of both together. In Safari and Firefox the page hears only of the box that the
text was dragged into, and puts it back into the other one itself. A text that is dragged about within its box is left
to the browser. When the tab is closed, what was dragged from box to box counts as typed: it is nowhere else.

### What a browser would keep

Browsers offer to keep what people type, and to fill it in on other sites and other devices. What is typed here belongs
to a contract or a bank statement, and must not turn up anywhere else. `autocomplete="off"` alone does not see to that:
each browser goes by something else. All of this was tried on 2026-12-26 in Chromium 158, Brave 159 and Firefox 162.

**The password of a file** is taken for the login to an account on the site. `PasswordDialog` has an answer for each:

- Chromium and Brave do not ask about the code of a card. They know one by a word such as `verification` in the `id` of
  its field, so that word is in ours. Nor do they fill in there what they have kept.
- Firefox asks as soon as a form is sent, also if the page stops that at once, and when a field with something in it
  leaves the page. So this form is never sent: the press of "Open" does the work, and browsers turn Enter into one. And
  the field is emptied before it goes. What Firefox has kept, it fills in only where a form leads to the site. This one
  leads to `about:blank`.
- Safari asks only if it finds a word such as "login" around the field. It finds none, in any tool and any language. The
  `name` of the field has to stay `password`: with another one Safari takes the Greek field for a code from a message.
  Safari cannot be asked like the others. Its own script and its own words, from macOS 27.3, were run in Playwright's
  WebKit.

Except in Safari, a small key stays in the address bar, with which a person can still keep the password. Only a text
field whose letters CSS turns into dots is without it, but there a screen reader is given the letters, and not the dots.

**An address or a card in a form** is known by words such as "Street address" and "Card number". Chromium, Brave and
Firefox look for them in an `aria-label` too, but not in a `title`. So a field of a form has its name only there, and
for a screen reader it is the same name (`FormField.tsx` in pdf-sign).

**A longer text**, such as the notes in a contract, JSON or a text to compare, a browser writes to the disk, into the
file with which it brings its tabs back. It is still there after the browser is closed, and nobody has any use of it,
because in these tools a text does not come back with its tab. `autocomplete="off"` does keep a browser from this. The
name that is typed for a signature, a single line, was not found there. But no browser promises that, so every field has
it.

**What is sent away while somebody types** goes past every rule of the page, because it is the browser that sends it.
Edge looks at the spelling with the help of Microsoft, unless a person has switched that off, and it can guess the next
words of a sentence there as well. Chrome asks Google, if a person has chosen the "enhanced" spell check. That is what
[Microsoft](https://learn.microsoft.com/en-us/legal/microsoft-edge/privacy) and
[Google](https://support.google.com/chrome/answer/12027911) say themselves. `spellcheck="false"` and
`writingsuggestions="false"` tell them to leave a field alone. So every field that a person writes in gets all three
from `STAYS_HERE` in the kit, and a test looks for one that does not (`packages/kit/test/not-kept.test.ts`).

### Printing

On paper there is what the person made: the comparison, the JSON, the picture with its marks. What belongs to the screen
stays there, such as the header, the text boxes and everything to be pressed, and the letters are dark on white in dark
mode too. Each tool says so in its own styles, under `@media print`, and what holds for all is in the kit and the shell.

- On a computer, browsers leave backgrounds out. So nothing may be told by its background alone: on paper `diff` strikes
  out the words that were taken out and underlines the ones that were put in. It does so too where the system puts its
  own colors in place of ours, and on no other screen, because a line through figures makes them hard to read. A space
  has a frame there instead: with a line through it, the one before a sum would look like a minus.
- An iPhone prints backgrounds. So what is gray around the work on the screen is white on paper (`--sunken`).
- A list that the screen shows in parts is printed whole. The tool puts the rest on the page while `usePrinting()` from
  the kit is true, up to 10,000 rows. After that the paper says how many are missing. What is folded stays folded. Of a
  text in `json` there are up to 500,000 characters, and if there are more, the paper says that this is only the
  beginning.
- At the end of a sheet, Firefox and Safari cut through the letters of what stands in a grid, and Safari through those
  in a button. Nothing that may run on to the next sheet is in one of them there.
- Nothing is `sticky` on paper. Safari has it stay at the top of the window there too, and if the page was scrolled, it
  lies over what is in the middle of a sheet.
- Afterwards the page is still where it was (`stayWhenPrinted()` in the kit). On paper it is often only a sheet long,
  and Chromium and an iPhone leave it scrolled no further than that, also when somebody has only looked at the preview.
  A slow phone tells the page so only when it is on the screen again. So from `beforeprint` on it is not the person who
  scrolls.
- A canvas that is drawn anew while the page is on its way to the printer, Chromium puts into a PDF stroke by stroke,
  and with it what the later strokes cover. The file would have the whole photo in it, with everything that is hidden.
  So `annotate` leaves the picture as it is then, and only puts a text that is still being typed on top.
- `pdf-sign`, `pdf-redact` and `pdf-pages` do not print what they show: it has fewer pixels than paper has dots, and
  pages far from the screen are not drawn. In its place there is a sentence, `PrintInstead` from `packages/pdf`, that
  says to download the PDF and to print that. They cannot do it by themselves: a browser that has begun to print does
  not wait for the file to be made.

### Images

The tools open images with `openImage()` from `packages/image`. Whatever the browser can read, the browser reads. Only
Safari reads HEIC from an iPhone, so the others get a decoder: libheif, compiled to WebAssembly. It runs in a separate
worker, under the page's policy (rule 3), and is downloaded (about 1.5 MB) only when such a file shows up. iPhone photos
are in Display P3, and `sniff.ts` recognizes that from the file itself. Otherwise the colors come out paler. Firefox
cannot be told what colors the pixels are in that a page hands over, so there the worker turns them into sRGB
(`displayP3.ts`). Cameras by Canon, Sony and Nikon also take photos for HDR: HEIC with ten bits, in which light goes by
another curve (PQ or HLG) and far beyond white. libheif hands that over as it is, and read as sRGB it is flat and dark.
So the worker turns it into light, and the light into the colors of a normal screen (`signal.ts`): up to three quarters
of the light of white paper nothing changes, and everything brighter shares the steps that are left. Safari does this by
itself, with about half the light, as all programs of Apple do. Safari 18 does it only for what it shows in a page, and
opens the file much too dark, so `openImage()` gives it such a photo by way of an `<img>`. Photos from phones also hold
a second image, a gain map: how much brighter than white each place may get on a screen for HDR. Here it is never
wanted. Safari knows that (measured on 2027-01-02 on iPhones with 26.2 to 27.2 and on a Mac with 27.3), but the build of
its engine that the tests run in (Playwright's WebKit 27.2) puts the map on top when a page asks for the pixels: bright
places burn out, and the colors come out pale. No later Safari shall do that here, so `openImage()` gives the browser a
copy of such a file in which nothing leads to the map (`gainMap.ts`). A decoder that does not come says nothing about
the photo, which then waits for it (see "When a file of the site does not arrive"). For that `openImage()` takes a
signal, which says when the photo is not wanted any more. `resize` does the other images first, so it gives none, gets a
`LoadError`, also when the decoder is not here after a second, and waits for `loadDecoder()` itself. In `pdf-pages` the
HEIC photos stand in a line of their own, so that no other file waits for the decoder, which a filter in an office may
never let through. When they come, their pages go to where they were given.

A file may be cut off: a download or a copy that stopped half-way. No browser says so. Measured on 2026-12-25 with half
a JPEG: Chrome refuses it without a reason, Firefox leaves the missing part white, and in Safari's engine the whole
image comes out black. So `openImage()` first finds out from the bytes whether the image is all there (`whole.ts`), and
stops with `CutOffError` if it is not. What is missing only after the image is no reason to refuse it: the later frames
of an animation, the second image in a HEIC, the end marker of a JPEG. That marker is put back (`jpeg.ts`), because
without it some browsers lose the last rows and others refuse the file. For a photo that has the marker, all this takes
no longer than reading the file. One without it is followed block by block, as a decoder does it, to tell two missing
bytes from a missing half. A large photo may also lack a part of its very last block, 16 by 16 pixels at most: some
phones wrote them like that, and nobody sees it. Two things cannot be told: a BMP or a WebP that was filled up with
zeros to its full length, and damage in the middle of a file that has its end.

Of an animated image, only the first frame is opened. `resize` and `annotate` say so, because their file takes the place
of one that moved. The PDF tools do not: on a page, a still image is what a person expects. Whether an image moves is
told by counting its frames (`isAnimated()` in `sniff.ts`), and not by its format or by what the file calls itself: many
a GIF holds a single image, and so can a HEIC or an AVIF that says it is a sequence.

Drawing and saving are in `scale.ts`. The browser limits how large an image it can hold (Safari on an older iPhone:
4096 × 4096 pixels in total), but going over the limit gives no error: the canvas stays empty, and Chrome saves only
the part of a WebP that fits in 16,383 pixels per side. So `drawCanvas()`, which `drawScaled()` goes through as well,
checks that the canvas really holds pixels, `encode()` refuses an image that the format cannot fit, and `safeSize()`
gives a size that works in every browser. The check runs at every size, so that the second, smaller attempt does not
come out empty too. For a canvas on the screen, `sizeThatFits()` gives the requested size, or the safe one if there
is no room.

Chromium makes a PNG or a JPEG in the page itself, and only while the page has nothing else to do. A busy page waits a
second for each, or up to seven, and so does every page that has been in the background for some seconds. So there
`encode()` has a worker make these two (`encodeInWorker.ts`), which begins at once. All the rest the page makes: Firefox
and Safari let no picture wait, and in a worker none would be done sooner (measured on 2026-12-26). The file is the
same, byte for byte, and these things keep it so:

- The worker gets a copy of the picture in the memory of the page. The canvas may have it on the graphics card, and if
  that breaks down before the worker has read it from there, it finds nothing, and writes an empty picture without a
  word.
- A browser that alters what a page reads back, as told below, may treat a worker differently. So before the first
  picture the worker has to write two colors, and the page looks at whether they are the ones in the file.
- If there is no worker, if it breaks, has not begun after two seconds or cannot make a picture, the page makes it.

But a browser writes a PNG with 32 bits for each pixel, whatever is on the picture, and packs it in haste. So a PNG that
goes into a file is made by `lightPng()`. Pixel by pixel it is the same picture. Of a screenshot it takes half as many
bytes as in Chromium and Safari, and four fifths of what Firefox makes of it, and of a photo some two thirds (measured
on 2027-01-01). That takes its time, up to 0.1 seconds for each megapixel of a screenshot and 0.3 of a photo, so a
worker does it (`packPng.ts`):

- At most 256 colors stand in a list, and a pixel is a place in it, of 1, 2, 4 or 8 bits. Any other picture has only as
  many numbers for each pixel as it needs: none for how solid it is where nothing can be seen through, and one in place
  of three where all is gray.
- The rows are packed in two ways at once, as they are and as the distance of each byte from a guess, and the lighter
  one is taken. Letters are lighter in the first way and photos in the second.
- The page hands over a megapixel at a time, and the next one when the worker asks for it. So the whole picture is never
  in memory a second time, and in between the page can be used, and the work given up. To write a file of 50 megapixels
  Safari's engine took up to 576 MB on top of the canvas, and now it takes 62 MB (measured on 2027-01-02).
- A canvas keeps a color times how solid it is. So where a picture can be seen through, what the page reads is the
  result of a division, and not always the number in the file. With a graphics card Chromium rounds halves the other
  way, so there such rows are put on a canvas in memory and read from that. Firefox rounds everything down, so there
  they are read from a black ground, where nothing is divided.
- What is too heavy for a limit is not packed to the end. Four rows of every 32 that are left tell how heavy it would
  be, to 4 percent, and `fit.ts` in `resize` goes on from there.
- The file says that its colors are sRGB, and nothing else. Without that, some programs take them for the colors of the
  screen.
- If there is no such worker, `encode()` makes the file, and also for a canvas in other colors than sRGB or without
  transparency, which no tool has: there Chromium reads other numbers than it writes. What goes to the clipboard is made
  by `encode()` as well, because every browser unpacks it there and packs it anew.

What is on a canvas is drawn for one screen. When the window is dragged to a sharper one, or the browser zooms in, it is
blurred beside a text that is not. So whoever draws for the screen goes by `usePixelRatio()` from the kit and draws anew
when that changes: a page or a thumbnail only while it is near, and the old picture stays until the new one is finished.
What is near is told by `watchNear()` from the kit. A browser that has much to do tells several things of one page at
once, and of these only the last is still true. The pages do not ask the browser one by one. With 3000 of them open,
nothing would move for three seconds then. Safari says nothing of its zoom when it is asked about the screen (measured
in the WebKit of macOS 27.3), so the hook looks at the ratio each time the page gets another size as well. The small
pages in pdf-pages are drawn for their boxes, which go by the window. While somebody pulls at its edge, the old pictures
are only stretched. Once it has kept still for 0.2 seconds, those near the screen are drawn anew.

An image that is drawn and saved anew may come out worse than it was: some programs pack a PNG for minutes, and a photo
that was saved roughly takes more room when it is saved finely, and still loses a little more. So `barePicture()`
(`bare.ts`) takes the picture out of a PNG, a JPEG or a WebP as it is stored there, to the last bit. It never hands over
the file itself, and nothing that cannot be seen:

- Only the parts that the picture needs are kept, and not the notes, the small copy of the image, a color profile or
  what stands behind the end. A PNG says then that its colors are sRGB. If they are not, the last of these points finds
  that out.
- The stored data has to be as long as the image is high, and no longer: a program that cuts an image may change only
  the height that the file says. A PNG is unpacked for this and a JPEG followed block by block. Of a WebP only the
  browser can tell, so it is given the same file without its last bytes, and with a row more, and has to refuse both.
- JPEG and WebP store an image in squares of 8 or 16 pixels, and a cut may leave up to 15 rows in the last ones, enough
  for a line of small print. A program that saves an image fills them up with the pixels at the edge. How a remnant
  looks does not tell it from that: however pale it is, it can be made out again. Of a JPEG it is known what is stored,
  so `areFilledUp()` (`filledUp.ts`) finds out whether a program that fills the squares up can have stored them that
  way. It asks that of all squares at once that are stored together: one of which nothing is seen may hold a bar code,
  and its rows are all the same too. Of a WebP only the pixels are known, and there the last ones have to go on to a
  hair. In a sheet with margins they do. In a photo they hardly ever do, so it is drawn anew unless both its sides are
  multiples of 16.
- In a PNG the pixels that are not there at all may still have the colors of what was rubbed out. So all of them have to
  have the same color. A WebP that can be seen through is not taken out at all.
- The result is opened and has to look like the image did, pixel by pixel. So a photo that a note turns, and one whose
  color profile matters, do not pass either.

Whatever does not pass is drawn anew.

A JPEG has no transparency, and where an image has nothing, the browser writes black. So an image that can be
see-through gets white under it before it is saved as a JPEG. Whether anything in it is see-through, `isSeeThrough()`
tells from its pixels. The kind of file does not say: a screenshot in HEIC often has a layer for transparency and is
solid everywhere.

Some browsers alter what a page reads back from its canvas, so that the page cannot use it to identify the computer.
So a canvas is read only with `encode()`, `lightPng()`, `readPixels()` and `toPngUrl()`, and they first ask
`readsBack()` (`readback.ts`): it draws two colors and looks at whether the same ones come back. A test makes sure that
no tool reads directly. Measured in the browsers themselves, on 2026-12-25:

- Light noise, up to 3 steps out of 255, is let through: it cannot be seen in a photo. Brave shifts colors by 1, and
  Safari's engine with the private window protection by up to 3. Firefox 162 changes nothing in strict or in private
  mode. Its older noise, turned on deliberately, shifts by up to 3.
- A PNG from `lightPng()` has the same noise as the browser's own, to the last bit, in Safari's engine, and in Firefox
  where nothing can be seen through. Brave shifts some 250 numbers each time that it is asked for pixels. So there it is
  some 250 for each megapixel, and not for the whole picture (measured on 2027-01-02). That also makes new colors, and
  a screenshot that has nearly 256 of them without the noise may then have too many for a list.
- Firefox with `privacy.resistFingerprinting` returns random pixels until the person allows the reading. Tor Browser
  ships with this setting too, but it has not been tried there. The functions then stop with `ReadBackError`, and the
  tool shows `ReadBackNotice`: what to allow, and a "Try again" button. Firefox asks the person itself, but only if
  the reading happens in the click itself, so the button reads first. Otherwise only a small picture icon appears at
  the start of the address bar.

A tool that saves something it has drawn shows `ReadBackNotice` on `ReadBackError`. One that opens images asks
`imageFailure()` whether the file is the reason why it does not open, such as one that is cut off, and shows the text of
that name. The texts of both are in `imageMessages` (see "Languages").

libheif is under LGPL-3.0, and so is libde265 inside it. That license wants anyone to be able to put another version of
the library in the place of this one. So in the finished site it is unmodified and in a file of its own,
`libheif-*.wasm`. Only the script that loads it stands together with a little of our code, in `heic.worker-*.js`.

### Drawings (SVG)

A drawing is a stranger's document, which may have scripts, links and whole web pages in it. So it never becomes a part
of the page: the browser reads it with `DOMParser` into a document of its own and draws it through an `<img>`, and in
neither of the two does a script run or anything get fetched. In between, `svg.ts` gives it a size, on which browsers do
not agree: `width` and `height`, else the shape of its `viewBox`, else 300 by 150. Its picture is at least 2200 pixels
long, in `resize` as long as is asked for, and in `pdf-pages` longer if the drawing is a long one. But lines that keep
their width, `@media` and strong blurs go by the size, so the drawing itself keeps its own, and is put into another one
that is as large as the picture. Only one of more than 16 million letters is not, because that would take the browser
three times as long, and twice the memory.

It is drawn as by day. What moves by a style sheet stands still a while after its beginning, and what moves by
`<animate>` at its first moment. Pictures in other files are left out, and the tool says so (`useLacking()`). It also
names the fonts that are missing, because the browser takes others and says nothing. To find out, `svgFonts.ts` collects
what the letters ask for, and a small drawing shows them twice: with a general font alone, and with that font before it.
Where that makes no difference, the font is neither on the computer nor in the drawing. Measured on the page it would be
wrong: the page has the fonts of the site, and not those in the drawing. Rules in `@media` and drawings within the
drawing are not looked at.

With a web page in the drawing (`<foreignObject>`), Chrome and Safari let nobody read the canvas, unless all of it is in
its address. So the canvas is read once before a tool gets the picture, and not only when the work is to be saved. A
photo in a drawing is one attribute of millions of letters, which Firefox begins to read anew with every piece of the
file that comes in. So what is long is cut into pieces that have names (`<!ENTITY>`). Ten lines with `<use>`, or with
patterns, masks or markers in one another, can ask for more squares than there are atoms, so what repeats itself is
counted first. So are the letters that names within names stand for, before the browser reads any of it: Firefox 115
would never come to the end. What repeats itself through a style sheet or in a drawing within the drawing is not
counted, nor are the dashes of a line, and these may keep the browser busy.

Safari 16.4 to 18.2 says that a drawing is loaded while the pictures in it are still on their way, and 18.5 does not.
What is put into another drawing is such a picture. Drawn at once, about half of the drawings came out empty and were
refused, and in 16.4 fewer. But pictures come in the order in which they were asked for. So after the drawing `svg.ts`
loads another one with a dot in it, and waits until the dot can be seen (`allIsThere()`). There that takes up to 0.2
seconds (measured on 2027-01-02). In the other browsers the dot is there at once.

### Locked PDF files

A PDF is locked with bytes, and programs differ in how they make them of a password that is not plain ASCII: of
`парола` one makes UTF-8, another Windows-1251, a third question marks. pdf.js and pdf-lib differ from each other too.
So before `openDocument()` calls a password wrong, it tries every way that `packages/pdf/src/password.ts` knows, and
it gives back the one that opened the file, in a form that both libraries take for the same bytes. That is what goes
to `load()`, never what was typed: otherwise a file could open and then refuse to be saved.

The password stays hidden until the person asks to see it. That is not only for slips of the finger: in a password
field macOS allows Latin keyboards only, so `парола` can be pasted there but not typed. Measured in Safari's engine on
macOS 27, on 2026-12-25: the other keyboards come back as soon as the field shows its text. Chromium, Brave and Firefox
contain the same system calls, but there it has not been tried.

What the tools make of a file that asks for a password opens without one, and each of them says so before it is
downloaded.

A file may lock its pages in one way and its texts in another, leave one of the two open, or say of a single stream how
it is locked. pdf-lib unlocks all of it in one way, and the pages would come out blank. So for each of them it is told
which way that is (`lock.ts`), and that goes by pdf.js too.

Not every lock has a password. A company locks a file for the owners of certain certificates, or with the rights
management of Microsoft, a shop locks a book for its own reader, and some ways to lock with a password are not known to
pdf.js. To pdf.js all of these are files with something wrong in them. So if a file does not open, `other-lock.ts` looks
up what it says of its lock. If no password opens that one here, the reason is `other-lock` and not `invalid`: the tools
say that only certain people or programs can open the file, and what may help, a copy without the lock from a program in
which it opens, if its owner allows that.

With a password Acrobat can also lock nothing but the files that are attached. Everybody opens the pages then, here as
well, and nobody is asked for it. pdf-sign and pdf-compress leave the attached files and the lock as they are, to the
byte (`lockedFiles()` in `packages/pdf/src/copy/attached.ts`), and they open with their password as before. pdf-pages
and pdf-redact put a new document together, where these files would be bytes that nobody can read. So there they stay
behind, also those that have a mark on a page, and both tools say so. The mark itself stays. If the attached files are
locked for the owners of certificates, pdf.js does not show the pages either, and the reason is `other-lock`.

### Signed PDF files

A digital signature is made of the bytes of a file as it was when somebody signed it, so it does not hold for any file
that a tool writes. All four PDF tools say so when they get a signed one (`isSigned()` in
`packages/pdf/src/signatures.ts`), also if nobody sees the signature on any page. An author may even certify a document
in its catalog alone (`/Perms /DocMDP`). pdf.js would tell only of signatures in a field, and only if the form says that
there are any. Of a contract that one side has signed, pdf-sign leaves that field alone and still asks to sign in the
other's.

Many forms of authorities and banks carry another signature, of which nobody is told: with it the author allows whoever
opens the form in Adobe Reader to save and to sign it there (`/Perms /UR3`). Once it is broken, Adobe Reader greets
everybody who opens the file with the news that it was changed, and that they should ask the author for the original.
The office that a filled-in form is sent to would read that first. So `save()` leaves these rights out. It also takes
back the note that the file may only be added to (`/SigFlags`): a program may ask the person whether to give up the
signatures, and there is nothing left to give up.

The rest of what a catalog says about its file stays, because it is still true or does no harm: which extensions of the
standard are used (`/Extensions`), the certificates that belong to a signature (`/DSS`), what happens when the file is
opened.

A form may be written down a second time, as XFA (XML Forms Architecture), and Adobe Reader goes by that. What is filled
in should then stand in both. But a program of an office that fills in a form for somebody may write it only as XFA, and
this part of a form does not last: in the new file of pdf-pages or pdf-redact there is none, and when pdf-sign fills in
the fields, pdf-lib leaves it out, or the old values would be shown there. So `keepFilledIn()` writes into the fields
what was filled in only there, before that is gone. pdf.js does show such values, but it looks for them by the last part
of the name of a field alone. Where a form asks for the name of an employer and for another name further down, both by a
field called "Name", and only the first is filled in, it showed that one in both. Now it is told to go by the whole name
(`findFilledIn()`). Both read the values with the same code, `xfa.ts`, so that what is shown is what is kept. A group of
fields may be missing among the values. Then a value counts only if there is no other one with its name: an empty field
is better than what was meant for another one.

### Damaged PDF files

pdf.js shows the pages, and pdf-lib writes the file. What a person can work on has to come out as it was shown, and
nothing may come out with it that was not shown. But left to itself, pdf-lib reads many a file in another way:

- A file may hold an object more than once: a change can be saved at its end, and the old version stays where it was.
  Which one counts is said by the list of contents (`xref`). pdf.js goes by that list. pdf-lib does not look at it, and
  takes the last version that it comes across.
- pdf.js forgives far more. For one value that it cannot read, such as `/Rotate 90-`, pdf-lib gives up on all that is
  said together with it.

So `load()` in `packages/pdf/src/write.ts` gives pdf-lib only what it has read from the file itself, step by step as
pdf.js does it, also where a step is odd:

- `places.ts` finds out where each object is, as the class `XRef` does: from the tables and the packed lists, from the
  older ones that they lead to, and from the packs that hold several objects. If they lead to something else on the way
  to the first page or to the last one (`trust.ts`), pdf.js does not go by them any more, and looks through the file by
  itself. Then this does so too, by the same rules. What no list leads to is not in the new file.
- `objects.ts` reads the objects as the classes `Lexer` and `Parser` do. What pdf.js cannot read cannot be read in the
  new file either: if it were left out, a page could show more than it did. How a stream is packed may be said by the
  short names that are for small pictures among drawing commands, `/F` for `/Filter` and `/DP` for `/DecodeParms`.
  pdf.js goes by them first, and Preview and Chrome not at all: to them such a page is empty. In the new file it is said
  in full.
- `unpack.ts` and `inflate.ts` unpack the lists and the packs. If one of them is damaged, pdf.js goes on with what
  comes before the damage, to the byte.
- `repack.ts` takes Brotli out of the file. PDF has had this way to pack a stream since 2026 (`/BrotliDecode`), and
  hardly any program can read it yet, pdf-lib and the older ones of our browsers among them. But pdf.js has in its
  worker all that it takes. So one more worker is started, only for a file that turns out to need it, and packs these
  streams with Flate instead (`unpackForPage()` in `brotli.ts`): first the lists and the packs, which lead to all the
  rest, and then everything else. What comes after that does not have to know of it, and whoever gets the new file can
  open it. Only what pdf.js itself cannot unpack stays as it is: a stream that is damaged, or that takes a dictionary of
  its own or a larger window than pdf.js has. So does one with more than 256 MB in it, and an attached file that is
  still locked. To pack a page that was scanned in color takes about a second, so `checkSaving()` leaves pictures out.
- `page-tree.ts` is told which objects of the file the shown pages are (`page.ref` in pdf.js). If the list of pages has
  a mistake in it, the document gets a new list with exactly these. One with nothing wrong in it is never changed. What
  a page takes from above in pdf.js, but would not in pdf-lib, it then says itself. What it has of the wrong kind, such
  as `/Annots << >>`, is left out: to pdf.js it is nothing, and pdf-lib fails on it.

A file may also list a page that is not in it: a download was cut off, or a program took pages out carelessly. pdf.js
does not get past such a place in the list, so the pages after it are lost as well. Nor does it get past a page that it
has met before, although a file may list one twice. So `openDocument()` asks for every page first. That takes no longer:
the tools need them all anyway, and pdf.js keeps what it has found. If one of them cannot be had, the file gets a list
of all the pages that are there (`relist()` in `page-tree.ts`), and is opened once more (`lost-pages.ts`). If it counts
more pages than that, every tool says that some are missing, and that the new file will have only those that are left.
If it does not, somebody took the page out and left its place in the list, and there is nothing to say. Where something
stands in the place of a page that cannot be read, the whole file is looked through for it. A page that is marked as
deleted stays away: whoever deleted it does not want it back.

If the name of a field in the form is not text, or a field is not where the list of contents says, pdf.js gives up on
every page that has something lying on it, field or not. `openDocument()` then takes such names out of the form, looks
through the file for such a field (`odd-form.ts`) and opens the file once more. Firefox shows PDFs with pdf.js too, so
no tool writes such a name into a new file.

In both cases what `openDocument()` gives back are the bytes that are shown, and whatever a tool makes is made of these.
It takes pdf-lib, which is fetched only for such a file. pdf-compress reads each of several files again as it came, and
mends it in the same way.

The new file is read by other programs too, and many are stricter than pdf.js. qpdf, which much is built on that prints
on Linux, passes over an object with a number that no file of this size could need, and with it over a pack that holds a
hundred others. Such numbers have the pages that somebody took out of a book of ten thousand. So where most of the
numbers up to the highest one are of nothing, `save()` counts the objects from one (`numbers.ts`). Everywhere else they
stay as they are. Whoever looks for something in the new file by its number has to ask `refIn()` which one it has there.
And a number without a point that is too large for such a program makes it pass over the whole object, so it gets a
point.

Every kind of damage is a small file in `packages/pdf/test/damaged.ts`, and every way to have two versions of an object
is one in `versions.ts`. The tests of all four PDF tools open them, change them and save them. Besides, five hundred
files are damaged at random, and each of them has to come out as pdf.js shows it, or to be turned down. So if a new
version of pdf.js reads something in another way, the tests say so. pdf-redact does not rely on any of this alone, and
compares each finished file with what was shown (see [pdf-redact](#pdf-redact-redact-a-pdf)).

What nobody can put right, or tell for sure, is turned down when it is opened, and not after the work on it: a file in
which not all of the pages that are shown can be found, or one with something in it of which it is not known what
pdf.js makes of it. That is what `checkSaving()` is for: it opens the file for writing at once, and lets go of it
again. Measured on 2026-12-26 in Chromium: with 3000 pages pdf-sign and pdf-redact open a quarter of a second later
because of it (after 1.2 and 1.3 seconds) and pdf-pages three quarters (after 1.1), and with 100 MB of scans all three
about a tenth (after 0.5).

pdf-compress never shows a page, so a wrong one would come out only where the file is sent. It opens each new file once
more, and hands it over only if its pages are those of the original, in the same order (`confirmPages()`). With 3000
pages that takes half a second when the file is opened, and a little more for each new one.

What pdf.js cannot read on a page it leaves out: a picture, a font, or all that comes after one odd command. It draws
the rest and calls the page drawn. Whoever looks at it takes it for whole, or for empty, and in pdf-redact puts no box
on it. So `draw()`, with which every tool shows its pages, also says whether that is all of the page, and if not, the
page has a note. pdf.js speaks of it only in the console of its worker. There the page gets to hear of it (`worker.ts`),
and `whole.ts` has the list of what counts. Which page it is about, pdf.js does not say, because it reads several at the
same time. So once something has been left out, every page that is shown is read again by itself, in a copy of the
document that nothing else is read in. A file with nothing wrong takes no longer than before: not one of these messages
came in 2,141 pages of the 1,750 PDF files that are on a Mac with Xcode.

pdf.js takes the word of a file for how many there are of something: how many dots a picture has, how many bits each
value of it, up to which character a width holds. One wrong number can say two billion. Then pdf.js never comes to an
end, or it fills the memory. No page of the file is drawn any more, and nobody is told. So `endless.ts` stands behind it
in its worker, and refuses what no file can mean, such as a picture with a side of more than a million dots. That
picture is left out like any other that cannot be read. So is one with a side or bits below zero: for a stencil or a
JPEG like that, pdf.js gives away a piece of memory that it needs to unpack most things, in the next file as well. A
letter can be a stencil too, and with half a dot to a side it would never be drawn to its end. Nor can a file mean 25
drawings that each have the next one twice: a few lines in it are 16 million drawings on the page then. So what is in a
drawing that was there before is read no more than 100,000 times for a page. The same little sign in a million places
does not count, for a chart can have that. And the letters of two fonts can be drawings with letters of the other one in
them. Each of the two would wait for the other, so what closes such a circle stays empty. None of these limits goes by
how long something takes: a sound scan may be very large, and a phone slow.

Samples that are reversed, pdf.js turns round right where they lie. If a picture is not packed, they lie in the file
itself, so it was a negative the next time that it was drawn, on the next page or in another size. `samples.ts` gives
pdf.js a copy of them.

Before a stream is packed, its rows may be changed so that they pack better: of each byte only the distance from the one
above it is stored, for example. With Brotli pdf.js does not undo that. A picture came out as noise, and a file whose
list of contents is packed like this did not open. So `mendBrotli()` in `brotli.ts` undoes it. The next version of
pdf.js will do so itself, and then this does nothing any more. It also leaves out the end of a line that some programs
count as a part of the stream. With Flate that does no harm, but with Brotli nothing was left of the stream. And a page
with damaged contents counts as an empty one, as it does with Flate. Otherwise pdf.js would not say what is written on
it, and then it could not be covered in pdf-redact either.

A picture in a PDF can be too large for any canvas, like a screenshot of a long chat, or a plan that was scanned. pdf.js
writes many of those as a BMP and leaves it to the browser to read that in a smaller size. But Chrome reads none with a
side of more than 32,767 dots where pdf.js tries first. When it tries elsewhere, it has taken red for blue and blue for
red. No browser reads one that is wider than 65,535. A plan of A1, scanned in black and white with 600 dots an inch, was
white in Safari without a word, and one of A0 was missing everywhere. So `smaller.ts` makes them smaller itself. Each
dot is as much as all those that it stands for. At most 80 million are left, more than 200 to an inch on a sheet of A0.

While it reads the text of a page, pdf.js keeps a font for as long as its name and its size stay the same. But a drawing
on the page has fonts of its own, and its `F1` is mostly another one than that of the page around it. So its letters
were read as others. pdf-redact did not find a name in there, or not the one that was covered there on the other pages,
and said that it was gone. Now the fonts of a drawing are looked up anew (`lookUpFonts()` in `letters.ts`). What is
drawn was always right. pdf.js also takes two fonts for one if they share what the file says of them as a whole and do
not differ in what it compares. It does not compare how wide all letters are without a width of their own, nor where
they stand in a line that goes down, so the letters of the one could stand where those of the other belong. Now it does
(`tellFontsApart()`). All that is put behind pdf.js like this is in `behind.ts`. The unit tests read PDFs with it too
(`packages/pdf/test/ownWorker.ts`), and one that takes the plain worker of pdf.js instead fails.

Some programs fill in the fields of a form and leave the drawing of that to whoever opens the file. Preview does it,
pdf.js does it only if the form says so, and leaves the fields empty otherwise. So `draw()` tells it what is in them
(`lying.ts`), and it can be seen, and in pdf-redact covered.

pdf.js reads what a field or a stamp looks like from one and the same place in the file each time. If that is not
packed, two that read it at once each miss what the other one has read. So a tool that wants to know what lies on a page
that is shown does not ask pdf.js but `lyingOn()`, and `draw()` has such a page read to its end even if the drawing is
called off.

There are losses that nothing tells of, so such a page has no note: a scan in JBIG2 or fax that is damaged comes out
white, or white from some line on, and drawing commands or a font that can still be unpacked after a few wrong bytes,
but mean something else, come out as whatever they mean now. A field that is filled in, but still has the drawing of the
empty one, looks empty.

### Very long PDF files

A report of a few thousand pages that a screen reader can read has an object for every paragraph and every cell of a
table, which makes hundreds of thousands. So nothing may go through all of them once for each of them: with ten times as
many that takes a hundred times as long. pdf-lib does so where it writes the list of contents, both the packed one and
the table, and where it puts a page to the end. `packages/pdf/src/write.ts` replaces these three. To save a structure of
200,000 objects took more than a minute and a half, and now takes two seconds. The files are the same, to the last byte.
And before pdf-lib puts something on a page, it writes the lists that this goes into straight into the page. One that
all the pages share would be in the file once for every page with initials on it, and one that leads back to the page,
as it may in a damaged file, had no end. So `write.ts` has the page go on referring to them.

What to look out for: whatever is looked for more than once stands in a `Map` or a `Set`. And no list that comes from a
file is handed to a call as its arguments, as in `push(...list)`: with more than about 120,000 Chromium ends in an
error. The tests for that are called `many*.test.ts`. They have so much to do that the slow way would take minutes.

Measured on 2026-12-26 on a computer and outside a browser: with 100,000 objects (parts of a structure, links, fields,
small drawings or bookmarks) each of the four tools reads the file in under a second and writes it in under two and a
half, and with 300,000 in under four and eight. That needs from 350 MB of memory for a structure up to a gigabyte for
links, of which pdf-pages and pdf-redact hold the old ones and the new ones at the same time.

What is left is in pdf.js, and in its worker, so the page goes on meanwhile. If all pages stand in one list, as in the
files that pdf-lib writes, pdf.js goes through that list for every page: with 2000 pages it takes a seventh of a second,
with 8000 two and a half seconds. And a field that does not say on which page it is (`/P`) is looked for on all of them:
with 36,000 such fields a form opens in six seconds.

### Fonts that are not in the file

Many PDF files in Japanese, Chinese and Korean do not hold their fonts, and the browser takes one of its own. Which one
is right depends on the language: 直 is written one way in Japan and another way in China. pdf.js draws without any, and
on a Mac in English all three engines then take Chinese letters, also for a contract from Japan. So `draw()` gives each
text the language of its font (`packages/pdf/src/letters.ts`), be it for the screen, for a thumbnail or for the picture
that pdf-redact puts into the file.

A font mostly says which characters it is for: `Adobe-Japan1`, `90ms-RKSJ-H`. If it does not, the language of the whole
file counts, and only after that the one that the site is in. This is settled when the file is opened, so the finished
file has the letters that were on the screen, also if the site has changed its language in between. Only the worker of
pdf.js sees the fonts as they are in the file. There the language is put behind the names of the font, which the page
gets anyway. And a font for such characters keeps its kind there: they are all of one width, so pdf.js takes it for that
of a typewriter, and a contract in Mincho would come out in Gothic. When pdf-redact compares the new file with what was
shown, the language is left out (`shown.ts`): the new file may say less of its own than the old one does, and a page
would lose its text for a guess.

### PDF portfolios

Acrobat can put documents of any kind together in one PDF. They are attached to it, and its only page says that a reader
is needed that lists them. That page is all that these tools can work on, so all four say so when they are given such a
file (`packages/pdf/src/cover.ts`).

The rights management of Microsoft makes files that are built in the same way: the only thing attached is the document
itself, locked for certain people, and the page tells that to everybody else (ISO 32000-2, 7.6.7). To save it with Adobe
Reader and open it here, as the tools advise for the documents of a portfolio, would lead nowhere. So for such a file
they say what may help with a locked one.

### Languages

The list is `LANGS` in `packages/kit/src/i18n.ts`. Every tool and package keeps its texts in `src/locales/`, one file
per language, and only the chosen one is downloaded. The source is `en.ts`, and TypeScript does not accept a
translation of a different shape. A new language: a line in `LANGS` and a file in every `locales` folder. `npm test`
says what is missing and whether a translation loses a number or a name. The few texts that are needed before a
language is here, or when it does not come, are in the first file in all languages: `about.ts` of each tool and
`packages/kit/src/builtIn.ts`. Arabic is laid out from right to left (`direction()`), so the CSS uses `inline-start`
and `inline-end` instead of `left` and `right`. What the language calls the units of a limit goes into
`packages/kit/src/numbers.ts`, and `npm test` says if it is not there.

A tool that shows something of a package, such as `PasswordDialog`, passes the texts of that package to
`defineMessages()` after its own: `pdfMessages`, `imageMessages`, `kitMessages`. So they are all here before anybody
starts to work. Fetched only once the dialog opens, they would take the whole tool off the screen until they are here,
and for good if they do not come. `npm test` says which ones a tool has left out.

The chosen language also decides how a text file that is not UTF-8 is read: in the old encoding of that language
(`readText` in `packages/kit/src/files.ts`), for example Windows-1251 for Bulgarian. What a tool gets is the text alone.
How it is written in the file, `writingOf(file)` says after that: in which encoding it was read, whether it starts with
a byte order mark, and a checksum of all its bytes.

Keyboard shortcuts are recognized by the letter the key types, and on a layout without Latin letters by the key's
position (`packages/kit/src/keys.ts`). So Ctrl+Z works on both a German and a Bulgarian keyboard.

A key pressed in a field is for that field: the arrows in the language menu choose a language, and do not move what is
selected on the page. So whoever listens for keys on the window first asks `belongsToField()`, in the same file. A menu
and a check box have no undo of their own, and leave Ctrl+Z to the page. In pdf-sign a text field of the form does so
too as long as nobody is typing in it. Who gets which key is written down as a table in
`packages/kit/test/keys.test.ts`. As long as a dialog is open, the page behind it gets none.

Japanese, Chinese and Korean are typed with an input method. While it is at work, Escape takes a suggestion back and
Enter accepts it, and neither of them is for the page. So whoever acts on a key in a text box first asks
`belongsToInputMethod()`, in the same file. Measured on 2026-12-25: Firefox 162 calls such a key `Process`. Safari's
engine in macOS 27 gives its usual name, and when the key ends the composition, the page hears of it only after that:
`isComposing` is false by then, and only the key code tells. The dialogs that the browser itself closes, and the forms
that it sends, leave these keys alone, in Chromium too. In a browser test, `site.compose()` types with an input method.

### Pages that the browser translates

Many people let their browser translate every page, and for whoever knows none of the 18 languages that is the only way.
So the site does not forbid it. Chrome, Edge and Safari put texts of their own in the place of those on the page.
Firefox takes a paragraph apart and puts it together anew, and so does Safari with the texts that stand in a row. React
knows nothing of it. It went on writing into texts that were not on the page any more, so "125%" stayed there after
"Zoom in". And when it wanted to take one of them away and did not find it, it gave up, and the whole tool was gone with
the work in it: resize as soon as somebody typed a limit, json while a mistake was being mended
([issue 11538](https://github.com/facebook/react/issues/11538) of React). So there is a rule:

**An element has a single text in it and nothing else, or it has only elements.** Such a single text React writes anew
together with its element, whatever stands there by then.

```tsx
<p>{t.total} <b>{size}</b></p>                    // This text would stay old, or take the tool with it.
<p><span>{`${t.total} `}</span><b>{size}</b></p>  // This one is safe, and looks the same.
```

- **A component is no text either,** because it stands beside whatever is around it. And what a component puts beside
  something of its own, such as the `children` of a `Dialog`, has the type `Elements`, and TypeScript lets no text
  through.
- **What belongs to the person is not to be translated,** or whoever looks for `договор.pdf` finds `contract.pdf`. So
  `translate="no"` is on names of files, on what was typed or opened, on JSON, on the texts in diff, and on what lies on
  a page or a picture, and never on anything that the site itself says. Inside of it a text may stand beside an element,
  but not beside another text: Chrome is said to make one of the two.
- **A name in a sentence** is set apart, and the sentence goes through `<Sentence>`, which gives each part an element
  and marks the name: `<Sentence>{t.ready(setApart(file.name))}</Sentence>`. What `useNames()` and `codeOf()` give is
  set apart already. An Arabic name does not turn an English sentence around then either. In a `title` or an
  `aria-label` no part can be marked, so a name stands there as it is.
- **No icon stands between two texts of a row.** When Safari puts a row together again, it leaves out what has no text.
  The parts of a flex box are rows of their own, and so is a `<span>` with `display: inline-block`.
- **A field for words has no `type="text"`,** which it would have anyway. Safari takes what a script has put into a
  field that says so for a text of the page, and `translate="no"` does not keep it from that
  ([bug 270495](https://bugs.webkit.org/show_bug.cgi?id=270495) of WebKit).
- **A test reads the code** of the shell, the packages and all tools (`packages/kit/test/translated.test.ts`), and names
  every text that stands beside something, and every such field. The few places that it cannot judge are listed there,
  each with the reason why it is safe. For the rest there is the walk through all tools, see "Browser tests".

Should something be missed all the same, the work stays. `keepWhole()` in `apps/web/src/keepWhole.ts` stands between
React and the page. If a part of it is not where React looks for it, and if there is a trace of a translation, it goes
on without that part. An old text may then stay on the page, or a new one stand in the wrong place. No mistake of ours
is hidden by it: there is always an error in the console, and with that every browser test fails, and without a trace of
a translation React gives up as ever. It costs less than 0.03 microseconds for each change of the page (measured on
2026-12-27 in all three engines).

What the browsers do to a page was read in the sources of Firefox and of WebKit, and for Chrome in what others have
found out. No test can turn a real translation on: see `twins` in "Browser tests" for what stands in for it.

### Characters that are not what they seem

Some characters cannot be seen, and some look like others: a no-break space, a soft hyphen, a Cyrillic а among Latin
letters, the wide ： of a Chinese keyboard. Because of them two texts differ that look the same, and a program turns down
a text that looks right. `packages/kit/src/characters.ts` is the one place that knows them. `lookOf()` is for comparing
only: two texts have the same look if a reader could not tell them apart. `useNameOf()` says what to call a character in
the language of the page: "no-break space (U+00A0)", "Cyrillic", "wide form". The browser knows the names of the
alphabets (`Intl.DisplayNames`). For the rest there are a few short texts. What has no name that people know comes with
its number, by which it can be looked up.

A new entry in the table has to look like the other one at any size, and two letters of one language are never in it for
each other: a change from one to the other is a change like any. `test/characters.test.ts` checks that for the languages
of the site.

### Without a mouse

In pdf-sign and annotate a mouse puts things on a page or on a picture. For everything but the pen, the keyboard is
enough. Enter or the space bar on the button of a tool chooses it, and pressed once more, puts the thing in the middle
of what is seen. (In pdf-redact, "Box" does this at once.) The thing then has the focus: the arrow keys move it, Tab
leads to its corners or to its buttons, Enter opens a text, Delete removes it, and Esc leads back to the tool.

All three use `useKeyboard()` for this, from `packages/kit/src/keyboard.ts`, and so do pdf-pages, resize and
pdf-compress for their lists:

- A person is using the keyboard from the moment when it moves the focus, as the browser itself decides for
  `:focus-visible`, until a mouse or a finger is pressed. A screen reader that presses a button is neither, whatever the
  browser says (see the next section). Only then does the hint over the page (`Hint.tsx`) tell about the keys, and only
  then may the page move the focus. So for a mouse nothing is different. Whoever has just clicked a
  tool and presses the space bar to scroll does not find a new arrow in the picture.
- When what has the focus goes away (deleted, undone, or a text that is done), a browser leaves the focus on nothing: no
  frame shows where one is, and Enter does nothing. Here it goes to the thing in the hand, or else to the tool. In a
  list it goes to the page or the image that has taken the place of the one that was deleted. For what a tool does not
  think of, the shell watches over the whole page (`keepKeyboard.ts`): when a file has opened, a message has gone or a
  tool has come in the place of the home page, the focus goes to the next thing that is there now.
- The toolbar stays at the top while everything else goes by beneath it, and a browser does not know that it covers what
  the keyboard goes to. So whatever can have the focus there has a `scroll-margin` a little higher than the toolbar:
  `var(--below-toolbar, 10.625rem)`, with a number of its own in each tool. In a low window every toolbar is one low
  row, and there `tokens.css` sets the property. In a list whose things say in `data-number` where they stand, the kit
  has seen to that.
- A key that is held down repeats itself, also in the place where its first press has led. There it is ignored until it
  is pressed anew, or Enter would fill the text box that it has opened with empty lines. Pressed anew at once, it does
  not press a button there either, and writes nothing into a text box: see "Everything else pressed twice".

Each thing has a name for screen readers, and a description of what can be done with it (`keys` in the texts of a tool).

A browser takes the focus away from a button that is `disabled` as well: "Undo" with nothing left to undo, or "Download"
while the file is being made. So the tools use `<Button off={…}>` from the kit instead. While the keyboard is on it, it
keeps the focus and does nothing. `packages/kit/test/button.test.ts` finds a button that is switched off without it.

Everywhere else Ctrl+S, or ⌘S on a Mac, saves what one is working on. A browser offers to save the web page with it, as
"Sign a PDF.html", and whoever presses Enter there out of habit takes that for the signed contract. So as soon as
something is open in a tool, the key presses its button for the finished file, wherever the focus is. This is one rule
in one place (`saveWithKey()` in the kit), and it presses that very button. So whatever holds for a press holds for the
key: a button that is off does nothing, a second press in a row gives no second file, and a question stays a question.
What is just being drawn or moved goes into the file as soon as it is let go. In an open dialog the key does nothing.

All that a tool does for it is to have a `<DownloadButton>` where it would have a `<Button>`. That one shows to a mouse
which key it is, and tells screen readers in `aria-keyshortcuts`, by which the rule finds it. The browser keeps the key
where nothing is open, in `diff`, which has nothing to save, and with Shift. If something is open that no file can be
made of, such as a JSON text with a mistake in it, there is no such button. Then `data-no-file` says so, and the browser
does not get the key either.

Neither this key nor somebody who presses a button by voice takes the focus from the text that is being typed, as a
mouse does. That text is in the finished file all the same, as far as it goes, and its box stays open: the next letters
are for it. In pdf-sign and annotate `now` is the history as if the text was done. So nobody is asked about a text that
is in the file already (see "Work that is in no file"). The box stays open as well while another window or tab is in
front, where the person may be copying a number: the page hears of a `blur` then, but `document.activeElement` is still
the box.

### For somebody who does not see the screen

A screen reader says what the keyboard comes to, and what a page tells it to say. How far that goes stands in no
specification: it was listened to on 2027-01-02, with NVDA 2026.3.2 on Windows, in Chromium 158 and Firefox 159.

**Its press is not a key.** NVDA reads a page with keys that the page never hears of, Enter and the space bar among
them. It asks the browser to press the button, and the browser makes up a mouse for that:

| | `pointerdown` | `mousedown` | `click` |
|---|---|---|---|
| Chromium, a screen reader | `pointerType: 'mouse'` | `detail: 0` | `detail: 1` |
| Firefox, a screen reader | none | `detail: 1` | `detail: 1` |
| both, a mouse | `pointerType: 'mouse'` | `detail: 1` | `detail: 1` |
| both, a key | none | none | `detail: 0` |

Whoever goes by the `click` alone takes it for a mouse, leaves the focus on what has just gone, and the person is
nowhere. So nothing asks for `detail` or listens to `pointerdown` to find out who is there: `isPressByHand()` and
`onHand()` in `packages/kit/src/atWork.ts` know.

**It says only what comes into a place that it knows.** A message that is put on the page together with its
`role="status"` or `aria-live` is not said at all, and one that was hidden and is shown is not either. Only a
`role="alert"` is, also each time its words change, and that is for what went wrong. So there is one place for all that
is said, from the start and on every page, in `apps/web/index.html`. While a dialog is open nothing outside of it is
there for a screen reader, so `Dialog.tsx` has one too. From `@jackofsome/kit`:

- `say(words)` is for what only the eyes can tell: "Undone.", "Turned to the right." It is one word or two, and comes
  with every press, also with the second one of the same kind.
- `<Status>` is for every message that is no alert. It is said as it comes, and again if it says something else by then.
  `words` is for where the eyes get a sign, such as the arrow between two sizes: "9.6 kB, now 5 kB".
- `sayPanel()` says a whole panel once, and not from the beginning whenever something in it changes.
- `useProgress()` speaks of work that takes longer than a second, and then every ten seconds. `<Button busy={…}>` uses
  it.

A button keeps its name, also while it is busy or has just copied something. If the name changes, or is in an
`aria-live`, it is heard twice, three times or never, depending on the browser. Of a list of files only the whole is
said, once, when the last one is done (`FilesTotal`). What is said while the keyboard moves on is heard before the name
of the place that it comes to. Where the name matters more, the message waits for a moment, as the new totals of a form
do (`NAMED` in `useScripts.ts`).

**The arrow keys** are for reading, and get to the page only from a `role="application"`. That is what everything is
that they move: a mark, a box, a signature. It is read out as its name and what can be done with it, and its corners and
buttons only when Tab leads to them. So each corner says which one it is.

**A `title`** is read after the name, unless the two are the same to the letter. So they are. Only a `DownloadButton`
has more to say to a mouse, the key, and that title is on something inside of it, where no screen reader finds it. So is
the title of a button whose words change, because Chromium has it read again with every change.

**Words in two elements** become one word, "9.6 kB214 × 130", if only a style keeps them apart. In `tokens.css`
`.file-facts` puts a space between them that nobody sees.

Most of this is a rule for every page that any browser test opens (`packages/e2e/src/reader.ts`): a message that comes
together with its place fails the test, and so does a title that says something else than the name. With `site.heard()`
a test asks what has been said, and with `site.pressAloud()` it presses a button as a screen reader has it pressed, in
either browser. `site.expectAccessible()` finds words that run together, and messages that were never said.

### With a pen, a finger or a mouse

Whoever writes with a pen on a tablet lays the hand on the glass, and the page hears of both. So wherever something is
drawn or dragged by hand, one rule says whose it is (`useOnePointer()` in the kit): in annotate, with the boxes of
pdf-redact and the pages of pdf-pages, and in pdf-sign with what is placed on a page and in the dialog for the
signature.

- A line or a drag belongs to the pointer that began it. Nobody else adds to it or ends it, and a touch beside it
  presses nothing. It goes to where that pointer lets go, also if a busy phone tells the page of nothing in between.
- A pen and a mouse go before a touch, which may be the palm. As soon as one of them comes, what the touch has begun is
  dropped. As long as a pen is near the glass, and for two seconds after that, a touch begins nothing.
- What the system takes back (`pointercancel`) does not count: it does so with a palm that it has recognized. And two
  fingers that move the page or make it larger leave nothing of what the first of them has begun. They can do so also on
  what one finger takes along (`touch-action: pinch-zoom`, not `none`), for a signature is half as wide as the screen of
  a phone. Chromium leaves the page where it is if the first one had moved before the second was there, and Safari as
  long as the two keep their distance. So until a browser takes over, the hook moves the page. In Safari the screen
  follows a script only after a while, and until then a finger seems to go wherever the page went: `twoFingers.ts` in
  the kit tells the two apart. `packages/kit/test/safariGlass.ts` does what an iPad was seen to do, so that this can be
  tested.
- Escape gives up what is being drawn or dragged.
- Not everybody can hold a button down while they move, or a finger on the glass (2.5.7 in WCAG 2.2). So where something
  is drawn, two clicks or taps do what a drag from the one to the other does (`useTwoClicks()` in the kit). In pdf-sign
  there is "Move" in the small bar of whatever is chosen: that goes along with the mouse then, and the next click puts
  it down. Until the second click, the hint says what to do next. Escape, Undo, any button, two fingers, a drag and a
  double click give it up, but not scrolling or zooming, for a box can be higher than the window. What is no press by
  the rules above, such as the palm beside a pen, is no click either.
- Whoever has no pen draws with a finger. Where that scrolls the page, on the pages of pdf-redact and of pdf-pages, it
  has to rest for a moment first, and then the page stays still under it. While pages are being drawn, the page hears
  late of a finger, before its own timers or after them. So whether it had rested goes by the times that the browser has
  noted for its places, and before the page takes a finger for one that rests, it lets two more frames go by. In
  annotate a finger draws at once, and two move the picture, which the hint says to whoever needs it. With a tool that
  takes only a tap one finger scrolls, unless it has something to take along. And wherever it can scroll, a finger that
  stops a gliding page does nothing else.
- A quick finger is still on its way when it is lifted. Chromium sets off to glide then, also where nothing scrolls, and
  all that the next tap does is stop that: whoever had just signed tapped "Place signature" in vain. So there the moves
  of a finger that draws are held back as well. On a Mac it does not do that, and `apps/web/e2e/quick-strokes.spec.ts`
  says something only on Linux and on Windows.

What is dropped must leave no trace. So a press changes nothing before the release: until then, what it will add or
change is only shown.

A document can have thousands of pages, and each of them can be drawn on. If each listened on the window for itself,
every move of the mouse would take some 10 ms. So a page hears of the moves only while it has a pointer in hand, and for
what all of them have to know they share one listener: `onWindow()` in the kit.

### On a page that has been made larger

Two fingers make a page larger, on a trackpad too. An iPhone does so by itself when somebody goes into a field whose
letters are smaller than 16 pixels, as most fields of a form are. It then leaves the page like that, and nothing a page
can do puts it back. So the window is one thing there, and what is seen of it another:

- Whatever comes in the middle goes by what is seen: `visibleWindow()` and `visiblePart()` in the kit. An iPhone counts
  the places of elements from the corner of that, the other browsers from the corner of the window, and `offsetLeft` of
  `visualViewport` is counted from the window in all of them. So both functions start from the page itself.
- A dialog keeps its usual size, and opens in the middle of what is seen (`openInSight()`). It has to be there before it
  opens. Otherwise Chromium moves the page to the first button in it, and whatever the dialog is for lands elsewhere.
  If the page gets smaller while it is open, it gets larger by as much.
- So in a dialog `getBoundingClientRect()` may be smaller than what the styles say. The pad for the signature takes its
  size from the styles, and the place of a finger as a share of its width.

All of this was seen in iOS 27.3. In the browser tests only Chromium lets two fingers do it.

### The same place in a long document

After "+", and when a phone is turned, every page of a document has another size. The browser leaves the page scrolled
by as many pixels as before, and then page 7 stands where page 12 was. So whoever gives sheets their size by script has
`useSamePlace()` in the kit keep the place:

- What somebody types in or has selected stays where it is seen, and all of it in sight, above a keyboard as well.
  Without that it is the middle of what is seen that stays. At the start of a document nobody has gone anywhere yet, and
  its start stays in sight.
- A page hears of a turn only when the window has its new size. So the place is taken down before, whenever something
  moves, and not in pixels but as a share of a sheet.
- An iPhone has an idea of its own where the page should be after a turn, by the sizes from before, and goes there when
  it has finished turning, 0.3 seconds later. With its keyboard up, `visualViewport` hears of the turn 0.4 seconds after
  the window, and only then is it known how much is seen (both in iOS 27.3). So for a second the place is worked out
  again whenever something moves, and the page is put back there. That ends with the first press, turn of a wheel or
  key, and when the site itself leads somewhere (`glide()`). Until then, what else scrolls to help keeps still
  (`isTurning()`). A slow phone is busy for longer than that, and tells the page only afterwards what has moved. So the
  second is not over before the page has heard of it (`later()`).
- Of a text that somebody types it is the last line that stays, because that is where the next letter comes. On a phone
  on its side there is less room above the keyboard than a line takes. Then it is in the middle, and what is cut off is
  the space above and below its letters.
- Where the toolbar ends is worked out, and not asked for (`sightOfWork()`). After the page has scrolled by itself, an
  iPhone with its keyboard up tells for a few frames where the toolbar would be if it had scrolled along.
- While the page is printed, its sheets are as wide as the paper, or are not there at all. Then the place is left alone,
  and afterwards the page goes back to it (see "Printing").

What the styles lay out needs none of this on a phone: in `diff` and `pdf-pages` an iPhone keeps the place by itself
(seen in iOS 27.3). In a window on a computer that is made narrower, a text goes somewhere else, as on any page.

### High contrast

Whoever sees badly can have Windows show every page in a few colors of their own (`forced-colors` in CSS). The browser
then puts them in the place of all the colors of the site, and what only a background or a shadow tells is gone: which
button is pressed, whether a box is checked, where a page ends.

- `tokens.css` says it again, in the color that the person has for it, for every `.btn` with `aria-pressed` or
  `aria-selected`, and draws a line around a page and around a message that floats over it. A tool that shows something
  else by a color alone has a block of its own at the end of its styles.
- What is about its color keeps it, with `forced-color-adjust: none`: the inks, and the colors to draw with. So does
  whatever has the class `paper`: a page of a document or a picture, with everything that lies on it.

The extension Dark Reader knows no such exceptions. It would turn black letters light on the white page of a PDF, and
the ink of a signature would not be seen on its pad any more. The site has a dark look of its own, for whoever has
chosen that in the system. So `index.html` has the tag `darkreader-lock`, with which a page [asks that
extension](https://github.com/darkreader/darkreader/blob/main/src/inject/dynamic-theme/index.ts) to leave it alone.

### Larger letters

Whoever sees badly can tell the browser how large letters usually are to be, have it draw none smaller than they can
read, or enlarge the letters and nothing else. The buttons and the messages follow that. A text on a page of a document
or on a picture does not, because it shows what comes out: larger than in the file, it would have other lines, and lie
over what is next to it.

- The usual size is 1 `rem`, and as long as nobody has set another one that is 16 pixels. Whatever has letters in it or
  is pressed counts in `rem`. What is only between and around that stays in pixels, because wider gaps help nobody and
  leave less room. What is drawn on a page goes by the page.
- Whether a window is narrow or low is asked in `em`, and there that is the usual size too. So with letters twice as
  large a window looks as one half as wide and half as high does with the usual ones.
- `useExactLetters()` in the kit asks the browser what it makes of small letters, and hears of it when that changes. It
  gives a size that no setting touches, and how many times larger than wanted the text comes out with it. The box of the
  text is made as many times larger too, and then brought down again as a whole. The fields of a form, the texts on a
  page and the box for typing (`typingBox()`) go by this. Where the browser enlarges nothing, they are as they would be
  without it. Only the cursor gets thinner. A canvas needs none of this, because no setting touches its letters.
- An iPhone has no such setting, but it enlarges the page for a field with small letters (see above). For the fields of
  a form that is a help, because nobody could read them otherwise. The boxes of json and diff have letters of 16 pixels
  wherever a finger is what points, so that the page stays as it is.
- Lying on its side, an iPhone enlarges the letters of a wide text by itself, up to 1.6 times, and nothing around them.
  In `diff` the numbers of the lines no longer fitted the lines then, and whoever was at line 45 came to line 18.
  `text-size-adjust` in the styles of the kit tells it not to.

### Narrow and low windows

On a page 320 pixels wide everything fits, in every tool, state and language: nothing sticks out, is cut off, or makes
the page scroll sideways. That is a small phone, and also what is left of a window 1280 pixels wide for a person who
enlarges the page to 400 %. It holds as well with letters, words and lines spread out as WCAG 1.4.12 describes it, and
with text twice as large. What can be as wide as it likes, such as an enlarged page of a PDF, scrolls in a box of its
own.

- Texts wrap everywhere, also those of buttons. A word is broken only where it has no room in a line of its own.
- The buttons at the top of a tool stay there while the page is scrolled. That is the class `toolbar` in
  `packages/kit/src/tokens.css`. What belongs together, such as Undo and Redo, goes on in the next row together.
- Nothing up there gets wider by itself. It could go to the next row, and all that is under it would move, just when
  somebody presses it. The class `btn-steady` keeps room for what a button says only for a moment, such as "Copied", and
  `data-room` keeps it for what is no button, such as the size of all files. While a file is being made, `busy` of
  `Button` says how far it has got, in the room of the usual words. A word that can be wider than those has a mark in
  its text (`\u00ad`) where it may be parted. Only a low window has no room to keep, and there it is one row whatever
  they say.
- In a low window, such as that of a phone lying on its side, they are one row, no more than 60 pixels high. What gives
  way for that, each tool says in its own styles: words beside an icon, the link to another file. In annotate the colors
  go to the side of the image, and in the dialog for a signature they go to the side of the pad. So all of that dialog
  is seen in 265 pixels too, which is what Safari leaves of a small iPhone on its side.
- Low means up to 480 pixels high and between 560 and 1000 wide, and with larger letters all of that is more. A phone
  upright is narrower, and most tablets on their side are wider. So the row does not change while somebody types,
  although the keyboard makes the window lower in some browsers.
- A window that is narrow as well as low has no room for even one row, so there the buttons scroll away with the page. A
  phone is left out of that, again because of its keyboard: it has no mouse, and `pointer: fine` is asked for.

### The first visit to a tool

Most people come to a tool by its own address, and on a slow connection every question to the site costs them a moment.
So what a tool starts with is asked for all at once, and not one thing after another:

- Its page names the files: its script, the ones that this imports, and its styles (`apps/web/pages.ts`). The browser
  fetches them together with the first script of the site, and not only when that runs. A style sheet is only fetched
  ahead: put to use by the page, it would hold up the first script.
- The first script asks for the texts of the tool at the same time as for those of the shell (`askAhead()` in
  `apps/web/src/Shell.tsx`). For that every tool gives out its `messages` beside its component.
- The page is drawn with the tool in it. Only if the tool takes noticeably longer than the rest does it say "Loading…"
  meanwhile.
- pdf.js is not among all this, although no PDF opens without it. It is three times as heavy as the rest of a PDF tool,
  and nobody needs it to choose a file. The first screen asks for it as soon as it is there itself, and a file that is
  given sooner waits for it, as it does for the worker (`packages/pdf/src/pdfjs.ts`). So the code that comes with the
  first screen imports only types from pdf.js.

Measured on 2026-12-26 in Chromium, at 1.6 Mbit/s with 150 ms to the site and half the speed of a laptop: "Fill and sign
PDF" is there after 2.5 seconds instead of 4.7, and "Compare texts" after 2.3 instead of 2.9.

### When a file of the site does not arrive

A train, a hotel network or a deploy while the page is open: a file of the site itself may not come. `loadOnce()` and
`loadLanguage()` from `@jackofsome/kit` then ask for the home page to find out why (`packages/kit/src/loading.ts`):

- Nothing answers: there is no connection. The page says so, and tries again by itself until there is one.
- The home page starts with another script: there is a new version of the site, and the files of the old one are gone.
  Only a new page helps, so there is a button for it. A font keeps its address from one version to the next, so it is
  loaded with `inEveryVersion`, and nobody is sent away from their work because of it.
- The site answers as before: the file is asked for once more, and then there is a "Try again" button.

What is left is a mistake in the code. `Trouble` from `@jackofsome/kit` shows the message, in the shell and in the
tools, and goes on with the work as soon as the file is here. The page never reloads by itself: that could take unsaved
work with it, or go round in circles. If a language does not come, the page stays in the old one, with the work in it.

`keepAsking()` is for what is only going to be needed later. If it does not come, it is asked for again and again, ever
more seldom, and nobody is told, because nothing is missing yet. The message is for when the person gets there first.

`untilHere()` is for what is needed now, such as the part of a tool that makes the new file, or the decoder of HEIC
photos. It waits until that is here, and meanwhile `MissingNotice` says why, and asks again. A tool that opens PDFs or
images has that notice on every screen where it opens or shows them, and a dialog that does so has it `inPlace`. What
nobody needs any more is given up with a signal, or the notice would still be there in the next tool.

A request can also hang. On a train or between two cells the connection is there and nothing comes, and a browser takes
minutes to call that a failure. So after ten seconds without an answer (`SLOW` in `packages/kit/src/slow.ts`) the page
says that a part of the site has not loaded yet, that the connection may be slow, and that it goes on by itself. Nothing
is cut off, because a large file may be on its way all the time, and there is no button, because nobody can do more than
wait. `untilHere()` and `Trouble` see to that by themselves. Whoever waits in another way asks `useSlow()`: the shell
for a tool and for a language, and pdf-sign for what it needs before it can save a file. What has failed is said first,
since something can be done about it.

To ask for the same file again would not help: a browser does not ask twice for a script that is on its way, and the
second request would go down the same dead connection. Measured on 2026-12-26, over HTTP/2 and with a connection through
which nothing came any more: Safari's engine noticed after 13 seconds and Firefox after 66, whatever the page did, and
Chrome not within a minute. It looks only when something new is asked for after ten seconds of silence, and then it
fetches all that hangs through another connection. So while a file is long in coming the page asks for next to nothing
every ten seconds, and in Chrome the tool was there after 21.

The time that a computer sleeps does not count. A laptop that was closed, or a phone that was put away, wakes up with
every time limit long past, although nothing has had a chance to arrive. `afterAwake()` counts the calls of an interval
instead: for all those that it missed, a browser makes up with a single one.

Some browsers write down a script that did not come, and then nobody gets it until the page is reloaded, however often
they press the button. So in the build `apps/web/src/preload.ts` takes the place of the code that Vite puts around every
`import()`: a part of the site starts only when all of its files are here. Measured in the browsers themselves, from
2026-12-25 to 2027-01-02:

- Chrome 109 and Firefox 115 write down a lost file that was asked for as a script, be it by `import()` or by a link in
  the page. Those of today (158 and 159) ask again. What is only fetched, none of them writes down. So a file is fetched
  and looked at first, and `import()` then finds it in the cache of the browser.
- Safari writes down a lost script that another one imports, also if a page has come in its place, as from a hotel
  network or from a host that answers everything with the home page. One that is started by itself it asks for again. So
  there each script is started by itself, after those that it imports. It is not fetched first, because in a private
  window Safari does not find again as a script what was fetched, and everything would come twice. So a link asks for it
  as a script.
- What has come in place of a file Safari keeps even after a reload, and what a page has asked for ahead it gives to
  every link after that. So in every browser a file that has failed once is fetched past the caches.

The pages name the files of their tool by the same rule, each script once for Safari and once for the others, and no
browser takes both (`linksTo()` in `apps/web/pages.ts`). That a page names a file does not mean that it is here: it may
still be on its way, or be lost like any other. Measured on 2027-01-02 in Chromium, Firefox and Safari's engine, at 1.6
Mbit/s with 150 ms to the site: no file comes twice, and a tool is there as soon as before, give or take 4 in 100.

Nothing of this helps the first script and what it imports. If one of these does not come, or the browser is too old for
them, the page stays empty. After ten seconds it says so by itself, in all languages one under another
(`apps/web/waiting.ts`): the build puts the text into the style of every page. What did not come is asked for again only
when the page is reloaded.

pdf.js asks for some of its files only when a page needs them: the letters of Chinese, Japanese and Korean fonts that
are not in the document, the signs that forms draw their ticks with, the decoders for scans in JPEG 2000, JBIG2 and fax.
If one of them does not come, it leaves out the letters or the picture for as long as the document is open, and tells
nobody. So its worker is made to ask the page, which answers when it has the file (`packages/pdf/src/worker.ts`).
Whatever needs the document then waits: opening it, drawing a page, the check of pdf-redact. Meanwhile the page says
that it cannot be shown whole yet. Only saving in pdf-sign does not wait but starts anew when all is here, since what is
written meanwhile belongs in the file too. It has a message of its own, and `MissingNotice` makes room for it, as for
any other that has `bringMissingIntoView` for its `ref`.

What a document will need is fetched as soon as it is opened, so that the work can be finished without a connection: the
worker, which pdf-redact starts anew for its check, what converts colors, the signs, and the decoders for the kinds of
scans that are in the file. The tables for the letters are 1.6 MB together, so each is left for when it is needed.

### Without a connection

After the first visit the site opens and works without a network: the home page, every tool, the chosen language. A
service worker of our own keeps the files of the site in the browser (`apps/web/src/service-worker.ts`). The build puts
the list of all that it has made in front of it, with a checksum for every file (`serviceWorker()` in
`apps/web/vite-plugins.ts`), so a new tool or a new kind of file needs nothing more to be in there.

**What is kept, and when.** Nothing before the page is there. Once it is shown and has loaded, it tells the worker its
language (`apps/web/src/keepSite.ts`). The worker then fetches what is missing, one file after another, and lets
whatever the page asks for meanwhile go first. This is about 2 MB, once: the scripts and styles, the texts in this
language, and every other file under 1 MB. After a deploy it is only what has changed. The heavy files, which are the
fonts for Chinese, Japanese and Korean and the HEIC decoder, come when somebody first needs them, and stay from then on.
So do the fonts for scripts that the site itself is in no language of, such as Thai, and those for signs: each is small,
but together they would be 800 kB more for everybody.
Of the static files of a tool only those come ahead that its `package.json` names in `jackofsome.ahead`. Whoever has
told the browser to save data gets nothing ahead, and has the site as it was before there was a worker. A page that is
opened again appears as quickly as without one, give or take 50 ms, and in WebKit sooner (measured on 2026-12-26).

**A page works with the files of its own version.** The name of a file comes from its content, so the files of all
versions lie side by side in one store, and a page always gets the right one. A page that was opened before a deploy
goes on like that for as long as it is open, also days later and beside newer ones. What only an older version needs is
thrown away when the site is opened and no page of it was open before. The pages themselves come from the site whenever
it answers within three seconds. So a new version is there at the next visit, and never before it. What is kept takes
over only when the site does not answer. The pages are stored after everything that they need, so they always come from
a version that is here as a whole.

**The risk, and why there is a worker all the same.** A service worker stays in a browser until another one takes its
place, and everything that a page asks for goes through it. One with a mistake in it could keep the site broken for
people whom no reload helps. Weighed against a site that is only gone when the network is, that would be too much, if
the way out were not certain. It is, for these reasons:

- The browser itself asks for `/service-worker.js` at every visit, past the worker and past its own cache. Tried on
  2026-12-26 in Chromium, Firefox and WebKit, with an old page open all the time: a worker that fails every request,
  that answers with errors, that gives out an old page for good, that throws or that does not start any more was
  replaced by the next deploy, and the third visit at the latest got the new page.
- One that never answers is the exception. No browser even asks for a newer one then. So in ours every page has its
  answer after a minute at the latest, be it an error, and no request waits for the store without an end.
- It never waits to take over from an older one, for nothing at all, not even for its own files.
- The pages come from the site first. So even a worker that is never replaced keeps nobody from a new version.
- Nothing gets into the store but a file from the list, and only if it is the right one to the last byte. So no page of
  a hotel network is kept in place of a script, and nothing that a person has opened can ever be in there. When it is
  read, it is checked once more. Every test with a worker looks into the store at its end.

**The way out.** A mistake in the worker is mended like any other: the next deploy replaces it. If there should be no
worker any more, `serviceWorker({ retired: true })` in `apps/web/vite.config.ts` has the build write one that takes
itself away, with all that was kept (`apps/web/src/retired-service-worker.ts`), and the pages then start none. It has to
stay there for good: whoever comes back only after a year still has the old one. To leave the file out does not help,
because a browser keeps the worker that it has. The dev server always gives out the retired one, so a worker that is
left from a build on the same port goes away by itself.

**Where it does not reach.** What nobody has needed yet and is not fetched ahead, which is another language, one of the
heavy files or a font for another script, takes a connection once. If a page that is older than the last deploy needs
such a file, it says that there is a new version. Safari deletes what a site has stored if the person has not been there
for seven days. Some browsers have no service workers in a private window. Then, and on the first visit, all is as
described above, under "When a file of the site does not arrive".

### Which browsers

Chrome and Edge from version 109 on, Firefox from 115, and Safari from 16.4, which on an iPhone means iOS 16.4. Many a
device cannot get a newer one: Windows 7 and 8 stay with Chrome 109 and Firefox 115, an iPhone 8 or X with iOS 16. An
older Safari would not do. The scripts of pdf.js are written with static blocks and lookbehind, and some pictures in a
PDF are decoded with the SIMD instructions of WebAssembly. Safari knows all of these only since 16.4.

What holds it:

- The build rewrites what is written in a newer way (`build.target` in `apps/web/vite.config.ts`). It leaves the worker
  of pdf.js as it is, so a unit test makes sure that the oldest browsers can read it. Functions it does not add, and the
  type check lets them pass: Chrome 109 has no `toSorted()`, for example.
- pdf.js comes in two builds, and only the one for older browsers is used. It brings along what such a browser lacks,
  except for two functions that the tools need. Those are in `packages/pdf/src/standIns.ts`, and never take the place of
  what a browser has. The worker has them at the start of its script, from a file that is fetched only where one of them
  is missing.
- `ageBrowser()` from `@jackofsome/e2e` takes away what at least one of the oldest browsers lacks, in the page and in
  its workers, and gives up on a script that did not come, as Chrome 109 and Firefox 115 do. Every PDF tool has a test
  in such a browser, and the other tools have one together. If the next version of pdf.js calls something more, they
  fail. The list with the versions, and `OLDEST` itself, are in `packages/e2e/src/oldBrowser.ts`. So are the selectors
  that came later. A style with one of them is only left out, but a script that asks for `:has()` gets an error from
  Firefox 115.
- A unit test goes through the code and the styles, and holds whatever they ask of a browser against what the oldest
  ones have (`packages/e2e/test/tooNew.test.ts`). The compiler tells it whose every name is, and since when each browser
  has it stands in the data of Mozilla's manual (`@mdn/browser-compat-data`), which only the test reads. What one of the
  oldest browsers lacks may be asked for only if it is on the list there, with the reason why the site can do without.
  On 2027-01-02 the browsers themselves were asked for 760 of these names, and the data was wrong about none. The test
  does not see what a package asks for, such as pdf.js. That takes `ageBrowser()`.
- Up to version 17, a search in Safari goes on in the middle of a character that takes two places in a text, such as an
  emoji or `𠮷`, when nothing fits all of it. There `\p{Cs}` and everything like `[^\p{L}]` find its second half, and it
  falls apart. So a pattern with the flag `u` asks for half of a character only by `HALF` or `orHalf()` from the kit,
  which look whether the other half is there. What fits anything else leaves halves out by name: `[^\p{L}\p{Cs}]`. A
  unit test sees to the first of the two. Nothing but the real browser shows the second.
- A rule that is left out takes with it whatever stands in the same list, and the build makes one rule of several that
  say the same. It parts them again if it is told the browsers by name: by `es2023` it understands a Firefox of 2025
  where styles are concerned. What an old browser has to do without can be asked with `@supports`. Chrome 109 cannot mix
  colors, so whatever has a `color-mix()` asks for `--plain` or `--plain-tint` first. `ageBrowser()` makes of the styles
  what an old browser makes of them, and `apps/web/test/dist.test.ts` goes through all that the build has written.

- **The real ones try the site in every whole check on GitHub,** before anything is uploaded (the job `oldest`, see
  "Deployment"). Chrome 109 goes through the browser tests of today, all but a few that ask for something that came
  later. Firefox 115 and the WebKit of Safari 16.4 understand only the Playwright of their time, so they have a check of
  their own: every tool once, from a file to what is saved, and then into what was saved
  (`packages/e2e/e2e/every-tool.spec.ts`).

The list was written from memory on 2026-12-25. On 2027-01-02 it was held against Chromium 109 and Firefox 115
themselves, and all of it was right. Every whole check does that again, and with Safari 16.4 too. The site was tried
there on that day for the first time. Apart from the rules about styles this came out, and `ageBrowser()` does the same
now:

- Before version 119 Chrome asks before a tab is closed only if the event has been given a `returnValue`.
- Before 118 nothing floats to `inline-start` there, and before 115 it reads `safe center` but centers all the same:
  what is wider than its box then begins where nobody can scroll to.
- Before 123 it reads `paint-order` as well, and paints the outline of a letter over the letter all the same. In
  `annotate` nobody could read what they were typing.
- Chrome 109 cuts a `scroll-margin` off where a box begins that scrolls by itself. `keepInSight()` and `leadToStart()`
  in the kit know of it. And when it takes something back in another box than the one with the cursor, it says that it
  does so in that one (`NAMES_WRONG_BOX` in pdf-sign). These two `ageBrowser()` does not do.

Firefox 115 lacks the most, and a person can see some of it. That is how it stays:

- While a text is typed onto a page in `pdf-sign`, its lines may break elsewhere than in the file, as in a number like
  `BG80-BNBG-9661-1020`. The browser breaks them by itself there. The finished text stands as in the file.
- No picture gets from `annotate` into the clipboard, nor from there into the tool with the button. Each time the tool
  says what else there is: the download, and the keys for pasting.
- The home page is printed somewhat larger, because that browser does not know `zoom`, and may take another sheet.
- Of what the styles ask with `:has()`, nearly all is about the button that shares, which is not there in any Firefox.
  What is left is that a message about something out of sight is not cut to three lines while another one floats below
  it.

To see how long something takes there, a text has to be pasted. `fill()` puts it in as an input method does, which holds
that browser up: 30,000 digits for 1.3 seconds, while 200,000 pasted ones take 0.1.

The old browsers come from old versions of Playwright: 1.29.2 brings Chromium 109, 1.36.2 Firefox 115, and 1.34.3 the
WebKit of Safari 16.4, built for Linux. They need a system of their time. Microsoft keeps an image for every version of
Playwright, with such a system and the browsers in it, and the tests run in a container made of that one
(`packages/e2e/src/tryOldest.ts`): with today's Node, and without a network. Which images these are stands in
`packages/e2e/src/oldBrowser.ts`, each with its digest, which no other image can have.

What the images lack has a folder of its own with a lock file, `packages/e2e/oldest`: the letters that Linux has in the
other browser tests, and for Firefox and Safari that old version of Playwright itself. Dependabot does not look there,
so all of it stays as it is.

One day Microsoft may take such an image away. Then the job says so in a warning on the page of the run and passes,
because a mended site should not have to wait for that. Look in the release notes of Playwright whether another version
has the same browser. If one has, `docker buildx imagetools inspect mcr.microsoft.com/playwright:v1.36.1-jammy` tells
the digest of its image, and for Firefox and Safari the version in the folder changes with it. If none has, the time of
that browser is over, and nothing has to be done. Once all three are gone, take `oldest` out of `deploy.yml`, also where
`deploy` needs it, what is about it out of `packages/deploy/test/workflows.test.ts`, and out of `packages/e2e` the
folder, `container.ts` and `tryOldest.ts`. What is left is `ageBrowser()` and the list.

**The Safari of iPhones is tried once a week** (`.github/workflows/iphones.yml`), and whenever somebody asks for it:
Actions → iPhones → Run workflow. Most people open such a site on a phone, and Playwright's WebKit is not Safari, but
another build on another system. Xcode plays iPhones on a Mac. In every iOS that it has on GitHub's `macos-latest`, each
tool goes once from a file to what is saved, and then into what was saved, with the rounds of the oldest browsers. On
2027-01-02 every tool did so in iOS 18.5, 18.6, 26.0, 26.1, 26.2, 26.4 and 26.5. What only an iPhone brings comes on top
(`packages/e2e/e2e/iphone.spec.ts`): a HEIC that says where it was taken, a photo of 48 megapixels, a signature drawn
with a finger, a contract of 300 pages read to its end, and every tool from the right to the left.

What this does not see: The finger is made up by a script, so it does not scroll the page or make it larger, and nobody
types on the keyboard of the iPhone. Nobody answers when Safari asks whether to save a file, and nobody opens the share
sheet. The site is tried with its connection only, and nothing is printed. And such an iPhone has the memory of the Mac.

A file is called damaged only if pdf.js has said so (`packages/pdf/src/blame.ts`), and if it does not have a lock that
nobody can open here (see [Locked PDF files](#locked-pdf-files)). Whatever else goes wrong while a PDF is opened comes
out of `whyNotOpened()` as `browser`, and the tool says that this browser could not open the file, and what to do. The
browser is not blamed for a file of the site that does not come: opening waits for it, as told above, and if one ever
gets that far, the reason is `missing`. Nor is it blamed for a folder. What the tools say for all of these is in
`useOtherReasons()`.

For pictures, `isMistake()` in `@jackofsome/kit` tells the file from the browser. When a PDF cannot be saved, the tools
say only that, and what to do: pdf-lib ends in the same errors for a damaged file as for a mistake of ours.

### Work in a tab that nobody looks at

Whoever has a long document saved looks at another tab meanwhile, and the work has to go on. Such a tab gets no frames
of the screen, or one every few seconds in Firefox, and its timers run once a second, after five minutes in Chromium
once a minute. So long work waits for neither of them to let the page take a click. After every step it calls
`breathe()` from `@jackofsome/kit`, and if the page has stood still for a while, that waits for a message that the page
sends to itself. Such a message comes at once in any tab.

The two libraries have pauses of their own. pdf-lib sets a timer after every hundred objects that it reads and every
fifty that it writes, and in the build it gets `breathe()` instead (`apps/web/vite-plugins.ts`). When it packs what it
writes, it counts in a way that leaves these pauses out, so `packages/pdf/src/write.ts` counts for it. pdf.js wants a
frame of the screen for every step of a drawing. In front that is right, because everything else on the page keeps
moving, and with messages alone Firefox would hold back most of its frames. In a hidden tab `draw()` in `packages/pdf`
lets it go on without them, also if the tab is hidden in the middle.

Chromium makes files of pictures only while a page has nothing else to do, and in a hidden tab it does not begin with
one until a second is over. A worker need not wait, so there it makes them (see [Images](#images)).

### Made-up inputs

Examples check what somebody thought of. `promise()` in `packages/kit/test/promise.ts` is for the rest: a test says how
an input is made up by chance, and what has to hold for every one. `npm test` always tries the same few hundred or
thousand. If a promise breaks, the test cuts away all of the input that does not matter, shows the rest, and names a
number:

    SEED=70307 npm test -- tools/pdf-pages/test/random.test.ts

begins with that very input. `SECONDS=60` goes on with further ones for a minute per promise. What a promise finds gets
an ordinary test of its own. What never comes to an end is named too, and then the process is stopped.

The PDF tools get a document with something of everything in it (`packages/pdf/test/rich.ts`), in which one value is
wrong. Some of its streams are packed with Brotli. What pdf.js showed of it before, it has to show afterwards, and
nothing may be left of what was taken out or covered. A tool may turn such a file down, but not stumble over it.

What `pdf-compress` makes of images is tried apart from that (`tools/pdf-compress/test/random-pictures.test.ts`). Each
PDF has one or two of them, in any color space, with a palette or a mask, packed in any way or as a JPEG, and in one
file of three something about them is wrong. They go through the real codec: in Node there is a canvas that draws with
Skia, as Chrome does (`packages/image/test/realPage.ts`). Every page has to look as before, spot by spot, and what the
tool says of the file has to be so. Images go through `resize` in the same way (`tools/resize/test/random.test.ts`).
Every limit has to be kept to the byte and the sides in proportion, nothing clear may turn black, and no quality may be
given up that there is room for.

For the fields of `pdf-sign` whole forms are made up (`tools/pdf-sign/test/random-fields.test.ts`), with much in them
that only odd programs write. What is filled in has to be in the file for pdf.js and for pdf-lib, in all places of the
field, and has to look there as it did on the screen: the same letters in the same lines, as large, as far from the edge
and in the same color. All other fields have to look as before, dot by dot. And who fills in the saved file once more
has to get the same as from the original.

`packages/kit/test/patterns.test.ts` gives every regular expression in the code thousands of the same character, or of a
few, in a row. One like `/\s+$/` begins anew at each of them, and with fifty thousand spaces in a line it holds the page
up at every key. It has to begin where the row does: `/(?<!\s)\s+$/`.

### Browser tests

`npm run e2e` builds the site and uses it the way a person does, in Chromium, in Firefox, in WebKit, which is the engine
of Safari, and in WebKit once more as a phone. On Windows it does so in Edge too, in the one that is there. The others
are downloaded once, with `npx playwright install chromium firefox webkit`. What follows `--` picks some of the tests:

```bash
npm run e2e -- tools/resize --project=chromium     # one tool in one browser: chromium, firefox, webkit or phone
npm run e2e -- tools/resize -g "archive" --headed  # the tests with this in their name, in a window that can be watched
npm run e2e -- tools/resize --repeat-each=20       # many times over: a new test may have passed by luck
npx playwright show-trace test-results/…/trace.zip # after a failure: every step, with the page as it was
```

Every run makes a build of its own and serves it on a port of its own, so several can go on at the same time, also while
the code is being changed. With `E2E_SITE=apps/web/dist` it takes the build that is already there: this is how a deploy
tests the very files that it uploads. They are served by the code that answers at Cloudflare. It comes with wrangler,
runs without a network, and sends the same headers and the same 404 (`packages/e2e/src/cloudflare.ts`).

The tests of a tool are in `tools/<id>/e2e/*.spec.ts`, and those of the shell in `apps/web/e2e/`. All they need comes
from `@jackofsome/e2e`:

```ts
import { expect, pdf, readPdf, test } from '@jackofsome/e2e';

test('a page is turned', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop([await pdf('a.pdf', ['First']), await pdf('b.pdf', ['Second'])]);
  await page.getByRole('button', { name: 'Rotate: Page 2' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['First', 0], ['Second', 90]]);
});
```

- **What nobody would see fails the test by itself:** an error in the console or one that nobody caught, anything the
  Content-Security-Policy had to stop, a request to another address, a worker outside the page's policy, a missing file,
  a download that nobody asked for (`packages/e2e/src/guard.ts`). A test that means to cause one names it with
  `site.expectError(/…/)`, and then it has to come.
- **A test looks inside what comes out,** and not only at whether something came out: `readPdf()`, `readZip()`,
  `readCameraNotes()`, and `looks`, which gives a picture or a page of a PDF pixel by pixel as the browser shows it.
- **Files are made in the test:** `pdf()` from a short description, `rawPdf()` object by object for a damaged or an odd
  one, with `rawPages()` for what is ordinary in it, also locked with a password in the old ways, `png()` and `jpeg()`
  of any size, turn, colors and camera notes, `heic()` with transparency or without, and as cameras write it for HDR.
  After `withoutHeic()`, no browser reads the last one by itself. `site.dropFolder()` drops a real folder with such
  files in it, which only Chromium lets a test do. `site.giveFromDisk()` gives files that lie on the disk, and what it
  returns takes them away from there. A WebP or an AVIF is a `png()` that sharp has packed
  (`tools/annotate/e2e/photo-weight.spec.ts`).
- **No room for what the page makes:** after `leaveRoom(page, 120_000)` Chromium behaves as its store does in a private
  window of a phone, with room for so many bytes. It gives back a way to change that while the page is open. Every tool
  goes its round without any room in `every-tool.spec.ts`.
- **Files of the site get lost in the test:** with `loseFiles()` they get no answer, the home page comes in their place,
  or a new version of the site has taken them away. With `holdFiles()` they are long in coming, and after
  `page.clock.runFor(10_000)` the page has noticed. Without any connection there is `context.setOffline()`. A file of
  the person is held back in the same way with `site.holdFile()`.
- **Chromium itself is asked** whether it would keep the password of a file, or an address from a contract
  (`apps/web/e2e/kept-by-chromium.spec.ts`). Only the whole Chromium keeps such things. The command above fetches it
  together with the small one, in which all other tests run. GitHub fetches only the small one, and there these tests
  are left out.
- **Without a mouse:** `site.tabTo()` goes to something with the Tab key, and knows that Safari stops at buttons only
  with Option held down. After `site.putMouseAway()` a test fails if the page hears of a mouse or a finger.
- **With a pen, and the hand on the glass:** `site.hands()` has a pen or a mouse on the screen together with fingers,
  and `PALMS` tells what a palm does there. With `flick()` the page hears only of the two ends of a stroke. Only
  Chromium lets a test do this.
- **With larger letters set in the browser:** `firefoxUserPrefs`, as in `apps/web/e2e/usual-size.spec.ts` for how large
  they usually are, and in `tools/pdf-sign/e2e/larger-letters.spec.ts` also for the smallest that the browser draws. In
  WebKit a test cannot set them, and Chromium reads them from a profile, which only the whole one does.
- **On another screen:** `site.moveToScreen()` drags the window to one with more or fewer pixels, and `site.zoom()`
  zooms the browser. Only Chromium lets a test do this.
- **An older browser:** `ageBrowser(page)` before the page is opened (see "Which browsers"). The real ones are only on
  GitHub, as the projects `chrome109`, `firefox115` and `safari16`. What cannot be in Chrome 109 is left out there with
  its reason, `test.skip(project.name === 'chrome109', '…')`. The other two are given a page by the Playwright of their
  time, which has no `expect(locator)` and no `site.open()`. Tests made with `testInOldest` do without
  (`packages/e2e/src/oldest.ts`), and `every-tool.spec.ts` is made so. It runs in today's Chromium and Firefox as well:
  whoever changes a tool sees there whether it is still right.
- **In the Safari of an iPhone,** on a Mac with Xcode: `node packages/e2e/src/tryIphones.ts 26.5 -g "through resize"`,
  with any part of the name of an iOS, or without one for all that are there. No program can drive that browser from
  outside. So a script that the host puts into every page asks what to do next, does it, and tells what came of it
  (`iphoneInPage.ts`). To a test that is a page with as much of Playwright's as these tests ask for (`iphonePage.ts`),
  and those made with `testOnIphone` do with that.
- **Inside another app:** after `beInsideAnApp(page)` a page has the name of a view in an app, and a share sheet of the
  test's own. `sheet.next('too late')` says what becomes of the next file there, and `sheet.files()` is what was shared.
  A link to a file fails the test, because in some apps the file would take the place of the page.
- **On a phone that can share:** after `beOnAPhone(page)` a page has the button for it, and the same sheet. It is one
  with Android in Chromium and Firefox, and an iPhone in WebKit. The project `phone` has the button by itself.
- **On a page that the browser translates:** `twins` has the same page open twice, and one of the two is translated, in
  the way of Chrome, Firefox or Safari, each in its own engine (`packages/e2e/src/translated.ts`). With `twins.both()`
  the same is done on both, and `twins.expectSame('what the page says')` compares every text on them. All that comes
  from the person begins with `zebra` there. By that it is told from what the site says, and has to stay as it is.
  `apps/web/e2e/translated.spec.ts` goes through all tools with it, and a new message belongs in there.
- **What is printed can be read too:** `site.print()` is the PDF that Chromium makes of it. In every browser
  `site.onPaper()` lays the page out as for a sheet of A4 or Letter, and makes sure that no line is cut off at its end.
- **There is no service worker in the tests,** because what goes through one cannot be taken away from the page in every
  browser. The tests that are about it use `testWithWorker` instead of `test`. Each of them has a host of its own, which
  can go away, fall silent or get a new version of the site (`packages/e2e/src/host.ts`).
- **It waits for what a person would wait for,** and never for a while. A test that passes only sometimes is a mistake
  to be found, so nothing is tried a second time. Where the time itself counts, because the page must not stand still,
  the limit is multiplied by `site.slowness()`. That lays out a plain text and says how many times as long as usual it
  took.
- **It is faster than a person.** From a button to a place on a page or a picture a hand needs a moment, and only then
  has the tool said above it what can be done now. So `site.clickAt()` and `site.drag()` wait as long, and so does
  `site.dragText()`, which drags a text from box to box.
- **Two presses in one place** right after each other are a double click, of which only the first one counts. A test
  that means both lets the clock of the page go on in between: `page.clock.install()` before the page is opened, and
  then `page.clock.runFor(600)`.
- **Accessibility:** `site.expectAccessible()` checks what is on the screen against WCAG 2.2 AA, in light and in dark
  colors, in English and in Arabic. It also asks for a heading, a main part and a name for every toolbar and row of
  tabs, and that a screen reader has read out every message (see "For somebody who does not see the screen"). Every
  field needs a frame that stands out from what it lies on, by 3 to 1 (`--frame` in `tokens.css`). In high contrast it
  checks whether the texts can still be read, whether what is chosen looks different from what is not, and whether what
  floats over the page has a line around it. What it cannot tell, such as whether text on a picture can be read, fails
  too, until a person has looked and the test leaves that place out with `except`. A test with nothing else in it is
  tagged `@accessibility` and does not run in the Safari of a Mac. What it looks at does not depend on the browser, but
  the phone has a narrow page, and in high contrast Chromium and Firefox each have colors of their own. That nothing
  takes a drag is for `two-clicks.spec.ts` in annotate, pdf-redact and pdf-sign.
- **Narrow pages:** `site.expectToFit('what is on the screen')` names everything that sticks out, is cut off, squeezed,
  lies on something else, or is torn from what it belongs to. In every language it looks at the page as it is, with the
  text spread out, and with the usual size of letters twice as large, and there it also names those that do not follow.
  `apps/web/e2e/narrow.spec.ts` goes through all tools with it, and a new message belongs in there.
- **A mistake of the site that is not mended yet** has a test of how it should be, marked `test.fail()`. Once it is
  mended, the run says that the test passes, and the mark goes.

### Deployment

The site is at https://jackofsome.com, as static files on Cloudflare Workers, with no code on the server. The setup is
in `wrangler.jsonc`, together with the domain.

Every push to `main` deploys by itself (`.github/workflows/deploy.yml`). `build` makes the site and stores it. `unit`
runs the unit tests on Linux and on Windows, and `browsers` the browser tests on what was stored, on twelve computers at
once: two for each browser, with half of the tests. `oldest` tries the same files in the oldest browsers that the site
is made for, on five more: three share the tests for Chrome 109 (see "Which browsers"). `deploy` uploads what was
stored, and then checks that https://jackofsome.com answers with it. All of it takes less than half an hour. If anything
fails before the upload, the site stays as it was. What the browser tests saw can be downloaded from the page of that
run for a while.

Once a week `.github/workflows/random.yml` tries the promises (see "Made-up inputs") for about half an hour, on what is
in `main` and with inputs that no run had before. It changes nothing and has no key. If it fails, its log has the
`SEED`.

Once a week as well, `.github/workflows/aloud.yml` has NVDA go through every tool on Windows, in Chromium and in Firefox
(`packages/e2e/src/tryAloud.ts`). Each step names what has to be heard of it, and the log has all that was said. If a
step is not as it should be, the tool is gone through once more, because a word is lost now and then between three
programs. What NVDA needs has a folder and a lock file of its own, `packages/e2e/aloud`. NVDA itself is no package: the
script knows the checksum of the version that it was written with, and stops at any other.

On another day of the week `.github/workflows/iphones.yml` takes every tool through the Safari of iPhones (see "Which
browsers"). With three versions of iOS that takes half an hour. Nothing waits for that one either. An iOS that does not
come up is only a warning on the page of the run.

At times GitHub has no Mac to spare (seen on 2027-01-01). A job that has waited a quarter of an hour for one in vain is
cancelled, with the words "The job was not acquired by Runner", and nothing is uploaded. Nothing is wrong with the site
then: "Re-run failed jobs", on the page of that run, tries only those again, and goes on to the upload. A run has the
site of its own commit, so if `main` has gone on since, it is the run of the newest one that has to be tried again. An
older one uploads nothing (`packages/deploy/src/newest.ts`), or its site would take the place of a newer one. Whoever
wants to go back to an older site undoes the commit in `main` with another one (`git revert`). The Macs with a processor
by Intel (`macos-15-intel`) are no way out, although there were enough of them on that day: they take three times as
long, and some twenty tests fail there. And no job may run on a system with a number in its name: GitHub takes every one
of them away some day, and from then on nothing would be uploaded.

A pull request goes through all but the last, and so does any other branch that is started by hand: Actions → Deploy →
Run workflow. This is how to try a change without touching the site. Safari's engine runs on a Mac there, Chromium on
Linux, Edge on Windows, and Firefox on both. The same browser is not the same everywhere: the fonts are others, letters
have coloured edges, a finger does other things, and it is Ctrl in place of ⌘.

The key to the site is the secret `CLOUDFLARE_API_TOKEN`: the Cloudflare token "jackofsome GitHub deploy", which can
only upload Workers and attach them to this domain. Whoever has it can put another site in the place of this one. So the
workflow keeps to these rules, and the tests in `packages/deploy` fail when a change breaks one of them:

- **Only one step sees the key,** and nothing runs beside it that the upload does not need. The build and the tests run
  the code of all our packages, so they are in other jobs. `deploy` installs only wrangler, which has a package of
  its own for that, `packages/deploy`.
- **What is uploaded is what was tested.** The browsers try the site as it is stored. GitHub lets nobody change what is
  stored, and every job asks for it by its number.
- **All code is named exactly:** the actions by their commit, because a tag can be moved to other code, the images of
  the oldest browsers by their digest, and the packages by the lock file, with their checksums. Their install scripts do
  not run. Only `packages/e2e/src/container.ts` starts containers, and shows them nothing but what the tests need. Once
  a month Dependabot proposes newer versions (`.github/dependabot.yml`), and its pull requests are tested like any
  other. Whether a commit really is the version written behind it, `git ls-remote https://github.com/actions/checkout
  v7.0.1` tells.

On GitHub the key belongs in the environment `production` (Settings → Environments), with `main` as the only branch that
may use it. As a secret of the whole repository it works too, but then a changed workflow on any branch can read it.

`npm run deploy` tests and uploads from a computer, with a Cloudflare key in `CLOUDFLARE_API_TOKEN`. There everything
that runs can see the key, so it is only for when GitHub cannot do it.

Two things are set in Cloudflare for the domain, not here: `www.jackofsome.com` redirects to the main address, and
"Always Use HTTPS" is on.

`dist` runs on any other static host too. The only requirement: `/pdf-sign` has to answer with `pdf-sign.html`, and an
address that does not exist with `404.html` and the status 404. Netlify and GitHub Pages do so by themselves. A host
that answers every address with `index.html` will do as well, because every page starts the same site. Only search
engines and messengers then find the home page everywhere. The pages say at which address they are, and that address
comes from `apps/web/pages.ts`.

`npx wrangler dev` serves the finished build as Cloudflare does. `npm run preview` knows neither `404.html` nor
`_headers`. What Cloudflare answers, file by file, is in `apps/web/test/dist.test.ts`.

### Pages

The build makes a page for every tool from its `about.ts` (`apps/web/pages.ts`), with the title, the description and
the picture that search engines list and messengers show under a link. Messengers run no scripts, and search engines
not always. `sitemap.xml` lists the pages.

What a page says before its scripts run is in English. The address does not tell the language, so there can be only
one, and English is what the site speaks to whoever asks for no language it knows. A search engine that runs the
scripts is such a visitor: it finds the same words before and after. To be found in the other languages too, the site
would need an address for each of them.

The icon is `apps/web/public/icon.svg`. Phones, previews of links and older browsers do not take a drawing, so the
build makes pictures of it. `minimal-ui` in `manifest.webmanifest` is for whoever opens the site from a home screen: it
asks for a window with a button for reloading, and after a deploy the site may need one.

### Licenses

`licenses.txt` says whose work goes out with the site besides our own, with the notices and the licenses that ask to go
along, and the home page has a link to it. The build writes it from what is really in the site: the scripts, the
workers, the fonts and what is only copied (`apps/web/licenses.ts`). If a font has a copyright notice inside that its
license does not have, that is listed as well. A package without a license that is known there stops the build, and so
does one that asks for more than to go along, until somebody has read what it asks for.

### Headers

The build also writes `_headers`, which says what goes along with every file (`apps/web/vite-plugins.ts`). Cloudflare
and Netlify read it themselves. On another host, the same headers are set in that host's settings.

- The policy from rule 3. As a header it covers workers too, and forbids embedding the site in someone else's page.
- What a person would mind and the site does not use is off, such as the camera, the location and USB devices. The
  clipboard stays, and so does sharing. A photo from a phone comes through the file picker, which this does not touch.
  Only what Chromium has had for years is in the list: Brave and others made from it leave some of the newer features
  out, and warn in the console of every page about each name that they do not know.
- For a year the browser opens the site only over HTTPS. This is without `includeSubDomains` and `preload`: they bind
  the whole domain and are hard to take back.
- Files that are named after their content are kept for a year, so a second visit to a tool asks for its page and for
  none of the 12 to 17 files of the first one. Each of them has a rule of its own. One for the whole folder would also
  cover a file that is not there, and Chromium keeps that answer just as long, even through a reload. Cloudflare reads a
  hundred rules at most, so all texts in a language share one. Nobody is locked out by that: what has failed once, the
  site asks for past what the browser keeps.

## Tools

### pdf-sign: fill in and sign a PDF

pdf.js shows the pages and reads the fields, pdf-lib writes the changes into the original file. Opening with pdf-lib is
in `packages/pdf/src/write.ts`, shared by all PDF tools. Saving is there too, shared with pdf-compress and pdf-pages.
The Arimo font is embedded because the standard PDF fonts have no Cyrillic. It has Greek and Hebrew too. The other
scripts have a Noto Sans font each: Arabic; Devanagari (Hindi, Marathi), Bengali, Gurmukhi (Punjabi), Gujarati, Tamil,
Telugu, Kannada, Malayalam and Sinhala; Thai, Lao and Khmer; Georgian, Armenian and Ethiopic (Amharic); Chinese,
Japanese and Korean. A font is downloaded only when such a character appears in the text, and only the characters used
go into the file. Most of them weigh 50 to 370 kB, those for Japanese and Korean 6 MB, and the Chinese one 10 MB. Which
font is for what is in `engine/scripts.ts`, shared by the screen and the file. Signs that belong to no script, such as
①, ★ or ∅, are in three more fonts, of 185 kB to 1.2 MB. In a text with Chinese, Japanese or Korean letters they come
from the font of the letters, which has the usual ones as wide as a letter. A font is fetched once for both
(`fonts.ts`), at the first character that needs it: when the file is saved, the connection may be gone.
`engine/needed.ts` tells which fonts the file will take. What was in a field before counts only if the field is drawn
anew, and is shown in a font of the system until then. If the person is faster than the network, the button says that
the font is still coming. Check marks, crosses, boxes and most arrows are missing in Arimo. `engine/marks.ts` draws them
and makes them into a small font, so they are text like any other and nothing is downloaded for them. A copied text
brings characters along that nobody can see. `engine/characters.ts` puts what they stand for in place of some, such as
the line break of Shift+Enter in Word or the private codes of its bullets, and takes the rest out (`UNSEEN` in the kit).
What is typed, what is measured and what is written into the file all go through it, so the file has what the screen
shows. `engine/writer.ts` lays out the lines: direction, joining of letters and the exact place of every character. A
font draws an Arabic letter with several shapes: its body, its dots, its vowel signs. Here they are put together into
one glyph that says which letter it is. Without that a name could be read in the file, but neither found nor copied.
Firefox takes a line from the right for finished where the font changes, and gives its words back in another order. So
in a text that starts with Arabic letters the numbers come from the Arabic font too, or nobody would find a house number
after its street. In Bengali the font makes some letters wider by a fifth of the size. That goes into the width of the
glyph, because so much room between two of them is a space to other programs, and চক্রবর্তী (Chakraborty) would be two
words. How programs make a text out of the glyphs of a line, and what they need for it, is in `test/reading.test.ts`.
Where a vowel sign goes on its letter is written in the font, and fontkit reads some of that wrongly: for a sign at the
end of the word for God in Arabic it fails, and nothing could be saved. `mendSigns()` puts that right from outside. A
font also wants the signs of a letter in a certain order, or the dot of a Hebrew one comes out on its other side, which
makes another letter of it. `compose()` in `engine/scripts.ts` sees to that. So the signs are where a browser has them,
as `test/reading.test.ts` checks, and `test/layout.test.ts` lays out words of every script with signs in any number and
order. A text that somebody made for fun can have a hundred thousand of them on one letter. Each is looked at once, or
saving would take minutes (`test/many-signs.test.ts`), and what is stacked many times as high as a letter is left out of
the drawing: a font has no number for a place that high. In the scripts of India, in Sinhala and in Khmer the letters of
a syllable join, hang below each other and change places. fontkit does some of this otherwise than browsers do, and a
name would have other shapes in the file than on the screen. `engine/syllables.ts` puts that right, from outside too. It
goes by HarfBuzz, with which Chromium and Firefox lay out text: the names that ICU has for countries, languages and
units in these scripts, about 16,400 words, were the same with both on 2026-12-26, to the unit of the font. On a click
on a row of dots or dashes, the text aligns to it (`engine/blanks.ts`). This does not apply to scanned documents or to
lines drawn as graphics: there the text lands exactly where you click. Coordinates everywhere are relative to the page
as a person sees it. Only `engine/export.ts` turns them into PDF coordinates. Whatever is placed on a page stays whole
on it (`editor/place.ts`). It can touch the edge of the sheet, which a signature sometimes has to, but not go past it:
the file ends there, and the rest would be missing without a word. This holds for texts, marks and signatures alike,
however they are moved or resized. Dragged, an item belongs to the page under the pointer, or to the nearest one in
sight. A text that comes to the edge of the page goes on in the next line, from where the person has clicked. Next to
the edge that would be a column of single letters. So there the text first moves away from it, until a line has room for
some thirty letters (`roomFor()` in the kit). Moving a text does not break its lines anew, and larger letters do only if
they would go over the edge. A text that is too high for the page gets smaller letters, down to 5 points. If there is no
room even then, the tool says so, and asks before it makes the file. Most printers leave four millimeters of a sheet
white along its edges. So lines end before that, and a text that has no room where it was begun keeps clear of it as
well. Whoever moves one by hand can take it up to the very edge, and it stays there, also with more letters or larger
ones (`moved()` in `place.ts`). A text in Arabic or Hebrew begins where the person has clicked, like any other, and
grows to the left from there. The forms for it have their labels at the right, and a dotted line goes on from its label
to the left, so near its right end a click means its start. Which way a text is read shows only with its first letter.
So it knows both places, `x` and `right`, and that letter settles which one counts (`growsLeft()` in `place.ts`). At the
left end of a printed line such a text goes along the line like any other, as there the label of something else may
stand beside it. A number and a date have no letters that say how they are read. On a line of such a form they end where
it begins, or they would go over its label. That it is one shows in the label beside it, or else in the rest of the page
(`begins` in `blanks.ts`). A form in two languages has a label at either end, and there they do so only near the right
one. Anywhere else they begin at the click. A click puts something on a page only if the press was on the page too.
Whoever chooses a part of a text with the mouse often lets go beside its box, and then Chromium and Safari's engine send
the click to the page. And whatever opens the next text keeps the one that is open (`openDraft()` in `Editor.tsx`). The
bin on a text that is being typed can be undone like any other: one step brings back what was on the screen. A form can
turn a field (`/MK /R`), and then a signature in it is turned as well, as the texts of such fields are. On a page that
is itself turned many forms do not say how their field for a signature stands, as nobody sees it while it is empty.
There it stays upright. A signature drawn by hand stays whole on its pad when the phone is turned or the window gets
narrower: what does not fit any more is shown smaller (`signature/fit.ts`), and what is added lands under the finger all
the same. The strokes keep the size in which they were drawn, so the signature on the page does not depend on that. For
a screen with more pixels the pad is drawn anew (`usePixelRatio()` in the kit). From a photo of a signature, the paper
is taken away (`signature/image.ts`). In even light, one brightness is that of all the paper, and a stroke is what is
clearly darker. But a lamp stands at one side, a hand holds the sheet or throws a shadow on it, the sheet has been
folded, or the table can be seen beside it. If a photo shows signs of that, the brightness of the paper is estimated for
each place of it (`signature/paper.ts`), and a stroke is what is clearly darker than the paper around it. A stroke is
narrow, with light paper beside it. A shadow is wide, and so is a table, and both go with the paper. But what is wide
and dark, has a sharp edge and hardly touches the sides of the photo is ink, as from a brush. What comes in from a side
is none if it is far wider than the strokes of this pen, or wider and of another color: a shadow, in which the ink
stays, or a hand. A hand, light or dark, is warmer than paper or darker than a shadow, with hardly a stroke on it, and
it goes as a whole, with the shadow around it. Right beside it a stroke can end a little early. The grain of a table and
the edge of the sheet are left out, and ink in a shadow gets the color that it has in the light. A trace can stay where
a hard shadow ends in a point, and so can the edge of a sheet on a table that is about as bright as the sheet. A
signature that comes without paper, saved by another program or lifted out of a photo on an iPhone, stays as it is. If
no ink is left, the dialog says what helps, and that the photo can be used with its background. A few specks count as no
ink, or the dust on an empty sheet would be blown up to the size of a signature. The photo is read only once, and its
pixels are kept, at most 1400 a side: the background can be had back even if the file has gone since. If another photo
is chosen and does not open, the signature from the first one stays. One press of "Place signature" places one
signature, or it is said why there is none. A dot is not taken for one, as it would become a blot of three centimeters
on the page. If the font for a typed name is still on its way, the button is off and says so, and whoever closes the
dialog or changes something meanwhile has called the signature off. Before anything is drawn on a page,
`engine/settle.ts` closes what the page's own drawing leaves open: a transformation, a clip, a hidden layer. Readers
show such a page all the same, so nobody notices until something is added, and that then comes out somewhere else, in
another size, or not at all. Commands without a space between them, as in `fQ`, are put apart there: pdf.js tells them
from each other, but Chrome and Preview take them for one word and step over it, and would then miss the end of a
transformation. A page that closes everything itself keeps its content as it is stored. So does one whose content
pdf-lib cannot unpack: it is taken for well made. Where a page has something else in place of its list of fonts or
pictures, pdf.js draws nothing from the first text or picture on. A signature needs such a list, and with it all that
nobody has seen would be there at once. So everything that such a page draws is put into a drawing of its own, which
keeps what the page had. The drawing commands are read by `packages/pdf/src/content.ts` the way pdf.js reads them. If a
damaged page has more numbers before a command than it takes, pdf.js keeps the rest for the next one that has too few,
and so does this. The other PDF tools look at pages with it, too. A figure or a pattern on the page, the look of a note,
or a letter in a font whose letters are drawings may also close more than it opens. Other readers pass over that. pdf.js
then goes back to what the page around it has kept, and once something is added, the rest of the page would come out in
another place, upside down or not at all. So that is put right as well, in all that the page draws. pdf.js also gives a
page up at the first command that it cannot carry out, such as one that asks for a pattern that is not there. What a
person adds comes last on the page. So the signature would be in the file, and nobody would see it in Firefox, on the
many sites that show files with pdf.js, or here. That is why the finished file is looked at before the person gets it
(`engine/look.ts`): pdf.js opens it and reads the pages that got something, and every text, mark and picture has to be
there and in its place, whatever layers of the file are switched on, and every field has to hold and show what was
entered. If something is missing on a page, the file is made once more, and there all that the page draws by itself goes
into a drawing of its own: when pdf.js gives up a drawing, it goes on with what comes after it. Every other page keeps
its content as it is stored. If that does not help, the person hears which page it is, and is asked before there is a
file. The look does not go by the reason, so it finds mistakes of ours as well. Nothing is drawn for it, and pictures
larger than those that were added are not unpacked, unless a note that lies over one of them has some: with 300 pages,
and something on three of them, it takes 0.1 to 0.3 seconds (measured on 2026-12-26 in Chromium, on a busy computer).
Readers draw the fields of a form and the notes over their page, and so over all that is added to it as well. On the
screen it is the other way round: a signature stands on a white field, or across a stamp. In the file it would lie under
them, and nobody would see it. Every form made with pdf-lib has white fields, so this happens often. So whatever would
hide something goes onto the page itself first, and what lies under it goes along (`engine/lower.ts`). The field or the
note stays where it is, but without its ground, and without the colors that Firefox and Preview would paint it with
anew. It can still be filled in. What is written in a field stays there, over what was added: some readers write it
anew, and on the page it would be there twice. That goes as well for a field that only lies under the one that was
signed, as where the lines of a form are higher than they are apart. Its letters are cut to what could be seen of them
before, so nothing that was hidden comes to light. Of a password nothing goes onto the page at all, or everybody could
read it there. Of a box to tick or a round button only that goes onto the page which it shows in every state, such as
its ground and its frame. The tick or the dot stays in the field: somebody may untick the box in another program, and
must not see the old tick then. A tick hides nothing. A dot does, so whoever puts something on one is asked, as above. A
field or a note that nothing lies on is left alone, and letters, thin lines and what a highlighter leaves hide nothing
(`packages/pdf/src/copy/over.ts`). Some cannot go onto the page: if the file leaves it to the reader how they look or
whether they are there, or if another page has them too. And in a list, some readers paint the line that is chosen anew
each time. Then the person hears which page it is, and is asked, as above. The same happens if the look at the finished
file finds anything over what was added. It follows what pdf.js paints for each field and note there, and does not go by
what `lower.ts` made of them (`engine/painted.ts`). A file may list one page in several places, and what is drawn on it
in one of them would come out in all. So first `engine/separate.ts` gives each of its places a page of its own, with the
same content. A form on it stays one form: what is filled in on one of these pages is on the others too. Form fields are
found by `engine/fields.ts` rather than by pdf-lib's own traversal, which refuses the whole form because of one broken
spot (a field outside the list, a reference to nothing, a field without an appearance). This way, forms that were not
made by the rules can be filled in too, and every field on the screen is written to its own field in the file. A field
is the object in the file that has a name, and not the name. Programs that join files put two filled copies of one form
into one and leave every name in there twice. pdf.js tells only the names, so `tellApart()` in `engine/closer-look.ts`
looks at the objects. Each copy shows its own answers and is filled in by itself. That also goes for a field with the
same answer in both: whoever filled in two copies has the same town in them by chance, and a change that went over to
the other copy would overwrite an answer without a word. If a program has written a single field as several objects,
they have to be filled in one by one, and everybody can see that. Acrobat and Firefox do take all fields of a name for
one. So where one of them is filled in here, the first on the pages keeps the name, and the others get a number, as they
do in pdf-pages. A script that computes something knows only the names as well. In a later copy it would do so with the
numbers of the first, so it no longer runs in a field that has got another name. Only for round buttons the name counts:
if each is an object by itself, those of a name still exclude each other, until another page has the same ones again. A
field that the form marks as one for a password is switched off, and a message says why: a PDF holds what is in its
fields for everyone to read. What the file already has in it stays there, but is shown nowhere. The field has dots in
its place, the same number for every password, on the screen and in the file if that asks for all its fields to be drawn
anew. The drawing that the file itself has of the field is not shown either, because the letters can be in it. One place
that is marked is enough for all the places of that name. It may be on the last page, so such a form is read twice. What
nobody can see, nobody can fill in. So there is no box for a field that the form hides, that is on a layer which is off
on a screen, or that is outside the part of its page that readers show. What is written there would be missing in one
program, and lie over other letters in the next. Such a field keeps what it holds. If it has another place that can be
seen, what is filled in there goes for all of them. A field that is filled in is drawn anew, and its frame with it.
pdf-lib knows only plain frames, and leaves out one whose width the file does not say. `engine/frame.ts` draws them the
way readers do for a field without a drawing of its own: dashed, underlined or shaded, and turned with the field. So the
frames do not give away which fields were filled in here. The lines between the cells of a number or a date are another
matter: the file does not describe them, and no two programs draw the same ones. So where a field with cells has a
drawing, all of it stays but the letters (`withoutLetters()` in `engine/lower.ts`). Without one it gets the lines that
Chrome would show: in a solid or a dashed frame that has a color, and in no other. How a text goes into its field is in
`engine/text.ts`. The screen and the file both ask there, so the file has the same lines in the same place. A text has
the size that the form asks for as long as there is room. After that its letters get smaller, down to 5 points: that
does no harm, and half a text does. If there is no room even then, the tool says so at the field, and asks before it
makes the file. The whole text is in the file in any case, as the value of the field. In some scripts signs stand on
each other or letters hang below others, and go further up or down than those of Arimo. In a low field they would be cut
off, so there the letters get as much smaller as they have to. The lines come from `breakLines()` in `packages/kit`. It
ends them where the browser does that it runs in, so whatever draws or writes a text with several lines can have it from
there. A text on the page or on a picture has its lines from `fitBlock()` next to it, in this tool and in annotate.
There the browser breaks none: the screen shows the lines that go into the file. Only the box for typing breaks its own,
and `typingBox()` makes it just as wide as it has to be for the same ones, with room on all sides for signs that stand
far above or below their letters. Some of what a browser does to a text cannot be turned off by its style, such as lines
that stand on whole pixels. `editor/quirks.ts` asks the browser about that, and fields and texts on the page make up for
it. What remains is less than a pixel: Chromium moves the line of a field only by whole ones. Browsers also round the
widths of letters, which could take a word to another line. So where one only just has room on its line, or only just
has none, there is a little more or less room on the screen than in the file. A form can turn its fields, and a page can
be turned as well. What is written in a field then reads the way both together say. So the box that it is typed into is
turned like that too, whichever kind of field it is (`placeOf()` in `FormField.tsx`): what is seen is what the file will
have, and the cursor, what is selected and every click go along with the letters, in all engines. Firefox shows its
forms like that as well. An upright box would be easier to read, but it would have other lines and another size than the
file. And where the letters run across a narrow field, it would hide that they have no room there. Preview and Safari do
not show the drawing of a text, but draw it anew by the style that is stored with it in `/DA`. So the color has to be
there in a way that they can read, and the font has to be one that they have: Arial, whose letters are as wide as
Arimo's. How far apart the lines are is up to them alone, so here they are just as far apart. They also end some lines
elsewhere, going by the language of the Mac, and leave out the last one without a word if it does not fit. So a text has
to have room in their lines as well. On one line they leave out the last word if the text comes closer to the edge than
three points, and a name would be without its surname. The letters that a Mac has are wider than ours in some scripts
besides, by up to a third in Ethiopic. So where a text has no room in their letters, the style asks for smaller ones
than those in the drawing (`sizeToRedraw()`). The size that the form had asked for is kept next to that style (`ASKED`
in `engine/fields.ts`). Otherwise whoever fills in the saved file again would begin with the small letters, also for a
short text. That a field is turned they do not see: they write a text along the page as it was before it was turned. In
a field on its side it is tiny there, or lacks its end, whatever program has filled it in. They show the drawing only of
a field that nobody can change any more, and of lists. All of this was measured on macOS 27. A field with a cell for
each letter, as for a number or a date, goes by what a person counts as one (`engine/letters.ts`): with its accents,
also where they are stored by themselves, and in the scripts of India with the letters that it is joined to. By
characters, "й" from a Mac would be "и" and a mark in the next cell, and the signs of Hindi and Thai would stand alone.
Not every browser has `Intl.Segmenter`, and it does not join what belongs together in all of these scripts. So as many
letters go in as the form has cells, which is how Preview counts too, and the value is what was typed. The cells are
filled as the line is read: one in Hebrew or Arabic begins at the right end of those that it takes, and a number in it
keeps its own order. On which side of the field they are, the form says (`/Q`), as in Preview and in Chrome. Arabic
letters have the shapes that they have by themselves there. Joined ones would be cut by the lines between the cells, and
Chrome does not join them either. On the screen no style puts letters into cells, but for those that are all as wide as
each other. So the box to write in has a font without shapes, in which every letter is as wide as a cell
(`editor/cell-font.ts`). There the browser shows the cursor and what is selected. The letters lie over it as `inCells()`
places them, for the file as well, and nothing that a browser marks in the box can hide them. Behind the last cell there
is no room for the cursor. A browser makes some, and the first digit of a number would go out of sight as soon as the
last one is typed. The field puts it back at once. Only a text that came with the form and is longer than its field
still moves, or its end could not be seen. A list that looks as the browser likes is at least 18 pixels high in Safari,
and 15 on an iPhone, whatever its style says. It would lie on the field under it, and in a narrow one there would be no
room for what is chosen. So a list has no look of the browser's, and the arrow in it is ours. What a list holds need not
be one of its options: a program has put it there, or somebody has written it. So whatever it is, the list shows it as
one more, for as long as it is chosen. Where the form lets other texts be written too, the field is one of text that has
the options at hand. A list lies over it, of which only the arrow can be seen and pressed. Browsers do have a field like
that (`<datalist>`), but it offers only what begins with the letters that are in it already. Whoever writes the name of
an option has chosen that option, and the file says so (`optionFor()` in `engine/read.ts`). The same goes for what the
form keeps it under, which may be a code of two letters. Readers show the name for that, and so does the field as soon
as it is left. If several options stand for the same, it is the name of the first. Where two options have the same name,
nobody could tell which one is meant, so such a list stays one to choose from. A form can work out its totals by itself.
It has scripts for that, and they come from a stranger. They run in QuickJS, an engine for JavaScript that pdf.js has
for Firefox, in a worker of their own (`engine/form-scripts.ts`). In there they see nothing of the page, and of all that
they ask for only one thing is done: what they put into a field. No message is shown, no address is opened, nothing is
printed or sent, and what they put off for later never comes. If there is no answer after five seconds, the worker is
ended, and no script gets more than 256 MB. Only for a form with scripts is any of this fetched, about 260 kB in all. As
soon as a field is left, a box is ticked or something is chosen, the form is asked what comes of it, one step after the
other (`editor/useScripts.ts`). The answer becomes a part of the step that was asked about (`amend` in `useHistory()`),
wherever Undo has been since. So Undo takes back a number together with its totals, and whoever asks for the file gets
it as soon as all the answers are there. What a form fills in by itself when it is opened is no step, and nobody is
asked about it when they leave. A total that the form lets people write over stays what they have written until
something else is filled in, and then it is the form's again. A field can hold one text and show another, such as
`1234.5` and `1,234.50`. The file has both, the second one in its drawing. On the page the first is there while somebody
writes in the field, and else the second (`editor/answer.ts`). What a person has typed stays as it was typed. A form
takes a number in one way of writing only, so one that it refuses it is asked about again in the other ways to write the
same number (`engine/numbers.ts`). What it does not take even then stays in the field and counts for nothing, and the
page says which field that is. It also says where a script has put something else in the place of what was typed. A
screen reader hears of every new total (`newTotals()`), after the name of the field that somebody has gone on to: a
total stands elsewhere, and only the eyes would tell. In some things pdf.js does not do what Acrobat does and people
expect. The list is at the top of `engine/form-scripts.ts`. If the engine does not arrive, or a script fails or never
ends, the totals can be filled in by hand, also those that the form itself locks, and a message says so. Undo goes back
through everything in the order in which it was done, on the pages and in the form (`editor/entry.ts`). A tick or a
choice in a list is one step, without the options that the arrows went past on the way. A text is one step too, from its
first letter until the field is left. Only when much of it is cleared at once, or one letter after the other, is that a
step of its own: then even an answer that was only just typed can be had back. What Undo changes may be out of sight by
now, and is brought into view. While somebody types, Ctrl+Z is the browser's own undo, for a slip within the text. Back
at the start of the text it has nothing more to do, and the next press is for the page. But the browser would go on,
into fields that were left long ago, and it does not know what has been put into them since: Chromium and Safari then
mix old letters into the new ones. So the page stops it there, and takes its own step instead. That goes for "Undo" in
the menu of the browser as well. What the browser has not put into a field itself, it cannot take back at all: a
character that the page has replaced, or a text from a program that fills in forms. After those, Ctrl+Z is for the page
at once. A text that is dragged from one field into another, or from the page into a field, is one step for both
(`editor/useDragged.ts`). The browser would take it out of the one also if the other has no room for all of it. So then
it stays where it was, and the other gets as much of it as fits. To make a long file takes a while, and the person can
go on working meanwhile. What they do in that time is not in it, and they hear that as soon as they have the file. When
Undo leads back to what is in it, the message goes. Where a form lets nobody fill in a field, a text or a tick still
goes onto the page under it, and "Sign here" signs, as what is placed there is a picture on the page and changes nothing
in the field. Only next to a field for a password a click does nothing: on the page, everybody could read what is
written there. An odd entry in a field, such as a word where a number belongs, spoils nothing but itself.
`engine/entries.ts` reads what a form says as readers do: an entry of the wrong kind is as good as none. A text that is
not written as it should be says what pdf.js makes of it, since that is what the person has seen on the screen. Only a
color that goes up to 255 is taken by that scale, because cut off at 1, as readers do it, most colors turn almost white.
A field that cannot be written all the same stays as it was, everything else is saved, and the tool says which field it
is and on which page. Of radio buttons that stand for the same, or have one name in the file, pdf.js cannot tell which
one is on. Then `engine/closer-look.ts` looks into the file with pdf-lib while it is opened. That is fetched only for a
file with fields. A signature that the person asks to be remembered stays in this browser only (`signature/store.ts`).
It is used again only if it is exactly as it was written, which the checksums in the PNG tell, and its size is taken
from the picture, not from what is written next to it. That a picture opens says too little: browsers show a damaged one
as well as they can, and pdf-lib looks at no checksum, so one wrong bit would put a garbled signature into the file
without a word. A damaged one counts as none, and the dialog says why a new one is needed. If a signature cannot be
written into the file all the same, the tool says which page it is on. Whoever takes the tick from "Remember my
signature" has it deleted at that moment, and is told so. It does not wait for another signature, as on a shared
computer a person may have come for this alone, and leave by "Cancel". The file that is open can still be signed with
it, as with any that was not remembered. Other tabs hear of all this: a signature that is remembered or changed in one
of them is there in the others, unless another was made for the file there, and one that was forgotten is not remembered
again by a dialog that was open before, and that dialog says so.

Limitations:

- The signature is an image, not an electronic signature (such as a qualified one).
- XFA forms do not open, and a field for a password cannot be filled in. There is a message for each.
- Of the scripts of a form only those run that belong to its fields or to its opening, and what they would show, hide or
  color stays as it is. A button that is there for a script does nothing. In a later copy of a form nothing is worked
  out, and its totals can be filled in by hand.
- Word files do not open. They have to be saved as PDF first, and the tool says so.
- A file with a password is downloaded without the password.
- You can write in all the languages in the menu, and in others that use the same scripts or one of those named above.
  For a character that the fonts do not have (an emoji, or a letter of Odia, Burmese or Tibetan), the tool says which
  one it is, and shows the text that it is in. It would do the same for a word that cannot be laid out, but none is
  known.
- A typed signature is a picture of what the browser draws. The two fonts for it have the Latin and Cyrillic letters of
  the languages in the menu, and the second one also the Bulgarian ѝ and those of Azerbaijani, Kazakh, Kyrgyz, Tatar,
  Mongolian and Sami. A name that only this one can write is offered in it alone. All other letters, and many of
  Vietnamese, come from the fonts of the device, so they look as they do on the button, but not the same on every
  device.
- Chinese, Japanese and Korean characters that share a code are drawn according to the rest of the text, and after
  that according to the site's language.
- A line of Arabic or Hebrew that also has Latin letters, a number with spaces or hyphens in it, or signs such as a
  bracket or a percent sign looks right everywhere, but when it is copied from the finished file, some programs give its
  parts in another order, or the brackets turned round. Firefox gives a vowel sign at the very end of a line to the text
  before that line.

A sample form for trying things out: `node tools/pdf-sign/test/make-sample.ts sample.pdf`

### pdf-pages: arrange PDF pages

Merges PDF files and images (HEIC and SVG too), and moves, rotates and deletes pages. The new file is put together in
`engine/assemble.ts` with copying of our own (`packages/pdf/src/copy/`, shared with pdf-redact). pdf-lib's own copying
follows the links between pages, and a deleted page can stay hidden in the file. Here a reference to a page that was not
chosen becomes empty. Many programs give one list of resources to all pages, and the same one to the drawings on them,
to notes and to the form. Of each such list only what the kept pages draw is taken (`copy/resources.ts`), otherwise the
pictures of the deleted pages would stay in the file. For the same reason the layers on which only deleted pages draw
something are left out (of the others it stays known which are hidden, or only on paper), and so are the articles that
go on from page to page, and what a button on a deleted page stands for in its group. What a page or a button goes to is
written down as the page itself: the name of a place may tell what was there. A field brings the fields above it along,
also if those forgot to list it, or if only their list says that it is one of theirs. Nothing else does: the window of a
comment comes along only with its comment, and that only with its page. In a damaged file anything may lead anywhere: a
page, a bookmark or a comment may be in the place of such a field, and the height of a page may lead to the text of
another one. So something counts as a page if it has what a page has, whatever it says of itself, and a drawing, a
picture or a text comes along only with a page that shows it.
`packages/pdf/test/left-out.test.ts` guards all this with documents made at random, in which everything has a word of
its own, up to three of them in one new file. That one must have the words of the kept pages and no others, and of each
comment and field on them pdf.js must say the same as before. Internal links lead to the page's new place. A page that a
file lists in several places comes out as that many pages, for each to be turned by itself (`copy/duplicate.ts`, shared
with pdf-sign).

Form fields can still be filled in (`copy/forms.ts`). By the standard all fields of one name are one, and whoever fills
in one of them fills in the others. So the fields of a second file that have the same names as those of the first get a
number (`FreeNames` in `copy/names.ts`, shared with pdf-sign). Within a file they keep their names, because some
programs write a field that is in several places as several fields. But if two of one name hold different answers, the
file was put together from filled copies, and each copy is treated like a file of its own.

A field says by a name, such as `F1`, which font is for it, and programs give the same names to different fonts. So a
second font of one name gets a number in the new form, and the fields of its file say that one (`copy/form-lists.ts`).
The same font stays one. One whose letters are in the file, and that only fields of deleted pages name, stays behind
with them. Chrome would take nothing from it for another field (seen on 2027-01-02). The others come along with any
field, because a reader may turn to them for letters that its own font lacks. What somebody types in several fonts and
sizes names them in another way, as on a website. There is nothing to change in such a text, and with it all of them
come along.

What a form works out by itself, such as a total, goes on being worked out, in the same order. Scripts do that, and they
reach for other fields by their names (`copy/scripts.ts`). In a form that got new names, its scripts get them too. But a
sum leaves out without a word what it does not find, and a wrong number is worse than none. So a script stays only if
every field that it names is there, and if it uses no function of the document's own scripts or of a deleted page,
because those stay behind. One that puts names together on the way could find the rows of another invoice as well. It
stays only if its form is whole and the only one. With a script that goes, no name of a deleted field is left in the
file. A field that worked itself out can be written into from then on, and keeps its number. That one may be right, and
nobody can tell, so after the download a message names the pages. It does so too if the document as a whole put
something into a field, such as the date when it is opened. A button that clears or sends off a whole form goes on doing
so with its own one and no other.

A file that does not arrive lets the others go first here too (see "Dropped and pasted files"), and its pages come to
where it was given. But there is no list with a row for it, so a message above the pages names it. Until it is here
nothing can be downloaded, because a document in which a part is missing looks like a whole one. Whoever does not want
to wait goes on without it, with the button in the message.

Every PDF that is open has a worker of pdf.js, and in it a copy of the file. That takes 12 to 17 MB, also for an invoice
of one page. Safari on an iPhone ends a page that takes much more than a gigabyte, with all the work in it, and some
fifty files came to that. So no more than eight are open at a time (`fewOpen.ts`), however many there are. With 150
small files Safari's engine takes 730 MB now, and took 2700 with all of them open (measured on 2027-01-02). If a page of
another one comes near the screen, or has to be drawn for a window of another size, the one that nobody has needed for
longest is closed for it. One that is being drawn from is never closed. So nothing is drawn twice, and a page stays in
sight until there is a better picture of it. If all eight are at work for long, as when a page waits for a file of the
site without a connection, the others do not wait for that.

To start a worker takes longer than to read most files in it. So the worker of the file that is closed reads the next
one, and ends after the eighth (`packages/pdf/src/worker.ts`). Chromium takes its time to clear up in there: when the
workers went on for ever, they held 260 MB more by and by.

A file opens again as it was the first time (`again` in `packages/pdf/src/open.ts`): with its password, with what was
mended in it, and with the letters that go by the language that the site was in then. Nobody is asked for anything, and
no connection is needed. What is in the files stays in memory for all of them, because Undo can bring back each page,
and by then somebody may have moved the file on their disk.

Files made by one program bring the same logo, letterhead and color profile, each its own. In the new file these are
there once (`packages/pdf/src/same.ts`, shared with pdf-compress): forty invoices of 120 kB each, saved on a Mac, come
to 265 kB instead of 4.8 MB. A font that was cut down to the letters of one file is another one in the next, so each
keeps its own. A photo that was added twice is there once too.

A page brings along what it shows and does, and nothing else. Programs keep things of their own in a PDF: Illustrator
hangs its whole document on the first page, with all of its pages, packed so that no search sees into it, and a deleted
page would live on there. So `copy/pages.ts` has a list of what is taken from a page, chosen from the entries that the
standard has for one, and whatever is not on it stays behind. A drawing, a picture, a font or a field may need an entry
that nobody foresaw. There it is the other way round, and `copy/copier.ts` lists what stays behind: what a program keeps
for itself, files attached out of sight, descriptions, and the path of the file it was made from.

Files that are attached to a document as a whole are on no page, and nobody misses them until they are needed. The data
of an electronic invoice (ZUGFeRD, Factur-X) is one, and without it no program can book the invoice. But such a file may
also hold all that was on a deleted page. So the tool names them as soon as the PDF is open, and leaves it to the
person: they come along only if somebody says so, and only while a page of that PDF is there (`copy/attached.ts`). They
stay the same byte for byte, with their names, dates and types. Of several with the same name the first one keeps it,
and the others get a number, because programs that read invoices look for exactly that name. They find the data in the
new file too, but it is no valid electronic invoice any more: that has to be a PDF/A-3 which says of itself that it is
an invoice, and there may be only one in it.

The bookmarks, the list of contents that readers show beside the pages, come along as far as they lead to a kept page
(`copy/bookmarks.ts`), with their texts, colors and places, also if that page was moved or saved as a picture. If it was
turned, the window begins where all that came after the place still lies to the right or below. Links, and buttons that
go to a page, lead to the same place as a bookmark would (`copy/views.ts`). A bookmark says what is on its page. So the
one for a deleted page is left out with all of its words, and what is under it moves up into its place. A heading that
leads nowhere by itself stays as long as something under it does. An address, a script or another file is not taken
along, and neither is a bookmark whose place cannot be found: a script may go to any page, and the place may have been
on one that somebody removed earlier. The list is read as pdf.js reads it, even if it goes in circles or its numbers are
wrong, and is written anew from nothing but what it says. The bookmarks of several files follow each other as the files
do. No heading says which file they are from, because what that was called on somebody's computer is in none of the
documents, and whoever gets the new one would read it there.

The new file says in which language it is, because a screen reader chooses its voice by that. If it is made of several
files, it says as much as they agree on: with one in American and one in British English that it is in English, with one
in Bulgarian and one in English nothing. A file that does not say it does not count. pdf-redact does the same, so only
what can be a language is taken, and whatever else is written in its place stays behind.

What a screen reader goes by comes along as well (`copy/structure.ts`): what is a heading, a list or a cell of a table,
in which order all of it is read, and what is to be seen in a picture. A PDF has that in a tree beside its pages. The
new file gets one tree for the pages that are in it, in their order, written anew out of those of all its files. An
element comes along if something of it is on one of these pages. Of any other nothing is left, not even how many there
were. A page that is there twice has elements of its own each time.

What is said about all of an element would tell of a deleted page that it goes on to: the description of a picture, the
text that is to be read in place of a paragraph, the title of a chapter, how many rows a cell takes up. So as soon as a
part of an element is missing, it keeps only what holds for each of its parts, such as that it is a heading, and in
which language. Somebody then hears the words that are there, and not what was written for all of them. And only what
the standard has a name for is taken (`copy/element.ts`). Programs call things by names of their own and say in a list
what each of them stands for. The next file may mean something else by the same name, and a name can tell a lot. So here
each element is called what its name stands for.

An element with nothing in it does not say where it was. In a table it still counts: with one cell too few, the others
of its row are read under the wrong headings. So there it comes along, but only between things that are complete and
were next to it. In damaged files the tree goes in circles, or two elements have the same words. Each page has a list as
well that leads back to its elements, and that decides between them. Some programs mix up this list. Then an element
keeps the words that it says it has, and its description comes along only if all pages of the file do. A tree that makes
no sense stays behind, and the pages never do. The new file says that it is made for screen readers only if every page
is from one that says so, and with a photo in it, it does not. `tools/pdf-pages/test/structure.test.ts` has trees made
up by chance, and reads each new one a second time in the simplest way there is.

A photo has more of that inside it: who took it, where and when, who is on it, and a small picture that may still show
what was cut off since. A program that makes a PDF puts the photo in as it came from the camera, and no reader shows the
rest. So from a JPEG and a JPEG 2000 only the picture is taken (`copy/notes.ts`), byte for byte, with what says how its
colors are stored.

What several pages draw is in the file once, and each of them may show another part of it. Many websites save a page as
one tall picture that moves up from page to page, and a double page is cut in two by showing one half of it on each.
Whoever keeps one of these pages would keep the whole picture, with the parts from the deleted ones out of sight. So
before anything is copied, `copy/shared.ts` finds out what the kept pages show of it, and `copy/blank.ts` puts the
nearest pixels that they show in the place of all the others. What can be seen stays the same to the last bit, and so
does one more pixel all around it, because readers mix those at an edge with the next ones. The picture keeps its size,
so nothing moves and no seam appears, and rows that are all alike take up next to nothing. The masks of a picture are
done in the same way, each in its own pixels. Rows are read and written one after another, so a picture of 1200 by 30000
pixels, which is 108 MB unpacked, never has to be in memory as a whole, and meanwhile the page can draw and take a
click. What a kept page shows all of, such as a letterhead, stays as it is.

A JPEG is not unpacked to pixels for this, because packing it anew would cost some of its sharpness. It is stored in
blocks of 8 by 8 pixels, each as a color and how its pixels differ from that. `blankJpeg.ts` in `packages/image` follows
the codes from block to block. Those of a block that can be seen are copied bit by bit, and each of the others becomes
an even square in the color of the nearest one that can. So about ten rows of the deleted page stay next to the edge of
a kept one, and of their colors, where those are stored at half the height, up to 18.

This works for JPEGs and for pictures whose samples can be read right here, whatever their colors and however many bits
they have. In others (JPEG 2000, JBIG2, fax, damaged ones), and in texts and lines that several pages draw, the part of
the deleted page stays. Then the tool says on which pages, and asks before the file is handed over, because one that was
sent cannot be taken back. Such a page can be saved as a picture. It looks the same and carries nothing else, but its
text and its links are gone, so that is for the person to decide, and the file can also be had as it is. The same goes
for a page that cannot be read, if it has any of what a deleted one draws.

A kept page may also have such a picture where nobody sees it now: in a hidden note or one that is only for paper, in
how a button looks under the pointer, pressed or in another state, in its icon, or in a letter that is a small drawing.
Nobody could tell there what is missing, and readers do not agree on where some of it goes. So nothing is blanked, and
the page is named as well, unless a kept page shows all of the picture to everybody. How a note itself looks in another
state is its own: a box may be ticked on the deleted page and not on this one. And letters that are little pictures, as
a browser writes an emoji, go with their font.

The fonts of the kept pages would tell of the deleted ones too: which letters were on them and, by the numbers that many
programs give these, in which order they came up. That is often enough for a name. So would scans that are packed as
JBIG2 and share their shapes. Both are made anew as in [pdf-redact](#pdf-redact-redact-a-pdf), with `cutFonts()`,
`renameAll()` and `rewriteScans()`. That goes for each file by itself, and only if a page of it is left out. One whose
pages are all there, moved, turned or joined with others, has nothing to hide. So its fonts and scans stay as they are,
to the byte: here nothing compares the pages afterwards, and what is not touched cannot go wrong. Each download reads
the file anew, so a page that comes back with Undo has all of its letters. With one page left out, 300 full pages with
40 fonts take 0.9 seconds instead of 0.13 (measured in Node on 2027-01-02).

A font stays whole where nobody can say for sure what is written in it, and always if a field is filled in with it. If a
deleted page was written in it as well, the tool names the pages that have it and asks, as it does about a picture. It
does not ask if the font has more letters than can be written with it, as one may have that a form brings along: then
nobody has cut it down to those of a document, and it tells nothing.

An image gets a page of its own in A4, upright or on its side, and is saved as a JPEG with up to 2200 pixels on the
long side (`engine/photo.ts`). That is 188 for each inch of the sheet: small print stays readable, and ten photos still
fit in an email. A screenshot of a whole chat would be a strip a finger wide there, with a hundred pixels across. So an
image that is at least 2.75 times as long as it is wide is measured as pdf-compress measures such a page: by its width,
and a wide one by its height. Its page is as wide as A4 and as long as it takes. What is more than every browser can
draw at once is saved in several pictures, as in pdf-redact.

Limitations:

- What else is about a document as a whole is not carried over: the title and the author, the thumbnails and the own
  numbers of the pages, how a reader is to open it, and the word that it is fit for an archive (PDF/A) or for everybody
  (PDF/UA).
- Of what screen readers go by, all that only one program can read stays behind: its own names for things, its notes
  about them, and where one element refers to another. So does a tree with more than a million elements. A letterhead or
  another drawing that has elements of its own is in the file once, also if its page is there twice. Then it leads back
  to those of the first one only. A cell of a table that reaches over several rows is missing in those that are there,
  if it began on a page that is not.
- Files attached to a page or a picture without a mark are left out, and the tool does not name them, because no reader
  does.
- Illustrator and other programs that keep their own copy in a file open the new one as any PDF, without that copy.
- An electronic signature stays only as a picture, because it is valid for the whole original file.
- Of a picture that several pages draw, all that a kept page draws counts as shown, also where something else lies on
  top of it, or where a round shape or a layer that is switched off hides it.
- What a script says besides the names of fields goes along as it is written, also if it is about a deleted page. In a
  form that is not whole any more, or not the only one, some scripts are taken out that would have gone on working.
- A font that has to stay whole keeps the letters of deleted pages, for whoever takes the file as it is. And scans that
  lost the shapes that they shared take more room, up to 105 KB for a page of text.
- Images are scaled down to 2200 pixels on the long side. From twice as long as wide they keep more, and from 2.75 times
  up to 1600 on the short side. All of them are saved anew, also one that was a JPEG already.

### pdf-redact: redact a PDF

The person drags black boxes over what has to disappear. A box drawn on top of the text is not enough: the text stays
in the file and can be copied. So every page with a box is redrawn as a picture (`render.ts`): pdf.js draws it on a
canvas, the boxes are filled with solid black and the page is replaced by the picture. This way there is no hidden
text under the box, only black pixels. The color is solid for the same reason as in annotate: what is blurred can
sometimes be recovered. Before saving, the picture is read back from the canvas and every pixel under a box is checked
to be black (`engine/pixels.ts`): a browser that is out of memory may accept the drawing and keep nothing of it.

Whatever is drawn for a file is drawn on a canvas that is see-through (`seeThrough()`), also in `pdf-pages`. On any
other, Linux and Windows draw letters with coloured edges, which make them sharper on their own screen and nowhere else.

A box lies exactly on what it was drawn over, on a page of any size, and covers every pixel that it touches. The page
and its boxes are measured by the same two scales, one across and one down (`engine/raster.ts`): both sides of the
picture are in whole pixels, so the two are seldom quite the same, and on a long page that adds up.

For that, the page on the screen has to show everything where the file has it. pdf.js does not, with a pattern whose
cell is larger than the page: it draws only a part of the cell, and stretches that or lets the next one begin too soon.
A number could then be seen in one place, get a box there, and come out beside it. So `draw()`, which shows the pages in
all PDF tools, has such a pattern drawn cell by cell, each where it belongs (`packages/pdf/src/patterns.ts`).

A long page keeps its 200 dots per inch, too. All of its pixels at once are more than some browsers can draw, and more
than a phone has room for. So it is drawn and saved in several pictures, one below the other (on a wide page also side
by side), with only one of them in memory at a time (`partsOf()`). Each goes on for 8 millimetres under the next. If
they only touched, many programs would show a light line between them.

Nor does anything beside the box, or on any other page, tell what is under it: two files that differ only there give the
same new file to the byte. That does not come by itself. A scan has other pixels than the page and is made larger or
smaller to fit, and the browser then mixes the ones that lie next to each other. A letter is drawn a little bolder than
its outline. So along the edge of a box there would be traces, too faint to see, but enough to tell one digit from
another. A box therefore comes out larger than it was drawn, by one to two and a half pixels (less than a point), and on
a picture by as much more as its pixels are mixed on the way, which is seldom more than a point: `drawing.ts` looks on
while pdf.js draws and counts it (`engine/reach.ts`).

The new file is a new document (`engine/redact.ts`), not the original with pages swapped. So there is no way for it to
keep the old page, an earlier version of the file, or something that nothing refers to any more. Pages without a box go
through the shared copying from `packages/pdf`, the same as in pdf-pages, and stay text. What programs keep in them for
themselves does not come along: it may hold the pages with a box as well.

The fonts of these pages would tell something too. Most programs put only the letters that a document uses into its
fonts, and many number them in the order in which they come up. So the font of the second page would spell, nearly
letter by letter, a name that is covered on the first. `cutFonts()` (`packages/pdf/src/fonts/`) makes these fonts anew,
out of nothing but the letters that the pages without a box show, and numbers them by the order on these pages. What a
program counted over all its letters goes as well: the six capitals before the name of a font, the checksums, the box
around the letters. Codes that go by an encoding are the same in every document. They stay, and so do the names of the
letters, because macOS fits small letters to the dots of a screen by both.

This is for fonts with the outlines of TrueType or with the curves of PostScript (CFF and Type 1), with one byte or two
for each letter, and for those whose letters are small drawings (Type 3). Chrome writes the font of the system like
that. As a reader it never asks what such a drawing is called, and takes the codes for the letters. So the new font also
says in a table which letters it has, if it is known of all of them. Preview on a Mac finds nothing in any text whose
font says that its letters begin right at their line, so the box in a font file begins a little below it. A font that is
not in the file, because everybody has it, as Arial and Times New Roman in many files of Word, tells the letters by its
list of widths, and that is cut in the same way. A page without a box must not look other than
before, so whatever is not certain stays as it is: fonts of other kinds, damaged ones, and those of which nobody can
tell whether a code is a letter or only its number. So does a font that a field without a box is filled in with, because
whoever does that may need any letter of it. One that only covered fields name does not come along at all. If a page
with a box is written in such a font as well, the tool names the pages that still have it, unless the font has more
letters than can be written with it: then it was never cut down to those of a document. A box on such a page makes it a
picture.

A page asks for its fonts, pictures and patterns by a name, and the names tell as well. Chrome divides a font with many
letters into parts of 255, puts only those into the file that are needed, and calls each by the number of its object. So
on the second page of a Chinese document the names would say from which part the first letter of the covered one was,
and from how many others there were some. `renameAll()` numbers them anew, in the order in which the pages without a box
ask for them, and puts them into their lists like that. Lists from which the same drawing takes something get the same
names. Otherwise no two things are called the same, not even in different lists: Firefox shows PDFs with pdf.js as well,
and would take the font of a drawing for that of the page when somebody looks for a word or copies it. A form and its
fields refer to fonts by name themselves, so nothing in their lists is renamed.

Scans in black and white may share more than a list. Many programs that pack them as JBIG2 take the pages apart into
shapes, a letter or the stroke of a pen, and write each shape once for many pages (`/JBIG2Globals`). Then a signature
from under a box would be in the file with any other page. So if something that stays behind was made of the same
shapes, `rewriteScans()` (`packages/pdf/src/scans.ts`) writes the scans of the other pages anew: dot by dot as pdf.js
reads them, without any loss, and with nothing in them but their own dots. They take more room than with the shapes, 60
to 105 KB for a page of text at 300 dots per inch. As a fax that would be 100 to 150 KB, and deflated 140 to 210 KB. All
other scans stay as they are.

A page without a box can carry what is under one all the same. What several pages draw is in the file once: many
websites save a page as one tall picture that moves up from page to page, and a double page is cut in two by showing
one half of it on each. So `carriersOf` (`packages/pdf/src/copy/carriers.ts`) follows what the pages draw, however
deep: pictures, drawings, patterns, masks and whole contents. A page that has something from under a box in it, and
does not show that very place, becomes a picture too, and the tool says how many did. A page that shows the place as
well, to within a point, stays as it is, for otherwise one box over a letterhead would turn a whole contract into
pictures. Of a page that is now a picture, the check at the end reads only what the page does not cut away. It does not
know what lies under something else there, so it may still name the page for a text that nobody can see.

A page does not show what something else lies on. A tall picture cannot be cut where a page ends, so whoever wants
margins paints them over it, in white, and the last lines of one page lie under the margin of the next. So `stack.ts`
goes through all that a page paints on top of a thing: shapes, thick lines, pictures, drawings, gradients, patterns,
notes. If any of it touches the place, the page becomes a picture, also if it is see-through or on a layer. Letters,
single lines of up to a point and what is too pale to be seen leave the place in sight. What lies there in the same way
on the page with the box does not count either, and neither does a photo in the empty middle of a letterhead, because it
hides none of that. All of this comes from the drawing commands. The pixels would depend on what is under the box, so
whether a page became a picture would tell something about it.

The picture of such a page would still tell something. The browser brings all of a tall picture to the size of the page
and only then cuts off what the page does not show, so the first pixels of one page are mixed with the last ones of the
page before. `beyondOf` says where something from under a box goes on beyond the edge of what a page shows. That may be
the edge of the page, of one of two columns, of a picture that is cut to a part of the page, or of a white margin, also
where something see-through lies over it. The pixels there that it can reach, usually less than a millimetre of them,
get the color of the nearest ones that it cannot (`mend()` in `engine/pixels.ts`). In black they would be a line that
nobody has drawn. With a picture this happens as soon as pdf.js has drawn it, before anything else comes on top of it
(`drawing.ts`). So the lines and the words of a table on a patterned paper stay whole.

A page that stays text has been seen too, and nobody looks at it again. That it comes out as it was shown is not left to
the reading and the copying alone. Once the new file is made, `changedPages()` (`packages/pdf/src/changed.ts`) opens it
and the original, and compares what pdf.js would draw each of these pages with: all the commands, the lines of every
letter and what it stands for, the dots of every picture, and what the fields and notes say (`shown.ts`). Nothing is
drawn for that, since some browsers alter what is read back from a canvas. Nor are large pictures unpacked: in both
files a tiny one takes the place of each, with dots that stand for all the bytes of the large one (`swatches.ts`). A
page that has come out otherwise becomes a picture of what was shown, and the tool says how many did.

Measured on 2026-12-26 on a busy computer: with this, 300 pages are ready after 3.5 seconds instead of 2.3 in Chromium,
1.3 instead of 0.9 in WebKit and 5.9 instead of 5.1 in Firefox, and 100 MB of scans after 3.5 instead of 2.6 in Chromium
and 1.4 instead of 1.2 in WebKit. In Firefox the scans take about 3 seconds either way. pdf-pages and pdf-sign do
without this. With many pages it would take several times as long there as making the file, and nobody relies on having
seen everything that is in it. What they make comes from the same reading and copying, and their tests compare it like
this for every kind of damage. pdf-sign only looks whether all that was added can be seen (see
[pdf-sign](#pdf-sign-fill-in-and-sign-a-pdf)).

At the end the tool opens the finished file and searches it (`engine/check.ts`) for the text that was under the boxes
(`engine/hidden.ts`), and shows what it searched for. If the same text is somewhere else too (on another page, in a
field, in a comment), the file does not download by itself: the person sees where it is and can cover it there too, by
hand or with one button that puts boxes over all the places found (`engine/repeats.ts`). In a long file finding them
takes a while, and a box may be undone meanwhile. What was under it is then covered like the rest, and redo still brings
it back, together with the new boxes that are missing there. If the file's name contains it as well, the new file is
called `redacted.pdf`.

What counts as the same text is decided in one place for all of them (`engine/same.ts`). Spaces, hyphens and letter case
make no difference. A text of four letters or more is also found inside longer words. A shorter one would be there by
chance, so it has to stand as a word or a number of its own: "Иво" is not in "живота", and "482" is not in "14825",
"1 482 113" or "482.50". But "482 482" has it twice, whatever number that is. And what a box leaves of a number is no
longer that number: with one end of "482 113 482" covered, the 482 at the other end counts. In writing without spaces
between the words (Chinese, Japanese, Thai) and in Korean, where endings are attached to a name, two characters are
found wherever they stand. A single letter or digit is on nearly every page, so it is not searched for, and the tool
names it among what the person has to look for.

A name may go on in the next line. It is divided there, as "Александро-" and "пулос", or has a hyphen of its own, as
"Анна-Мария" has, and nothing tells the one from the other. That is why no hyphen counts. If it is the covered text that
is divided, it is searched for in one piece too, and then it does not matter which of the two parts the box is over. But
the next line of a text is not always the next one in the file. Many a statement of a bank is printed a line at a time,
right across the table, and the amounts stand between "Мария" and "Петрова". A page with such columns is read twice: by
lines, and by columns (`byColumns` in `engine/letters.ts`).

Nor does it matter which of several signs a letter is written with. People leave out the dots of "ё" and the accents of
Greek, capitals make "SS" of "ß", and a number can be written in the digits of Arabic or Hindi. And when a font has one
shape for two characters, Chromium puts into the file the one that Unicode lists first: in a contract printed from it,
"马" may be the radical "⻢".

A box is seldom exact. If it covers only a few letters of a word or a number, the whole of it is searched for as well.
If it catches a letter of the word beside it, or an ending such as "'s", so is the text without that.

Nor does a box always hide what it was drawn for. For the search, a letter is covered as soon as its middle is under a
box. But a thin line through a number, or a box that is a little too low, leaves enough of each digit to read it, and
nobody may be told that such a number is gone. So before the file is handed over, the tool looks whether anything of the
covered letters can still be seen (`ink.ts`). The person is told in the same place and in the same way as about the same
text elsewhere: what it is, and on which page. The file waits, and one button puts boxes over all of it.

Where the letters stand does not answer that. The room for a letter has space for accents and tails in it, so a box that
hides all of a word on the dotted line of a form would seem to leave a part of it. The page itself is asked instead.
pdf.js draws the covered letters on their own, and what is black in the new picture is taken away from them. On nearly
every page nothing is left then. Otherwise that place is drawn twice more, with these letters and without them, and what
changes is what can be seen of them. So the line under a word, the frame of a table, a photo, a stamp or the letters
above and below never count, and neither does a letter that nobody sees, such as white on white. The boxes that the
button puts go by what a font says of its letters, and not every font says the truth, so they are looked at in the same
way.

A box also goes over letters that it was not meant for, and those may stay in sight: a letter of the word beside it or
of the line below, or the huge ones of a "DRAFT" behind the text. A box that only just misses the middle of a line was
meant for it all the same (`engine/covered.ts`).

Measured on 2026-12-26 on 957 words in 22 printed documents in as many languages, 80 odd files and 99 documents of
macOS: of 3828 boxes that hid all of a word, 37 brought a warning. Each time something of what it named could really
still be seen, nearly always letters of another word that the box had caught as well. On a page with 20,000 letters and
200 boxes the file is ready as soon as before, and up to 0.6 seconds later if something sticks out from under every box.

Where exactly each letter stands is computed from the operations that draw the page (`engine/letters.ts`): pdf.js
gives the text in pieces and says only where each one starts and how long it is. These positions tell what is under a
box and where to put a new one. In fonts whose letters are little pictures, as TeX had them for long, the size of the
font says nothing of how large they are, so it goes by the pictures there.

pdf.js also gives less than it draws. It leaves out a line whose foot is beyond the edge of the page, all that a pattern
or a mask says, a drawing that it has met outside the page before, and the looks of stamps and signatures. Nobody would
learn that the name in a signature was not searched for. So every letter that is drawn and not among the text is read
from the drawing, in its place. Of the new file that is known for each page from the comparison with the original, which
reads the same commands: where more letters are drawn than were read, the check reads the drawing too.

It also leaves the pieces in the order they are drawn, and in Arabic and Hebrew that is
mostly from left to right, so they are put in the order they are read. The button reads the page and compares the text
in the same way as the check: with a gap wherever a box is, and then again with the new boxes on it, until nothing more
turns up. So it finds everything that the check found on a page. If all of that is covered already, it says so.

Limitations:

- A page with a box becomes a picture at 200 dots per inch, as from an office scanner: its text can no longer be
  selected or searched, and its links, comments and fields disappear. Pages without a box stay as they are, but for
  those that would bring along what is under one (see above).
- A page of more than two square metres gets fewer dots, down to 58 per inch for the largest that there can be. A chat
  that a phone has saved as one page, 5 metres long, still gets all 200 and weighs about 5 MB. A long page also gets
  fewer if there is a picture on it that is as long and has only one color, or more than 400 dots per inch: pdf.js draws
  all of such a picture at once. One that is 32768 dots long or more it makes half as large before it shows it, on the
  screen too.
- The same picture saved twice is known by its bytes. If a program saved it once more with fewer pixels, or packed it in
  another way, and a page without a box shows a part of that, the rest of it stays in the file.
- If something else already hid a place under a box, and hides it in the same way on another page, that page stays as it
  is, with what is hidden there. Nobody could see it on the page with the box either.
- What lies on top of a place on a page without a box may let it shine through, also in hairlines where it was painted
  piece by piece. The picture of that page then shows it as faintly as the page did.
- Letters on top of a place never count as hiding it, however large they are, because it can be seen between them. So a
  page stays as it is, with what is under them, also if they are full blocks (█) that leave nothing in sight.
- If a photo on another page lies over a part of the letterhead that is under a box, that page becomes a picture only if
  the letterhead has something there. So that much can be told.
- The picture is saved without loss (the pixels themselves, gray or color, packed with deflate) when that is lighter,
  and as JPEG otherwise. A page of text on a white background is of the first kind and weighs from a few dozen to about
  400 KB, depending on how dense the text is and whether there is color; as JPEG it would be two to three times heavier
  and with blurred letter edges. A scanned page or a photo stays JPEG, about half a megabyte. So the file may come out
  larger than the original.
- A scan that was saved as a JPEG keeps its dots in blocks of 8 by 8 or 16 by 16, and ink leaves faint marks all over
  its block. Where a box ends in the middle of one, those in the rest of it are a part of the original picture, and
  stay.
- A very coarse picture (fewer than about 35 dots per inch) that the file wants smooth comes out in squares if there is
  a box on it, or if what is under one goes on right beyond the edge of what the page shows. Smooth, it would be mixed
  from so far away that the box would have to cover the letters next to it.
- If a page shows a part of something in an outline that is no upright rectangle, through a mask, or again and again as
  a pattern, or if what lies on top of it is round or turned, or very many things, the pixels along that edge may keep a
  trace of what lies next to it, even if that is under a box elsewhere.
- The light noise that some browsers add when a canvas is read (see "Images") stays in the page's picture. Under the
  box, exact black is written.
- The title, the author and the rest of the metadata, the table of contents (bookmarks), files attached without a mark
  on a page, and the document's scripts are not carried over. An electronic signature stays only as a picture, without
  the signer's certificate. A file with a password is downloaded without the password.
- Neither is the structure for screen readers, which [pdf-pages](#pdf-pages-arrange-pdf-pages) takes along. A page with
  a box is a picture, in which a screen reader finds nothing, and the structure may say in words of its own what is
  under the box. On the other pages it finds the text, but not what is a heading and what is a table.
- A form that used these scripts, or a field on a page that is a picture now, does not do everything by itself any more.
  What works and what does not is as in [pdf-pages](#pdf-pages-arrange-pdf-pages), and here too the tool names the
  pages.
- If pages are missing in the file, the tool says so and works on those that are left. The new file is made only of
  pages that were shown, so nothing of a missing one is in it, also if parts of that are still in the original.
- What cannot be shown on a page (see [Damaged PDF files](#damaged-pdf-files)) nobody knows to put a box on, and it
  stays in the new file. The page on the screen has a note. The new file is also asked, and if there is something like
  that on a page without a box, the tool names the page and hands the file over only if the person wants it all the
  same. A page that has to become a picture is not made into one, or something would be lost without a word: then the
  file is not saved. Of a page that nobody has looked at, only the text is read for this. If it is a picture that is
  damaged there, the tool does not say so.
- A pattern whose cells are larger than the page and lie on each other by the thousands, so that it would take more than
  half a million steps to draw, is left out too. The page then has the same note, and is not made into a picture either.
- Pages without a box carry everything that is on them: comments, files attached with a mark (except those that are
  locked, see [Locked PDF files](#locked-pdf-files)), filled-in fields, invisible text from recognition (OCR), text
  outside the visible part of the page.
- A font that the tool cannot make anew still tells which letters were under the boxes, and maybe in which order. The
  tool names the pages that have it. It does not say what the number of the fonts tells: LibreOffice divides a font with
  many letters into several and fills them in the order in which the letters come up, so which ones are together on a
  page depends on those before it.
- The check searches for every line under the boxes, and separately for the long numbers and email addresses in it. It
  reads the text of the pages, the fields, the comments and the link addresses. Then it looks past them
  (`engine/unseen.ts`): at the strings in the file, such as the choices in a list, at what is drawn outside the visible
  part of a page or in a stamp, at attached text files, code and the descriptions of pictures, and at what is read out
  in place of a part of a drawing, if that has six letters or more. Texts of six letters or more are also searched for
  in names that somebody chose, as of a stamp, an ink or a choice in a form, and in every other stream. What is found
  there is reported without a page, and the button cannot cover it.
- Of what it cannot look into, the check does not say that the text is not there. The tool names it, with how many there
  are and on which pages: a file attached with a mark, data that a program packed by itself, and whatever is packed or
  written in a way that is not known here. A damaged photo is such a thing too, if nobody can tell the picture from the
  notes in it. An attached text file is searched, and named all the same, because it may write its letters in a way of
  its own, as a saved mail does. A box on the same page leaves all of this out. What is known to say nothing is not
  named: the shapes of a font, color profiles, functions.
- Text in a picture (a scanned page) is not seen, and the tool says so every time, whatever it has found. It does so for
  a file without pictures too: letters may also be drawn as lines, and those are not seen either. What was noted inside
  a picture stays, and is not seen, in two places where hardly any program notes something: in a scan that is packed as
  JBIG2, and in a photo that is written among the drawing commands of a page. In the second one, texts of six letters or
  more are found.
- What programs write for themselves does not count: dates, versions, font names, the words of the format and, for a
  short number, the names of fields ("Text12"), code, and the sizes and dates in descriptions.
- In a heading with its capitals set slightly apart, it cannot be told where a word ends. There the check would rather
  report one place too many: "Иво" in "Ж И В О Т А". The other way round, a short name with uneven gaps in it, "И во",
  may be missed beside words that have none.
- Each page is searched by itself. A name that begins at the end of a page and goes on at the top of the next one is not
  found, and neither is one that goes on in the next column, if the lines of the page are drawn across both.
- In writing without spaces nothing tells a name from the letter beside it. If a box catches one more, "王伟先" is what
  is searched for, and not "王伟".
- Where Arabic or Hebrew is mixed with other words in one line, a text that goes over several of them may be read in
  another order, and missed.
- A file does not always say which letters the shapes in its fonts are. Chromium leaves that out for the joined letters
  of Hindi, and in some fonts for those of Arabic and Thai. If such a letter is under a box, the tool shows it as "�"
  and asks the person to look for the text by hand. If there are some on a page that stays to be read, it names the
  page. The exact text is in the file too, beside the shapes (`ActualText`), but pdf.js does not hand it over. Now and
  then a file names the wrong letter, and nothing shows it: "रवि" may come as "रिव".
- Some files say it for no letter of a font at all. Mostly the numbers of the letters are then those that they have
  everywhere, and the text can be read. But some programs number them as they come, from 1 or from 33 on, and pdf.js
  would read "Иван" as `!"#$`. Such a font is known by its numbers, which follow one another without a gap, and its
  letters are "�" too (`packages/pdf/src/unnamed.ts`). If a program leaves gaps, they are taken for what they are not.
- And some files say it for every letter but the space: there is nothing to see of it, so their program did not mind.
  But then "Иван Петров" would be "Иван�Петров", and not be found anywhere. So what a file does not name is a space if
  there is nothing to see of it. The fonts that are made anew say so themselves, for the programs that do not look.
- The figures of an old style and the small capitals of some fonts have signs of their own, and are read as the figures
  and letters that they are. Any other sign that only a font knows is "�" in a word. On its own, or the same one again
  and again, it is taken for the dot before a line or a little picture, and not mentioned. A letter that the file calls
  a space, to keep others from copying it, is "�" as well if it has a shape.
- pdf.js 6.5 does not know what the fonts of TeX call the signs in formulas. It took their numbers for letters, and read
  "⌊x⌋" as "bxc". So a list says what they stand for (`packages/pdf/src/named.ts`).
- For the search, a letter counts as covered when its middle is under the box. Whether something of it still shows
  beside the box is asked of the page, but only if it is text. How much of a word a box leaves on a scanned page or a
  photo, the tool cannot tell, also where text from recognition (OCR) lies under it. It does not ask about a single
  letter that a box catches of a longer word, nor about commas and dots, but it never says of those that they are gone.
- The button for the other places covers the text as it is shown: for "Maria Petrova" it will not find "M. Petrova".
  It leaves a margin around the letters, measured from their shapes in documents in more than thirty languages. If a
  long flourish from a handwriting font sticks out, the tool says so and covers that too. On a scanned page with
  recognized text (OCR), the boxes land where that text is, not where the letter is in the picture. So the tool says how
  many boxes it has placed and asks for them to be looked over. Every page with such a box also becomes a picture.
- The width of the box hints at how long the hidden text is. And how much larger it came out than it was drawn can hint
  at a cropped picture or a repeated pattern under it.
- A page without a box whose content cannot be read stops the work, because it is not clear what it carries. The tool
  says which one it is, and with a box on it, it becomes a picture too, if all of it can be shown.
- The new file is made only if pdf.js (which shows the pages) and pdf-lib (which writes the file) find the same pages
  in the same order in the original. In a damaged file this may not be so (see [Damaged PDF files](#damaged-pdf-files)),
  and then the tool does not open it.
- In a tab in the background the work may take longer: the system gives it less of the processor.

### diff: compare texts

Compares line by line, and in the changed lines marks only the words that differ. `compare.ts` keeps the order and
pairs lines by similarity, so an inserted line does not upset the comparison below it.
Of two files dropped together, on the home page or in the tool, `order.ts` takes one for the old version: by the names,
if they say so (`old` and `new`, `v1` and `v2`, a date), and otherwise by the dates of change. A single file from the
home page goes into the box that is still empty, or else into the first. While a file is on its way to one of two empty
boxes, that is the other one.

"Ignore spaces" ignores all of them, as `diff -w` does: "10 %" is the same as "10%", and "1 000" as "1000". They still
show where a word ends, and each text is shown with its own. A line that is called changed always has something marked.

"Ignore upper and lower case" takes a text for the same as its capitals, in any language: "Straße" and "STRASSE", "ışık"
and "IŞIK", "Αθήνα" and "ΑΘΗΝΑ", which has no accent. Small letters stay what they are: "Maße" is not "Masse", and "που"
is not "πού". So SS is the same as ß and as ss, which are not the same. An equal key cannot say that: wherever two texts
could have the same capitals, `areSame()` looks at both.

Two lines that look the same and are not come out as one changed line. What differs has a frame, and some width if it
has none of its own. Below the line stands what it is, for example "no-break space (U+00A0)" or "Cyrillic". There nobody
takes it for a part of the text, it needs no mouse, a screen reader comes by it, and it is not copied with the text.
Lines and words are matched by their look, but what is marked goes by the characters alone, so nothing that differs can
pass for the same. Wide letters and digits, such as １２ and ＰＤＦ, are a difference too.

What nobody can see is called by its name where two lines differ in nothing else, whatever stands beside it, and so is
every mark with nothing else in it. Of more than twelve different characters in a line twelve are named, and three dots
stand for the rest. Some of these characters are at home behind the one before them: the zero width non-joiner in many
Persian words, the joiners in Hindi and in emoji, the sign that makes a heart red. In a word that is another one anyway
they are not mentioned (`AT_HOME` in `compare.ts`), but more of them than belong there are: a text can be hidden in
them. `test/named.test.ts` puts all kinds of such characters in all kinds of places, and `test/every-difference.test.ts`
compares thousands of texts made up by chance: if two differ, something is seen or named.

A letter such as é, й or 한 can be one character or several, and a Mac, a PDF and Windows differ in that. A few, such as
the Greek ά, Unicode simply has twice. To whoever reads it, it is the same letter, and it is not marked. A program can
tell the two apart, so the page says in a sentence that there are such letters, and in which lines.

Chinese, Japanese, Thai, Lao, Khmer and Burmese put no spaces between words, so there the browser's own dictionary
(`Intl.Segmenter`) says where a word ends. Every browser has its own, so in these languages the marks may differ a
little from one browser to another. Which lines belong together does not depend on the dictionary. Without one, in a
line of more than 10,000 characters, or when looking words up takes too long, single letters are marked instead.
Korean has spaces, so a line with Korean letters is cut only at them, even if it is Chinese that quotes Korean.

Two files that differ only in their line ends are not called the same, so this tool gets the text of a file with the
line ends it has (`keepLineEnds`). The box gives every line back with `\n`, so while a person types, `lineEnds.ts` in
the kit puts back what was there. New lines get the same line ends, and another text pasted over the file gets none of
them. A text that is dragged into an empty box has the line ends that it had in the other one. For the other tools
`readText` turns them into `\n` too, and a place in the text is then the same place in the box. If something else
differs as well, the page says so of the line ends in addition, with the lines, also if it is only the last one that has
none in one of the files. Nothing of it is marked, and whoever makes only the marked lines the same would still see
others changed in git.

Two files can have the same text and not be the same. `files.ts` finds out what is different about them, and the page
says it above the lines, because it is in none of them:

- **Only one starts with a byte order mark.** `readText` leaves it out of the text, where nobody would see it. But Excel
  does not read Cyrillic in a CSV without it, and PHP, a shell or `JSON.parse` fails because of it.
- **They are in different encodings.** In an old file nothing says which one it is in, so the page says what it was read
  as. If one of them has nothing but Latin letters without accents, digits and the usual signs, it is the same in all of
  them but UTF-16, and nothing is said.
- **Something else,** such as another broken letter that is shown as the same �. Then the page says only that the files
  are not the same, which it knows by their checksums.

What is typed or pasted is no file, so it has neither an encoding nor line ends of its own to speak of. A byte order
mark can come along with it. Then it is its first character, the same as the mark of a file on the other side, and a
difference in the first line if there is none. A screen reader hears of all this once, and not again with every letter
that is typed.

The table has the first thousand rows, and at its end a button says how many more there are and brings a thousand at a
press (`shown.ts`). Rows that somebody unfolds do not count, so they push nothing off the page, and they stay unfolded
while that person types: a new line moves the numbers of all below it in one text, and in the other one the rows keep
theirs. All rows stand in one `<tbody>`. With one for each stretch between two changes, 5,000 small changes in 30,000
lines held Firefox for 23 seconds and Safari's engine for 9, and again for a second at every letter typed (measured on
2026-12-27).

The comparison has two seconds. If they are not enough to find out what the two texts have in common, the page says that
they are too different. After that they go into detail, and the clock is looked at before every line: once the time is
up, the lines that are left are shown as removed and added, or marked from start to end. A line can be as long as a
book, so there is no telling how long the next few of them take.

Two texts with more than 6 million characters together are compared in steps (`compareLarge()`). What is the same in
both to the last character is passed over without a look at its lines. Around a difference a thousand lines are
compared like those of any other text, or four times as many, and so on, until ten in a row are the same again. With
one changed line in 100 MB, that takes one to two seconds, together with reading the second file. The two seconds are
then for each such place, and after twenty for all of them the page says that the texts are too different.
`test/large.test.ts` compares the outcome with that of `compare()`.

A JSON as a program writes it is a single line, and with an object for each word in hundreds of megabytes the tab would
close. So of two lines with more than 6 million characters together only what is between the first difference and the
last one is compared by words (`compareMiddle()`). And of each line in a large text the table shows no more than about
10,000 characters: what has changed, and a little of what is beside it, with "…" for the rest.

Each line is read in its own direction, whatever that of the page is. Chromium and Firefox scroll a text box only to the
side where the lines end that are read like the page, and nobody would see the end of a long one that is read the other
way. So a text with a line in Arabic or Hebrew wraps, and in the Arabic interface every text (`direction.ts` in the
kit).

### json: format and check JSON

Has its own parser (`parse.ts`) instead of `JSON.parse`: it says where and why the text is broken, keeps numbers
exactly as they are written (`JSON.parse` rounds the long ones) and warns about repeated keys.

It goes through a text once, and keeps only what it finds wrong and where long objects and arrays end. What is in one
of them is looked up in the text when somebody unfolds it (`JsonGroup`). With a string and an object of its own for
every value a text took ten times its size in memory. Now it takes none, and a file of 500 MB is open after 5 or 6
seconds in Safari's engine, 8 in Chromium and 10 to 17 in Firefox (measured on 2027-01-02). The keys of an object are
remembered by their places, in an array of plain numbers. If a browser has no room for a larger one, it says so and the
page can tell, but when its memory for strings and objects is full, it closes the tab. `test/random.test.ts` compares
what is found in this way with what `JSON.parse` makes of the same text.

A document or a photo can be kept as text in a JSON. So a row of the tree shows no more than 250,000 characters of a
value, and 10,000 in a large text. "Copy value" gives all of it.

A byte order mark at the start is no mistake: whoever writes JSON must not put one there, and whoever reads it may pass
over it ([RFC 8259](https://www.rfc-editor.org/rfc/rfc8259#section-8.1)). Many programs do not, and refuse the file. So
the JSON is valid, and a note says that the mark is there. What is copied or downloaded has none. The same RFC wants all
JSON in UTF-8. A file in an old encoding or in UTF-16 is read all the same, and a note says what it was read as.

The line and the column of a mistake are the ones a person sees in the box: an emoji is one character, and a byte order
mark at the start is none. `showInText` in `packages/kit` brings the place into view, because most browsers do not
scroll to marked text by themselves. Safari can leave a line of many thousand letters blank if there is an emoji in it,
and then only the excerpt beside the box shows the place.

What cannot be seen, or only looks right, is called by its name: a no-break space from a web page, the Cyrillic е in
`true`, the wide comma of a Chinese keyboard. Where only a space can stand, one press makes ordinary spaces of all such
characters. `ordinarySpaces()` finds them by the same rules by which the text is read, between its parts and up to the
next other mistake. After that nobody can tell what is inside quotes, and there every character has to stay as it is.
What cannot be seen inside a number or a word is not meant as a space: a space there would make two of what looks like
one. So the page only says what it is, and that it has to go.

Undo takes the press back in one step (`replaceInText.ts`). A browser sees to that only where the cursor is, so the box
gets the focus. The page stays where it is all the same, and a phone does not put its keyboard over it. Chromium and
Safari put text into a box line by line, which takes time that grows with the square of the lines: 12 seconds for 4,000
of them (Chromium, on a busy computer, on 2026-12-26). As HTML the same text is there at once, so they get that.

The box reads from the left in every language, also while it is empty, and only the hint in it goes by its own letters.
If the box turned round with the first letter, Firefox would forget what can be undone, and nothing would bring back a
text that was deleted by mistake. When the language is changed to Arabic or from it, the whole page turns round, and
there Firefox does forget it. The text itself stays.

An Arabic or a Hebrew word draws the signs and the numbers beside it over to its other side, and after such a key -12.5
would read "12.5-". So in the tree, in a path, in the formatted text and in the excerpt with a mistake every text with
such letters has an element of its own (`inOrder.tsx`, `Tree.tsx`). It is read in the direction of its first letter.
Everything around it is read from the left, and so are the escapes in it. Unicode has marks for the same purpose, but
they would be copied along, and what is copied has to be the text and nothing else. In the box nothing can be set apart,
and there the signs stand where the browser puts them.

Parsing and showing a large text takes a while, and typing does not wait for it. A button that is pressed before the
page has caught up goes by the text in the box, and not by the one that is still shown. `parseLater()` parses each text
once, for the page or for the button, whichever comes first. If it is no JSON any more, nothing is handed over, and the
page says what is wrong with it. With every change in the text the selected row goes, so its path and value are not
copied either.

"Formatted" and "One line" show only the beginning of a large text, and "Show more" adds to it. All of 5 MB at once held
the page for up to half a minute, at the press and again at every letter typed. "Copy" and "Download" write out the
whole text when they are pressed, whatever is shown.

A long line is hard on a browser wherever it stands, also in a row of the tree and in diff. One text of a megabyte, in
Bulgarian and English, held Chromium for 10 seconds and Safari's engine for 36 (measured on 2026-12-26). So the tools
put it on the page through `pieces()` from the kit: in text nodes of about five thousand characters, with a `<wbr>`
between them. The `<wbr>` keeps Chromium from taking the nodes together again where a font has no letters of the script,
such as Arabic or Hindi. It also lets a row end there, so a node ends only where one can end in any case: after a space,
before the bracket of the next item, or between two Chinese characters.

Marks are hard on Safari where a line has no place for a row to end, as with no-break spaces: for each row it looks
through all the marks that are left. Ten thousand of them in one line held it for two seconds, and at the width of a
phone for fifteen (measured on 2026-12-27). So in diff a row can end after every 250th mark (`diff.module.css`).

A click in the tree moves nothing in it, or a second one would meet another row. So the line above it, with the path of
the selected row and the buttons that copy, is there from the start and always as high (`SelectedRow.tsx`). With no row
selected it says what a click is for. A path that needs more than its two lines is shown from its end, and can be
scrolled. For the same reason the box does not give up any of its height on a narrow screen when a row is unfolded, and
a button that says for two seconds what came of it, "Copied" or "Failed", stays as wide as it was.

If a key is repeated in an object, programs take its last value, and that is where a path leads. The rows before it have
none, and neither has what is in them. The line above the tree then says so, and only the value can be copied, which is
that of the row that was clicked (`selection.ts`).

A key is called by its name, but one that nobody could see all of is called what JSON writes for it: `""`, `"name "`,
`"first\nname"`, `"id\u200b"` (`names.ts`). That goes for the tree, for a path, and for whatever the page says about a
key.

In the tree a value is shown as it reads. If there is something in it that nobody can see, such as a space without any
width in a number that is found nowhere, its code stands beside it in a frame (`withCodes()` in `inOrder.tsx`). The
stylesheet draws the codes, so they are not copied with the text. A no-break space in a value gets none: French
sentences are full of them.

### annotate: mark up an image

Every mark is an object (`shapes.ts`) with coordinates in pixels of the original image. `draw.ts` draws both the
screen and the finished file, so that the two do not differ. The finished file is drawn anew and carries no data from
the camera, such as the location. HEIC and SVG open in every browser (see "Images" and "Drawings" above).

For text, one routine is not enough: which letters it gets depends on the language of the page, be it the one from the
menu or the one that a browser translates into. 直 is written one way in Japan and another way in China, and in Firefox
even Arabic gets another font. A canvas has its language from the page, and outside of it none. So the one for the
finished file is put into the page, out of sight, while it is drawn (`inPage` in the kit), and so are the one that
measures text and, in pdf-sign, the one for a typed signature.

How large marks are goes by what is seen of the picture (`sizes.ts`). Arrows, frames, numbers and letters have three
sizes, and each is a multiple of a unit that follows from the longer side of the picture. On a small screen the unit is
also large enough for medium letters to be readable there. After a crop, new marks get the unit of what is left, as if
that had been opened by itself: with the one of the whole photo, four letters could fill half of it. Only where the new
one would be less than a quarter smaller, the old one stays, because marks of one kind that differ just a little look
like a mistake. Turning the phone changes nothing.

A mark keeps the unit that it was made with, also when the crop is taken back, and for this mark the three buttons stand
for the sizes of that unit. So "Thick" makes every mark thicker than "Medium" does, and two arrows from before the crop
can always be made alike again.

A text that comes to the edge of the picture goes on in the next line, as in pdf-sign (`withRoom()` and `settle()`). If
it is too high for the picture, it gets the next smaller one of the three sizes, and if that does not help either, the
tool says that the end is missing. A canvas breaks no lines, and does not find out by itself which way one is read.
Firefox can be told only since version 126, so `drawText()` puts two marks around a line of Arabic or Hebrew that have
the same effect everywhere.

What is pasted into a text is cleaned at once, here and in pdf-sign (`typed()` and `plainLines()` in the kit). A tab
becomes four spaces, whatever another program ends a line with becomes an ordinary line break, and soft hyphens go. In
the box for typing, browsers show these in another way than on a canvas: a row copied from a table had two lines in
Firefox while it was open, and one as soon as it was drawn.

A photo is saved as a JPEG, because as a PNG it would be many times heavier, and a screenshot as a PNG, because a JPEG
takes the edge off small letters, above all colored ones. What tells them apart is whether the file has already lost
something to take up less room (`isLossy()` in `packages/image`). A JPEG, a HEIC and most WebP and AVIF files have, and
what a JPEG of good quality takes away after that cannot be seen. A PNG, a GIF, a BMP and a WebP packed without loss
have not, and lose nothing here either.

The rest do not tell: an AVIF that keeps the color of every pixel, which may be a photo or a page full of colored
letters, and rarer kinds such as TIFF, which only Safari opens. Of these the browser makes both types, and a PNG is
saved unless that one is more than three times as heavy as the JPEG and as the file that was opened (`renderImage()`
in `draw.ts`). The others are not weighed like that: it takes several times as long as the JPEG alone, and an image
near the limit could change its type with every mark.

An iPhone writes HEIC files with nothing around their subject, when a person lifts it out of a photo. So a photo too is
saved as a PNG if anything in the finished image is see-through. If that part is cropped away or hidden, it is a JPEG
again. The clipboard always gets a PNG.

If the browser has no room for the image at full size, it is downloaded and copied scaled down to a size that works in
every browser, with the marks in their places, and the tool says so. If there is no room for that one either, there is
an error and not an empty file. A cropped part that fits comes out at full size. For the same reason, a very long
screenshot may look less sharp while it is being marked up: otherwise the editor would stay empty or crash.

"Hide" covers with one solid color, not with a blur: the original can sometimes be recovered from blurred text. Two
images that differ only under a box come out the same, bit for bit (`cover.ts`). So the box does not get the average
color of what it hides, which would give some of it away: whoever knows the form could try every PIN until the color
matches. It gets the color of what can be seen around it, and it covers every pixel that it touches. An image that comes
out scaled down is covered first, while it still has its full size: scaling mixes neighboring pixels, and the ones next
to the box would get a tint of what is under it. What is cropped away leaves no trace either.

To the keyboard and to a screen reader, a canvas is one picture. So over every mark lies an element of its own
(`ShapeLayer.tsx`), with a name and with buttons for its corners or for the two ends of an arrow. The pointer goes
through them, to the canvas. Esc leads from a mark to the toolbar and leaves it selected: its color and its size are
chosen there. Only the pen needs a pointer: what it has drawn can be moved and deleted with the keyboard, but not drawn.

### resize: scale down and convert images

Turns images into JPG, PNG or WebP and shrinks them to a given file size or to a given long side.
When the file has to fit a limit, `fit.ts` lowers the quality first, but only until it starts to show, and only then
the dimensions: a large image at slightly lower quality keeps more than a small one at high quality. Saved again in
its own format and size, an image may be lighter already than what is made of it here. Then its picture is taken out of
its file as it is, and loses nothing (`barePicture()`, see "Images"). Images are processed one at a time, because each
takes up memory for all of its pixels. Several finished images are downloaded in one ZIP, without compression: the
images are already compressed.

A limit can be typed together with its unit, as any of the languages writes it: "2 MB", "500 кБ", "1200 px". The list
beside the field then shows which unit was understood. Only the units that the form itself offers count (`splitUnit()`
in `packages/kit/src/numbers.ts`). A limit that cannot be read, such as "2 GB" or "1 5", is answered in words under the
field, and until it is put right nothing is made or handed over: a file made without the limit would pass for one that
keeps it.

Limitations:

- The new files do not carry the camera's data: neither the location nor the date the photo was taken.
- Of an animation (GIF, PNG, WebP, AVIF or HEIC), only the first frame remains, and of a drawing (SVG) that moves, only
  one moment. Its row says so.
- Colors become sRGB. An image in Display P3 loses its most saturated colors.
- Not every image can be taken out of its file as it is: not one that moves, that a note turns, or that has other colors
  than sRGB, no WebP that can be seen through, and none with something in it that is not seen. Saved again in its own
  format, such an image may come out heavier than it was, and smaller if there is a limit, even one that it was within.
  A PNG seldom does, because most programs do not pack it as tightly.
- Sizes are in thousands, not in 1024s: 1 MB is 1,000,000 bytes. This way the file also fits where the limit is counted
  the other way.
- WebP is offered only if the browser can save it.
- The browser limits how large an image it can save (Safari on an older iPhone: about 16 megapixels; WebP: 16,383
  pixels per side). A larger image comes out scaled down to a size that works in every browser, and its row says why.

### pdf-compress: make a PDF smaller

The person sets a limit ("up to 2 MB"), and the tool finds by itself the gentlest settings with which the file fits
it. Only the images in the file are saved anew. The text, fonts and drawings stay as they are, so the text can still be
searched and copied.

Before an image is touched, everything comes off that costs nothing, and sometimes this alone is enough
(`engine/compress.ts`). Whatever the document no longer refers to is thrown away: the images of pages taken out with
another program, and the remains of earlier versions of the file. No reader shows them, but they take up space. This is
shared with pdf-sign and pdf-pages (`packages/pdf/src/write.ts`). What is there several times is kept once
(`packages/pdf/src/same.ts`): a program that puts files together often leaves every page a font, a logo and a letterhead
of its own, all the same. And whatever is packed loosely is packed again (`engine/pack.ts`). Some programs do not pack
at all, old ones write letters, runs or LZW, and macOS and iOS pack every PDF in haste: such a file gets 5 to 25 %
smaller. The same bytes come out of it afterwards, so every reader shows, prints and finds the same. It stays that way,
and quick, by a few rules:

- Only what pages are drawn with is taken together, and only if everything that it leads to is the same as well, to the
  last byte. A page, a note, a field, a layer or a part of the structure is told from another by which object it is. So
  these stay apart however alike they are, and so does a drawing that the structure finds by its number.
- What a font says of itself as a whole goes only to fonts that are the same in everything else. Firefox shows PDFs with
  pdf.js too, and can take two fonts that share it for one. Japanese letters in lines that go down had moved like that.
- A stream says in its second byte how much effort went into packing it. If it was the usual effort, packing it again
  would gain about 1 %, so it is not even unpacked.
- A stream that is damaged or breaks off stays byte for byte, because each reader makes something else of it. So does
  one that is packed in a way that is not known here, and one whose content is in another file.
- What is packed with Brotli is packed with Flate before all of this (see [damaged PDF files](#damaged-pdf-files)), and
  that takes more bytes. If the file does not get smaller because of it, the tool says so, as of any other.
- So does what the file says about itself (XMP). Programs look for it without knowing PDF, and in an archive (PDF/A) it
  must not be packed.
- An image that is packed as JPEG, CCITT, JBIG2 or JPEG 2000 stays as it is, and only what is around it goes.
- An image with a `Decode` stays packed, even if it takes fewer bytes as it is. If that one reverses the samples, pdf.js
  does so in the file itself unless they are packed, and the second page with the image shows the negative of it.
- It is the browser that packs (`CompressionStream`). The result is about 5 % smaller than with the packer that comes
  with pdf-lib, and the page does not stand still meanwhile. No more than a gigabyte of one file is unpacked, and no
  more of an image than its pixels take: a few kilobytes may hold far more than that.

If that is not enough, the next thing to go is what programs keep in the file for themselves (`PieceInfo`), before any
image gets coarser. No reader shows it. Illustrator puts its whole drawing there, and Photoshop all of the layers: in
the 134 drawings from Illustrator that come with macOS it takes 73 % of the bytes. But whoever wants to go on with a
drawing needs it. So it is left out only if the file fits into the limit without it, or gets at least a twentieth
smaller, and the tool then says so. The small images of the pages that some programs add (`Thumb`) stay: they take 1 to
3 %.

Among the remains that are thrown away is the old list of objects of a locked file, which says that the file is locked.
If it stays in the unlocked one, every reader opens the file, but pdf-lib takes it for locked and refuses. Our files do
not carry it, but other programs make such files. So all PDF tools ask pdf.js whether the file is locked
(`packages/pdf/src/open.ts`), and not pdf-lib.

Which images are saved anew is decided by `engine/pictures.ts`: those in gray, in RGB or in the four inks of a printer
(CMYK), also through an ICC profile or calibrated (`CalGray`, `CalRGB`), and those that pick such colors from a
palette. They may be a JPEG, or packed without loss: with Flate, LZW or RunLength, written in letters, in several of
these ways one after the other, or not at all. Their samples may have 2, 4, 8 or 16 bits. What each sample stands for is
worked out in `engine/colors.ts`. The new image holds bytes in the same color space, or in the one of its palette, so
its colors mean what they meant before. The browser writes JPEG only in RGB, so gray images and inks are saved with an
encoder of our own (`engine/encode.ts`). It would also read a JPEG in inks as RGB, by its own idea of the inks, so these
are read by the decoder of pdf.js, and so are masks that are JPEGs. It is several times as large as the rest of the
engine and is fetched only for a file that needs it (`engine/decode.ts`). The browser also rotates the image according
to the camera's note and converts its colors according to the profile in the JPEG itself. In a PDF neither of these
applies, so those notes are removed before the browser sees the image (`engine/jpeg.ts`).

Of an image seen through a mask, each pixel counts for as much as it shows when the image is scaled down
(`engine/shrink.ts`), and the parts that are not seen get the colors next to them. They are usually black, and that
would come out as a dark rim around what is seen. The mask itself is not touched. If it is packed as CCITT, JBIG2 or
JPEG 2000, it is not read either, and the image is scaled like one without a mask. Where another color was mixed into
the image beforehand (`Matte`), the reader takes it out again by the mask, pixel by pixel. So such an image keeps the
color and all its pixels, and only its quality falls.

An image has to look the same as before in every reader, and readers do not agree on everything. Every way of storing
samples that is taken here was drawn before and after by the readers of Firefox (pdf.js), Chrome (PDFium) and macOS
(Preview, Safari), on 2026-12-25 with Chromium 158 and macOS 27. Where one of them goes its own way, a new image could
look the same as the old one only in the others, so the original stays:

- a `Decode` that is too short, takes only a part of the range or reverses only some of the colors;
- reversed samples of 2 or 4 bits, which macOS misreads in gray, and a palette asked in any other way than the usual;
- samples of 4 or 16 bits that are stored as differences (the TIFF predictor);
- an entry under its short name (`D` for `Decode`), by which pdf.js goes in any image, and `DecodeParms` in a list while
  `Filter` is not in one, or the other way round, which pdf.js passes over. What the others do has not been tried;
- an image with a hard mask (`Mask`) and something in the place of the soft one that is none. pdf.js looks at neither
  then, and shows what would be hidden;
- an image whose mask does not say how large it is. To pdf.js it is as large as the image then, so with a smaller image
  it would be another mask. And one with a hard mask that says it has more than one bit to a dot, for pdf.js believes
  that;
- a JPEG with the mark of JFIF in which that of Adobe, or the names of the parts, say that the colors are stored as red,
  green and blue. A browser goes by the first and pdf.js by the second. The others have not been tried either;
- `CalRGB` in a palette, reversed or with 2 bits. Chrome heeds the calibration there, but not in plain bytes, which are
  what a new image holds;
- a soft mask (`SMask`) of another size than its image, unless the image is a JPEG already. macOS draws such a mask as
  it is, but gives that of a JPEG only as many pixels as the JPEG has. In a scanned page the letters may be cut out in a
  mask that is much finer than the colors behind them, and nobody could read them any more. For the same reason the edge
  of a cut-out gets softer there along with an image that loses pixels.

These stay as they are too:

- Images with 1 bit per pixel: scans in black and white (CCITT, JBIG2), stencils, masks. They are nothing but edges,
  which JPEG is worst at, and they take little space already.
- JPEG 2000. It describes its colors inside itself, of the browsers only Safari can read it on its own, and there is
  less to gain: at the same size it is closer to the original than a JPEG.
- Images in which one color is made see-through (`Mask` with a list): no color comes back from a JPEG exactly.
- Images in a drawing that other things are seen through (the `SMask` of a graphics state). Their shades say how much is
  seen, as in the mask of an image.
- Lab and special inks (`Separation`, `DeviceN`), a JPEG for which the PDF says how its colors are stored
  (`ColorTransform`), samples of 2 bits that are stored as differences, and images written among the drawing commands of
  a page. They are rare or small, and have not been tried.

An image that is not whole stays as it is too: a JPEG that was cut off, or fewer samples than its size calls for. A PDF
reader shows the part that is there, but a browser may make a black image of it (see [Images](#images)). The same goes
for an image whose mask is not whole, and for samples that point past the end of their palette, which Chrome shows black
and others in its last color. These are counted apart from the ones that the browser could not manage, and if the limit
is not reached, the tool says how many they are.

How many pixels an image needs depends on how large it is shown. `engine/shown.ts` walks through the content of the
pages and measures each image against a sheet as wide as Letter and as tall as A4, onto which its page is fitted. The
page size in the file is no measure: a phone makes the page as large as the photo, sometimes over a meter.

Nobody reads a page that is much longer than a sheet as a whole. Fitted onto one, a chat or a web page that was saved in
one piece would be a strip a finger wide. It is read piece by piece, so its width fills the sheet, and of a wide page
its height (`unitOnSheet()` in `packages/pdf/src/sheet.ts`). The line is where a page is as long as two sheets, one
below the other: 2.75 times as long as it is wide. A slide, a page in Legal and all that a phone has on its screen are
shorter and are seen whole. So that a hair more of length does not double what the images keep, the width begins to
count before that, and more and more, from almost twice as long as wide.

If an image is shown in several places, the largest one counts. Where that cannot be measured, it is taken to fill a
sheet: in a note or a field, in a pattern, in a letter of a font, and on a page that cannot be read.

The settings are arranged as a ladder (`engine/levels.ts`). First the quality falls, from 0.9 to 0.6 at no more than
300 pixels per inch, and only then the pixels, down to 72 per inch: as in `resize`, a large image at slightly lower
quality keeps more than a small one at high quality. The search is for the gentlest step with which the file fits. For
each step that is tried, the images are gone through once, and the pass is cut short as soon as it is clear that the
step is not enough. Which step comes next is computed from the last two passes: they show how much one step takes off
with this particular file. Two or three passes are usually enough. The search stops when the file is under the limit and
no more than a fifth below it, when it is known that the neighboring gentler step is not enough, or after five passes,
if by then there is a file under the limit. What room there is for the images is known from writing the file without
them. Their palettes are not in it then, for a new image does without one. An image is replaced only if the new one is
at least a twentieth lighter: a step that is no coarser than the image itself gives back almost the same bytes and is
not worth the loss.

The limit itself is typed and read as in [resize](#resize-scale-down-and-convert-images).

Several PDFs stand in a list, as in `resize` (see "Several files in a list"), and the limit is for each of them. That is
what portals ask for. With one limit for all of them together, each file would have to be made anew whenever another one
is added or taken away. Whoever sends them in one mail sees above the list how much they take together. A single PDF has
the page to itself. Once there were several, the list stays until it is empty, so that nothing on the page jumps when
one is taken away.

All of them are opened before the first one is made smaller (`nextOf()` in `files.ts`): that is quick, and whoever has
to type a password, or to ask for a file that is not damaged, hears of it at once. A password is asked for in the row of
its file, when the person wants to type it, and the others do not wait for that.

The archive holds every file that could be opened. Those that are small enough already, or cannot get any smaller, are
in it as they came, beside the new ones, which are called `-small.pdf`: whoever sends it off should not have to notice
that one is missing. Before that they are read once more, and if one is not on the disk any more, its row says so.

Limitations:

- If the file is large because of text, fonts or drawings, the limit may not be reached. The tool then gives the
  smallest it can and says how much of the file does not depend on the images. It never gives a file larger than the
  original.
- It does not go below 72 pixels per inch and quality 0.6: small text in a scan stops being readable.
- A large poster is measured as a sheet, and a long banner as several, so their images come out coarser than they need
  to be for printing at full size.
- A long image that stands on a page of the usual shape, as a strip a finger wide, is measured as it stands there, and
  whoever enlarges the strip to read it finds less than before.
- An image in a note, a field, a pattern or a letter of a font keeps as many pixels as if it filled a sheet, however
  small it is there.
- An image that is saved anew loses the camera's notes and its own color profile in the JPEG, and one that stays as it
  is keeps them. The profile written in the PDF itself stays.
- A file with a password is downloaded without the password. An electronic signature stays in the file, but is no longer
  valid. There is a message for both.
- PDF/A: a PDF/A-1 file is saved without object streams, as the standard requires (pdf-lib does this itself), but
  whether the result still conforms to the standard has not been checked with a validator.
- XFA forms and Word files do not open.
- Sizes are in thousands, not in 1024s, as in `resize`.
- Memory: the browser keeps a copy of a single file, so that a new limit can start from it also when the one on the disk
  is gone. Of several it keeps none, because a phone may not have the room: each is read again when its turn comes, and
  only what was made of it stays. So many take little more than one: in Chromium on a computer, a scan of 23 MB took the
  page to 228 MB, and ten of them to 263 MB. While the tool works on a file, it is held twice at the start (as read, and
  written anew without loss), later once. Separately, each image, while it is being scaled down, sits unpacked at 4
  bytes per pixel, and several times over: an A4 page at 300 dpi takes 100–200 MB, however small the file is. A 60 MB
  scan with 40 such pages reached 300 MB. This was measured on a computer and outside a browser, and for a phone it is
  an estimate: a very large scan may not get through there. An image for which there is not enough memory stays as it
  is, and the tool says that it did not manage all of them.
- A JPEG has room for about 65,500 pixels along a side. A longer image, such as a scan of an endless roll of paper,
  loses those above that along this side even at the mildest setting.
- It works in the page itself, and only in Chromium does a worker make the JPEGs. While a large scan is being processed,
  the screen responds with a delay: about half a second on a computer, two seconds if the scan is in inks, and more on a
  phone. How long the document is makes little difference: 40,000 objects are read and written in steps of less than a
  tenth of a second.
