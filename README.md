<p align="center"><img src="build/icon.png" width="128" alt="Billerbook icon"></p>

<h1 align="center">Billerbook</h1>

<p align="center"><b>Lay out photo books fast. Print them anywhere.</b><br>
Open source · native macOS app · works with Lightroom Classic, Capture One or any folder · print-ready PDF for every print shop · MCP server for AI assistants</p>

<p align="center">
  <a href="https://github.com/tillheidrich/billerbook/releases/latest">Download for Mac</a> ·
  <a href="https://billerbook.heidrich-digital.de">Website</a> ·
  <a href="docs/mcp.md">AI / MCP</a> ·
  <a href="#deutsch">Deutsch</a>
</p>

![Billerbook editor: a spread of Botanical Stories with the running head from the master page](docs/images/editor.jpg)

*Billerbook* is Low German for picture book. It is the tool I wanted after years of the same routine: pick photos in Lightroom, lay them out in Lightroom's Book module, export a PDF that never quite matched the printer, fix it in InDesign, and fight every crop by hand. Billerbook does the whole thing in one place and writes the PDF the print shop asks for.

## What it does

**One photo pool, several books.** Make the big hardcover for yourself and a shorter portrait softcover for the family from the same photos. Every thumbnail shows which edition already uses it, and the *Missing here* filter lists what is still left out, so the year in photos is actually complete.

**Templates that look like a real photo book.** Fifteen book templates set fonts, text styles, page colour, cover and the rhythm of the pages in one step. Monograph, Year book, Gallery, Botanical, Travel journal, Wedding and a Christmas year review; four in the manner of well-known photo books without copying any (Reportage, Chronicle, Cinematic, Backstage) plus Street; and the classic lab styles Classic photo book, Collage and Memory book. Apply one to a finished book and the photo-book pages take its rhythm while your grids and free frames stay; or let it lay out the pages again. The preview uses your own photos before you apply anything.

**Layouts that adapt.** 60 page and spread layouts, all calculated from the page size. Copy a landscape hardcover into a portrait softcover and the pages re-flow instead of breaking. The auto grid keeps every photo's aspect ratio, so 3:2 photos are not squeezed into square templates.

**The layout panel knows your photos.** It opens with the layouts that fit the photos on the page (fewest cropped photos, most of the page used), then every arrangement of the auto grid, then all layouts filtered by number of photos. Spread layouts are offered on right pages too and go to the left page of the opening. Drag single pages or whole spreads in the strip; spreads stay together and no photo is lost.

**Cropping without the fiddling.** Pick a crop ratio like in Lightroom (original, 1:1, 4:5, 3:2, 16:9, panorama), drag inside a photo to move the crop, scroll to zoom. `F` switches between *fill the frame* and *show the whole photo*. `V` turns a photo into a full-bleed page. `Space` tries the next arrangement for the same photos. Smart crop finds the subject (saliency detection) and centres it before you touch anything. Portrait photos on landscape pages get the full page height.

**Photo-book layouts.** Plates set in the Van de Graaf canon (inner and top margin one ninth of the page, outer and bottom two ninths), a small photo in a lot of white as a pause, a diptych across the gutter, a full-bleed left page next to a white right page, chapter openers. They follow the conventions of printed photo books, not of photo-lab templates.

**Free frames when you need them.** Turn any layout into free frames. Drag the ✥ handle to move a frame, drag the corner to resize, or type position and size in millimetres. Frames snap to margins, centre, thirds, the gutter and the canon block.

**Typography that prints as it looks.** Ten open-licence typefaces are built in (EB Garamond, Source Serif 4, Cormorant Garamond, Playfair Display, DM Serif Display, Work Sans, Lato, Jost, Archivo, Caveat), and you can add your own TTF or OTF or pick any font installed on your Mac (Helvetica, Avenir Next, Futura …), font collections included. Text styles per edition hold font, weight, italic, size, leading, tracking, capitals and colour; change a style and every text using it follows. Text goes into the PDF as outlines, so the print shop needs no fonts, and the editor shows the exact line breaks the PDF will have. Preflight warns when text does not fit its frame or is smaller than 6 pt.

**Tones and graphics.** Black and white, warm, sepia, selenium or cool per photo, without touching the original. Eleven background graphics (paper, kraft, linen, gradient, vignette, frames, corner marks, dot grid, ruled lines), drawn as vector graphics with lines no thinner than 0.3 mm.

**Lightroom Classic, both ways.** Billerbook reads the catalog (also while Lightroom is open), uses your collections as the photo pool, shows Lightroom's previews and picks up captions. Books made in Lightroom's Book module can be imported with their pages, photo positions and crops. Billerbook itself never writes to the catalog. The optional Lightroom plug-in does, and only one thing: it keeps a collection per edition under *Billerbook* in the Collections panel, plus a *missing* collection with the photos that are not in the book yet, and for a book with several editions an *All editions* collection with every photo used in any of them. So you see in Lightroom which photos are in the book.

**Zoom and free text.** Zoom the pages like in InDesign (Fit, 1:1, Cmd + plus/minus, pinch). Put text boxes anywhere on a page or the cover, on top of photos, and rotate them; they stay when you change the layout.

**Shapes, master pages, rotation.** Draw lines, rectangles and ellipses behind or in front of the photos, set up master pages with a running head and `{page}`, turn photos to any angle and move several frames at once.

**Free layout like a layout program.** Flip a photo, mirror a layout, Shift-click several free frames to align or distribute them, bring one to the front, snap frames to a column grid, type position and size in mm. Page numbers can start on any page with any first number. Drop photos on a page and choose: fitting layout, as background, or free frames where you dropped them.

**Cells like in Lightroom.** Padding inside the cell, a photo border in any width and colour, rounded or round (oval) frames, per photo or for every photo of a page or the whole book. Text opacity, page numbers at the top or bottom, photo text from the caption, the file name or the capture date, and favourite layouts (right-click a layout).

**Everything the Book module does, and more.** Duplicate pages (`⌘D`), copy a page layout and paste it on other pages (`⇧⌘C`, `⇧⌘V`) or on every page with the same number of photos, save your own layouts, a background photo with opacity per page, page margin and photo gap per page, page numbers with per-page hiding.

**No Lightroom needed.** Any folder of JPEG, TIFF, PNG or WebP works. Capture date, star rating and caption come from EXIF/XMP/IPTC.

**Capture One, Affinity, InDesign.** Capture One albums, projects and groups can be the photo source (Mac, Capture One running); processed files from an export folder are matched by name. Any book exports as IDML, which Affinity (free) and InDesign open as an editable layout with image and text frames, for the last touches in a full layout program.

**See the whole book.** The overview tab shows every spread at once, the page overview PDF puts them on A4 sheets for sign-off, and assistants get the same view through `view_overview`.

**Print-ready PDF for the printer you choose.** Interior as single pages or as spreads (one PDF page per double page, as Saal Digital wants), cover as one sheet with back, spine and front. Bleed, TrimBox/BleedBox, CMYK with an ICC output intent (e.g. FOGRA39) or sRGB, resampling to the target resolution and output sharpening. The spine width follows from page count and paper: from the printer's published formula (KDP, Lulu), its table (Lulu hardcover), the cover template you download from the printer, or the value you enter. The PDF is written page by page, so a 500-page book does not need gigabytes of memory.

**See the colour shift before the printer does.** Soft proof (`P`) shows every photo after the round trip through the printer's CMYK profile; `⇧P` paints colours that shift visibly in grey-magenta. The proof PDF draws trim, safe area and glue zone on every page and numbers every preflight message, for the print shop or whoever proofreads.

**ISBN and barcode.** Enter the ISBN, Billerbook checks the check digit, converts ISBN-10 and draws an EAN-13 barcode with optional 5-digit price add-on as vector bars in 100 % black. For KDP it keeps a placeholder where Amazon prints its own; for IngramSpark preflight says when the barcode is missing.

**Preflight before you pay.** Empty frames, low resolution, missing print files, photos in the glue zone, page count limits per printer and paper, an estimated spine width, spine text on too thin a book and the wrong colour space are checked before export.

**Share it before and after printing.** An interactive HTML book (page with arrows, swipe or keys; text as real text for search engines) to put on any website, with an embed snippet for Astro. A small screen PDF for email, page or spread images in JPEG or PNG, an Instagram carousel (every spread as two 1080 × 1350 slides), a fixed-layout EPUB for Apple Books and Tolino and a CBZ archive. Every export can be limited to some pages.

**Bring in what you already have.** Import a PDF either as whole pages or with its photos and text blocks as frames you can move. Import a web page or HTML file: headings become chapter pages, photos become plates with their captions, paragraphs become text pages. Save a whole project with all photos and fonts as one `.billerbook` file and open it on another Mac.

**Find your files again.** The file list (CSV and TXT) names every photo in an edition with page, frame, full path, Lightroom ID, effective resolution and tone. *Collect originals* copies them into one folder, named by page.

**Ask your AI to lay it out.** Billerbook ships an MCP server with 59 tools, so an assistant can do everything the app does: choose print shop and paper, apply templates and text styles, tone photos, set the barcode, look at spreads with soft proof, export any format. *Connect AI* adds Billerbook to Claude Desktop in one click. ChatGPT and claude.ai connect through a public address with OAuth 2.1 and a six-digit code that only the app shows. Changes appear live in the app.

**Light or dark.** The app follows the system setting or stays light or dark, in neutral greys without a colour cast so photos are judged correctly.

| | |
|---|---|
| ![Overview of all spreads](docs/images/overview.jpg) | ![Cover with spine and turn-in](docs/images/cover.jpg) |
| ![Fifteen book styles with a preview from your own photos](docs/images/templates.jpg) | ![A second edition from the same photos](docs/images/edition.jpg) |
| ![Master pages with running head and page number](docs/images/masters.jpg) | ![Export dialog](docs/images/export.jpg) |

## Print shops

Billerbook writes standard print PDFs, so it works with any print shop that accepts PDF uploads. Print profiles hold what differs between shops: page sizes, bleed, single pages or spreads, page count rules, the spine rule per paper and the cover measurements.

| Print shop | Region | Profile |
|---|---|---|
| WIRmachenDRUCK | DE · AT · CH | verified against data sheets and printed books |
| Amazon KDP | worldwide | paperback verified (published spine formula), hardcover via KDP template |
| Lulu | worldwide | paperback verified, hardcover spine table; casewrap via Lulu template |
| Blurb (PDF to Book) | worldwide | interior rules verified, cover via Blurb template |
| IngramSpark | worldwide | case laminate wrap and hinge verified, spine via template |
| Mixam | UK · US · DE · AU · CA | cover measurements verified, spine from the cart |
| Saal Digital Professional Line | EU · UK · US | spreads, blank first and last page, sRGB; cover via template |
| PrestoPhoto | US · worldwide | interior rules verified, cover via template |
| Custom | any | every value editable, export and share as a profile |

Any other print shop: download its cover template and import it, or enter its numbers once and export them as a profile. See [docs/print-profiles.md](docs/print-profiles.md) for the fields and sources.

## Install

**Mac:** download the DMG from [Releases](https://github.com/tillheidrich/billerbook/releases/latest): `…-arm64.dmg` for Macs with an Apple chip (M1 and later), `…-x64.dmg` for Intel Macs. It is a native app (macOS 13 or newer), signed and notarized, and it updates itself. Node.js is built in, you need nothing else.

**From source (macOS, Linux, Windows):** Node.js 22.13 or newer.

```bash
git clone https://github.com/tillheidrich/billerbook.git
cd billerbook
npm install
npm start            # opens http://localhost:4580
```

Projects live in `~/Library/Application Support/Billerbook` on macOS (`~/.billerbook` on Linux, `%APPDATA%\Billerbook` on Windows). Set `BILLERBOOK_DATA` to change it.

## Workflow with Lightroom Classic

1. Put the photos for the book into a collection. Sort it the way you like, also by hand: Billerbook can lay out in that order.
2. In Billerbook: **Sources** → choose the catalog → tick the collection.
3. In Lightroom: *Library › Plug-in Extras › Export print files for Billerbook…* (needs the plug-in, see below). It exports the photos as full-size JPEGs with your edits into `~/Pictures/Billerbook/<project>`, and Billerbook uses them for the screen and for printing. Run it again after editing photos: only changed photos are exported again. Without the plug-in, export the collection yourself as full-size JPEG or TIFF (file names like the originals) and set that folder as the **export folder**.
4. Until the files are there, Billerbook shows Lightroom's previews, or on a Mac the preview inside the RAW file; preflight lists the photos without a print file.
5. Optional: import a book you already made in Lightroom's Book module as a new edition.

## Keyboard

| Key | Action |
|---|---|
| ← → | previous / next spread |
| Space | next arrangement for the photos on the page |
| F | fill frame ⇄ whole photo |
| V | photo as full-bleed page |
| 1 – 9 | layout with that many photos |
| A | auto grid |
| N | new page after |
| + / − | zoom inside the frame |
| Del | remove photo |
| Alt + drag, ✥ | move a free frame |
| P / ⇧P | soft proof / with gamut warning |
| ⌘D | duplicate page or spread |
| ⇧⌘C / ⇧⌘V | copy layout / paste layout on this page |
| ⌘Z / ⇧⌘Z | undo / redo |

## Lightroom plug-in

*File › Install Lightroom Classic Plug-in…* in the Mac app (or the button in *Sources*) copies the plug-in into Lightroom's Modules folder. After restarting Lightroom Classic you find, in the Collections panel:

- **Billerbook › your project › Hardcover**: the photos in that edition
- **Billerbook › your project › Hardcover – missing**: photos from the project's Lightroom collections that are not in it yet

The plug-in updates them every 20 seconds while Billerbook is open (switch this off in the Plug-in Manager), or on demand with *Library › Plug-in Extras › Sync book collections now*. It only creates and fills these collections.

*Export print files for Billerbook…* writes full-size JPEGs (sRGB, quality 95, no output sharpening, metadata kept) of a project's photos into its export folder, either all photos of the project's collections or only those placed in the book. Files are named like the originals, so Billerbook matches them by name. The catalog is not changed. Source: [`lightroom/Billerbook.lrplugin`](lightroom/Billerbook.lrplugin).

## AI / MCP

```json
{
  "mcpServers": {
    "billerbook": {
      "command": "/Applications/Billerbook.app/Contents/MacOS/billerbook-node",
      "args": ["--disable-warning=ExperimentalWarning", "/Applications/Billerbook.app/Contents/Resources/app/mcp.mjs"]
    }
  }
}
```

From source use `"command": "node", "args": ["/path/to/billerbook/mcp.mjs"]`. Easier: **Connect AI** in the app writes this entry into Claude Desktop for you, shows the command for Claude Code, Codex and Cursor, and the local HTTP address `http://127.0.0.1:4580/mcp`.

**ChatGPT and claude.ai** run in the cloud, so they need a public https address. *Connect AI › Start tunnel* opens one with `cloudflared` (or enter your own address). Through it only the OAuth endpoints and `/mcp` are reachable, never the editor or the app API. Add `https://…/mcp` as a connector; the sign-in page asks for the six-digit code that Billerbook shows. Connections can be removed in the same dialog. Details and example prompts: [docs/mcp.md](docs/mcp.md).

## How it is made

Billerbook is a native Mac app (Swift/AppKit) around a layout and print engine in Node.js, which also serves the Lightroom plug-in and the MCP server. It is built with Claude, Anthropic's AI: I decide what Billerbook does and test every version on real books, Claude writes the code.

## Development

```bash
npm test             # end-to-end: folder → layout → PDF (needs poppler-utils and qpdf for the checks)
npm run app          # run the native Mac app from source (Swift, needs the Xcode command line tools)
npm run dist:mac     # signed + notarized app, DMG and ZIP for arm64 and x64 (see scripts/build-mac.sh)
```

The shared core in `public/lib/` (geometry, layouts, operations, print profiles, translations) runs in the browser, the server and the MCP server alike. `lib/` holds the Lightroom reader, photo pool and thumbnails, the streaming PDF writer and the preview renderer. See [CONTRIBUTING.md](CONTRIBUTING.md).

How Billerbook compares to Lightroom's Book module, BookWright, CEWE, Saal Digital, Mixbook and others, and which of their rules we adopted: [docs/competitors.md](docs/competitors.md).

## License

AGPL-3.0. You can use, change and share Billerbook freely. If you offer a modified version as a service, its source code has to be available too.

Demo photos in the screenshots: Till Heidrich.

---

## Deutsch

Billerbook ist ein quelloffenes Werkzeug für Fotobücher. Aus einem Bilderpool entstehen mehrere Ausgaben desselben Buchs, etwa ein dickes Hardcover quer und ein kürzeres Softcover hoch für die Verwandtschaft. An jedem Foto sieht man, in welchem Buch es steckt. Der Filter „Fehlen hier“ zeigt, was noch fehlt.

Lightroom Classic ist optional: Billerbook liest Sammlungen, Vorschauen und Bildunterschriften aus dem Katalog und übernimmt Bücher aus dem Buch-Modul. Ohne Lightroom reicht ein Bilderordner. Am Ende steht ein druckfertiges PDF mit Beschnitt, CMYK und Umschlag samt Rücken, für jede Druckerei, die PDF annimmt. Das Profil für WIRmachenDRUCK ist gegen deren Datenblätter geprüft.

Seit 0.11: sieben Buchvorlagen (darunter ein Weihnachtsbuch als Jahresrückblick), Bildband-Layouts nach dem Satzspiegel-Kanon, neun eingebaute Schriften und Textstile, Schwarzweiß und Tonungen, Hintergrundgrafiken, Softproof, Prüf-PDF, ISBN-Strichcode, interaktives HTML-Buch zum Einbinden in Webseiten, EPUB, CBZ, Instagram-Karussell, Import von PDFs und Webseiten, eine Projektdatei (.billerbook), eine Dateiliste für Finder und Lightroom, helle Oberfläche und die Verbindung zu ChatGPT und claude.ai per OAuth.

Die Oberfläche gibt es auf Deutsch und Englisch. Download für den Mac unter [Releases](https://github.com/tillheidrich/billerbook/releases/latest). Seit 1.1 ist Billerbook eine echte Mac-App (Swift/AppKit, ab macOS 13) und aktualisiert sich selbst.

Gebaut ist Billerbook mit Claude, der KI von Anthropic: Ich lege fest, was die App kann, und teste jede Version an echten Büchern, Claude schreibt den Code.
