# Changelog

## 1.1.1 – 21 Dec 2026

- **Intel version on an Apple chip:** if the Intel build is opened on a Mac with an Apple chip, Billerbook says so and installs the version for Apple chips with one click. macOS warns about Intel apps because Rosetta is being phased out; the Apple chip version runs natively.
- Fix: the update check in 1.1.0 did not find the download for this Mac and opened the release page instead of installing.

## 1.1.0 – 21 Dec 2026

Billerbook is now a native Mac app.

- **Swift and AppKit instead of Electron.** Real Mac menus, open and save dialogs, alerts, spelling, full screen, window position remembered. The download is about half the size (85 MB instead of 169 MB for Apple silicon).
- **The engine is unchanged.** Layout, print export, the Lightroom plug-in and the MCP server run on the same Node.js code as before, with a Node runtime inside the app (`Contents/MacOS/billerbook-node`). Projects, settings and print files stay where they are (`~/Library/Application Support/Billerbook`).
- **AI connections:** the new MCP entry is `…/Contents/MacOS/billerbook-node` with `…/Contents/Resources/app/mcp.mjs` (Connect AI shows it). Entries from 1.0 with `ELECTRON_RUN_AS_NODE` keep working.
- **Updates:** the app checks GitHub releases and installs an update only if it is signed by the same developer. Billerbook 1.0 updates itself to 1.1 as usual.
- **Export settings in the edition window:** besides colour mode, ICC profile, resolution, sharpening and image quality you can now pick any ICC file (for example from your print shop) and set the print boost for matte paper. Fix: `printBoost` set over MCP was not saved before.
- The engine stops when the app quits or crashes, and an older running Billerbook is not reused by a newer app.
- Development: `npm run app` builds and starts the app from `macos/` (Xcode command line tools); `scripts/build-mac.sh` builds, signs and notarizes both architectures.

## 1.0.0 – 21 Dec 2026

The first version that has made a real book from start to print shop: a family year book of 2026 with 951 photos from Lightroom Classic, a 488-page landscape hardcover and a 392-page portrait softcover, sent to the printer as PDF/X-4 in FOGRA39.

- **Your own choices in the year book layout:** photos that share a page, photos that face each other on a spread, photos that get a double page in any case. Billerbook keeps time order around them, starts spreads on the left and keeps every photo in the book once. Also: how often and how close in time two photos may share a page, and on portrait pages an upright photo next to a wide one. MCP `auto_layout`: `pair_list`, `facing`, `double_pages`, `pair_every`, `pair_minutes`, `mix_minutes`.
- **"All editions" in Lightroom:** a book with several editions gets one more collection under *Billerbook › book*, with every photo used in any edition. The final collection of the year, kept up to date by the plug-in. Works with the plug-in you already have.
- **Delete projects in the app:** "Delete" next to each project in the Projects window. Photos, the Lightroom catalog and exports stay untouched; the project file is kept as a backup with the ending `.deleted`.
- **Fix, CMYK print files:** photos are now separated straight into the print profile (e.g. FOGRA39). Until now they were converted with libvips' generic CMYK and only tagged with the print profile, which blocked the deepest shadows (RGB 0–32 became one CMYK value), made photos slightly darker and ignored the profile's ink limit. Measured on three photos: closer to the original (ΔE 1.2–2.2 instead of 2.0–2.2), black now 330 % as FOGRA39 allows. Re-export CMYK books made with earlier versions.
- **Print boost per edition:** `printBoost` (1–1.15, MCP `update_edition`) lifts saturation a little before the separation for matte paper; off by default. Env `PRINT_BOOST` still works for scripts.
- Test `test/separation.mjs`: shadows stay separated, ink limit kept, paper white stays white.

## 0.20.1 – 18 Dec 2026

- **Storage window:** choose where projects, print files from Lightroom and finished PDFs are kept, each with its own folder if you like. It shows the free space and says when a drive is not connected (Projects window or Help). MCP: `work_folder` with `what`.
- PDF: exact JPEG quality per edition (`jpegQuality`, MCP `update_edition`) when a shop has an upload limit.

## 0.20.0 – 18 Dec 2026

- **Year book layout:** automatic layout in the style of a classic family year book. Whole photos in time order, one per page; on each spread one photo as large as the page allows and one in a white frame, the side changes. Two photos of one moment share a page now and then, drone and panorama photos run across both pages. Measured from two printed books. New page layouts "whole photo, as large as possible", "whole photo in a white frame" and "two whole photos". MCP: `auto_layout` with `style: "yearbook"`.
- **Inside of the softcover:** text, lines and colour on U2 and U3 (Cover view, Outside / Inside). Exported as the second page of the cover PDF. MCP: `inside: true` in `text_boxes`, `shapes` and `view_spread`.
- **Print files from Lightroom with one click:** button in the export window, MCP tool `export_from_lightroom`. Lightroom renders only the photos of the book, in the size their place in the book needs, with all edits. Layout and catalog stay as they are.
- **Work folder:** projects, print files and exports can live in a folder of your choice, for example on an external SSD (Projects window, MCP tool `work_folder`). If the drive is not connected, Billerbook says so.
- **Log:** errors, exports and Lightroom runs in a text file on your computer (Help > Log, MCP tool `read_log`). Nothing is sent anywhere.
- **Page thumbnails** under the pages appear at once, also in books with hundreds of pages: only the ones near the screen are loaded.
- Lato is built in. Third PDF quality "smallest file" for shops with an upload limit. MCP: delete a project. 59 tools.

Fixes

- The export says how many photos have no print file and are missing in the PDF, and stops early when the disk is too full.
- A photo added to an image folder shows up without a restart.
- A broken save request can no longer empty a project.

## 0.19.0 – 18 Dec 2026

Tested with a real yearbook: 617 photos from Lightroom Classic 16, 218 pages, hardcover landscape and softcover portrait.

- **Portrait photos stay whole in a landscape book, landscape photos in a portrait book.** They are no longer cropped to the other orientation, also when you copy an edition or change its format. "Fill" or your own crop on a photo wins. Switch per edition in its settings; editions made before 0.19 keep their look.
- **Real dates for film scans:** MCP tool `set_photo_dates` gives scans their capture date, so they land in the right place in the book. Only in Billerbook; files and catalog stay untouched. 56 tools.

Fixes
- **Lightroom Classic 16:** Billerbook reads its new preview files. Pages show your Lightroom edits at once; before, every photo was decoded from the RAW file and pages stayed white for minutes.
- **Portrait photos from Lightroom** were treated as landscape and looked stretched. Their size now follows the rotation in Lightroom.
- A photo edited in Lightroom gets a new thumbnail. Photos added to a collection while Lightroom is open are found.
- Without Lightroom previews each RAW file is decoded once for all sizes, and the page on screen comes first.
- **Lightroom plug-in:** "attempt to index local 'coll' (a nil value)" when several books exist. Collections are created one after the other and checked; unchanged books are not written again, a failed sync no longer counts as done, editions without photos get no empty collection.
- The export button no longer slides out of the window with many editions or a narrow window.
- A whole photo that touches the page edge now runs into the bleed in the print PDF.
- WIRmachenDRUCK softcover: the spine estimate was about twice too thick (0.047 mm per page at 115 g/m², from order confirmations).

Tests: `test/lrpreviews.mjs`, `test/wholephotos.mjs`.

## 0.18.1 – 14 Dec 2026

- **Align like InDesign:** photos, text boxes and shapes can be aligned and distributed, also mixed (Shift-click), on pages, the cover and master pages. "Align to" chooses the reference: Automatic (one item to the margins, several to each other), Selection, Margins, Page or Spread. On a spread, Margins and Page mean the half the item sits on, so a photo can be centred on the left or right page instead of on the gutter; on the cover, Page means the panel (back, spine, front).
- MCP: `edit_frames` align/distribute takes `items` (`f<i>` photo, `b<i>` text box, `s<i>` shape), `ref`, `cover` and `master`.
- Website and README: new screenshots of 0.18 (editor, overview, cover, book styles, second edition, master pages, export), right under the hero on the website.

## 0.18.0 – 13 Dec 2026

- **Rotate photos (like Saal):** in a free layout every photo frame turns by any angle (slider, −90°, 0°, 90°). The photo turns with its frame in the editor, the previews, the PDF and IDML.
- **Lines and colour areas:** "+ Area" and "+ Line" on every page and on the cover. Rectangle, ellipse or line with fill, stroke, stroke width, opacity and angle, behind or in front of the photos. Click and drag to move (snaps like text boxes, Alt: no snapping), the corner resizes, the round handle rotates. Printed as vectors in the PDF and as Rectangle, Oval and GraphicLine in IDML.
- **Master pages:** a new "Master pages" view. A master page carries lines, areas and texts, for example a running head or the page number with `{page}` and `{pages}`. Use it for all pages or pick it per page (or "None"); left pages show it mirrored unless you switch that off.
- **Move several frames at once:** Shift-click frames in a free layout, then drag one of them with ✥ or Alt: the others follow.
- MCP: new `shapes` and `master_pages`, `text_boxes` works on master pages, `edit_frames` takes `angle`. 55 tools.

Tests: `test/v018.mjs`.

## 0.17.0 – 13 Dec 2026

- **Zoom like Lightroom and InDesign:** zoom bar under the pages (−, percentage of real size, +, Fit, 1:1), Cmd/Ctrl + plus / minus / 0 / 1, pinch on the trackpad or Cmd/Ctrl + scroll zooms around the pointer; scroll or drag the empty area to pan. The View menu no longer zooms the whole window.
- **Free text boxes on pages and the cover:** "+ Text box" puts a text above photos and layout (a title on a photo, a label anywhere). Move with ✥ (snaps to margins, middle and canon lines; Alt: no snapping), resize at the corner, rotate with the round handle (Shift: 15° steps) or in the inspector (−90°, 0°, 90°, slider). Font, size, colour, opacity and styles as for every text. Boxes stay when the layout changes and print as outlines in the PDF, the previews and IDML (rotated text frame).
- MCP: new `text_boxes` (add, update, remove, list on a page or the cover), 53 tools.

Fix
- Text outlines in the editor did not refresh after a style change until the next redraw.

Tests: `test/v017.mjs`.

## 0.16.3 – 13 Dec 2026

The MCP server covers everything the app does (52 tools)
- New `manage_project`: rename the project, delete an edition (never the last one; not for remote assistants), remove a custom font.
- `place_images` takes `mode`: `fit_layout` (add and switch to the best fitting layout), `free` (free frames at `at_x`/`at_y`), `background` (page background), like dropping photos on a page in the app.

## 0.16.2 – 13 Dec 2026

Independent security review (gate G3): passed, no critical finding. Fixed anyway:
- A .billerbook package could point the edition's ICC profile at any file on the Mac, which a CMYK export would embed. Package import now drops ICC paths, and only real ICC files (signature `acsp`, at most 5 MB) are embedded.
- Edition sizes and margins must be plain numbers (they end up in editor markup).
- Web import: 2 GB budget per import; local files only from a local HTML page; `fec0::/10` blocked.
- .billerbook packages unpack to at most 4 GB.
- Free-frame operations accept integer frame numbers only.

Tests: `test/g3.mjs`.

## 0.16.1 – 13 Dec 2026

- HTML book: spreads show the gutter in the middle; a single inner page sits where it does in the printed book (page 1 on the right, a last even page on the left). Phones held upright still turn the book into single pages.

## 0.16.0 – 13 Dec 2026

What BookWright and Saal Design Software do and Billerbook did not (compared feature by feature)
- **Flip photos** left-right or top-bottom, in the editor, the previews, the print PDF and IDML. Crop and subject point follow the mirrored photo; the file stays untouched. A flipped photo keeps its flip when it moves to another frame.
- **Mirror a layout** with one click. The layout is built for the other page side and then flipped, so the inner margin stays at the gutter. Free layouts are mirrored frame by frame.
- **Arrange free frames:** Shift-click selects several frames; align left, centre, right, top, middle, bottom (one frame aligns to the page margins), distribute three or more evenly, bring to front or send to back (photo and text move with their frame).
- **Column grid** for free layouts (columns and rows inside the margins), shown on the page; frames snap to it.
- **Page numbers from any page:** first numbered page, first number and last numbered page (front matter without numbers).
- **Drop photos on a page** and choose: fitting layout (best suggestion for all photos of the page), as background, or free frames at the drop point.
- MCP: `adjust_image` takes `flip_h`, `flip_v`; `edit_frames` gains `align`, `distribute`, `order`, `mirror_layout`; `update_edition` takes `pageNumberFrom`, `pageNumberTo`, `pageNumberStart`, `layoutGrid`.

Fixes
- Converting a page with cell padding to free frames applied the padding twice.
- The mm fields of a free frame disappeared when the photo had cell padding.

Tests: `test/v016.mjs` (flip in preview and PDF, mirror keeps the gutter, align/distribute/order, grid, page numbers, drop, validation, API).

## 0.15.0 – 13 Dec 2026

Everything from Lightroom's Book module (checked panel by panel against Lightroom Classic)
- **Cell:** padding inside the cell (mm), a photo border with width and colour, and a rectangular, rounded (corner radius) or round (oval) frame. Per photo, or for every photo of the page or the whole book with one click. Works in the editor, the previews and the print PDF (clipping path and stroke, the border lies inside the photo's edge).
- **Type:** text opacity, also in the PDF (transparency via ExtGState, allowed in PDF/X-4).
- **Page numbers** at the top as well (outer or centred).
- **Photo text** from the caption, the file name or the capture date; can replace existing text.
- **Favourite layouts:** right-click a layout; favourites get their own group in the panel.
- MCP: `adjust_image` takes `inset`, `shape`, `radius`, `border_mm`, `border_color` and `all` (page or edition); `fill_captions` takes `source` and `replace`; `update_edition` knows the new page number positions.

Tests: `test/cell.mjs` checks padding, shapes, border, validation, text opacity, the PDF (clip, stroke, ExtGState, qpdf) and the preview.

## 0.14.0 – 13 Dec 2026

Layouts
- **57 layouts** (was 32): one large and one small, two offset, two small over one large, four in a row, four full bleed, one large and four small, twelve grid, photo with a text column, two photos with a caption, heading and photo, quote; in the photo-book family a small plate, a photo set low, a square, a small photo at the top, two plates at the same height and a triptych; spreads with both pages full bleed, a panorama with a white border, eight grid, full bleed with text, plate left with caption right, one plate per page, a small photo on the right page and plate left with two right.
- **The layout panel starts with what fits:** layouts with exactly as many frames as the page has photos, scored by how little they crop and how much of the page they use; then every arrangement of the auto grid as thumbnails (the space bar cycles through the same list); then all layouts with filters for 1, 2, 3, 4+ photos, text and spreads.
- Spread layouts are shown on right pages too and go to the left page of the opening; page 1 says why it has none.
- MCP: `list_layouts` with a page returns the same suggestions and the layout names; `set_page_layout` takes an auto-grid `variant`.

Pages
- **Drag single pages** in the strip (spreads still move as a whole). Moving pages keeps spreads together: a drop between the two halves of a spread lands after it, and a spread that would start on a right page gets a blank page in front. Before, a page dropped behind a spread could lose its photos.

Fixes
- Selected layouts, active filters and edition tabs are highlighted again: boolean ARIA states were written as empty attributes, so the styles for "pressed" and "selected" never applied.

Tests: `test/layouts.mjs` builds every layout on four formats, left and right pages and three photo sets (1,176 builds: on the page, no overlapping photo frames, slot counts) and checks suggestions; `test/pagemove.mjs`; `test/docs.mjs` also checks the layout count in README and website.

## 0.13.3 – 13 Dec 2026

Fixes from an independent review (all eight findings)
- **Colour profile:** a CMYK edition without a profile of its own now uses the first print profile on the computer (PSO Coated v3, FOGRA39 / ISO Coated v2) instead of libvips' generic CMYK, and names it in the PDF's output intent. The preflight says which profile is used, warns when there is none or when a chosen profile file is missing, and the edition settings show "Automatic: <profile>".
- **Undo and saving:** saving from the editor reset the project's version to 1, so the first undo after auto-fill, a template or an AI change failed with "changed elsewhere", and the conflict check between editor and AI no longer held. The version now counts on, and undo/redo keep the current version.
- **Page count:** for print shops without a known maximum the preflight reminds you to check the page count in the shop's order form (from 120 pages).
- **File size:** the export shows the size of each PDF and gives a hint above 500 MB; new edition setting *Image quality in the PDF* with "Smaller file (JPEG 85)".
- The chapter page layout has a name in English; README names the real number of MCP tools (51), checked by a test from now on.
- Path checks for fonts and editor files compare real paths instead of string prefixes; the native picker prompt is sanitised further.
- `test/mcp.mjs` makes its own photos and runs in `npm test`; `test/cmyk.mjs` moved to `scripts/dev/cmyk-probe.mjs` (a probe, not a test). New tests `test/review1213.mjs` and `test/docs.mjs`.

## 0.13.2 – 26 Nov 2026

Fixes
- The Mac app no longer fails to start with "The \"path\" argument must be of type string" when no other Billerbook server is running (first start after installing). The app imports the server without a script argument; the check for a direct start now handles that. New test `test/startup.mjs`.

## 0.13.1 – 26 Nov 2026

Fonts and colours
- *Font from this Mac*: every installed font in a searchable list, system fonts like Helvetica, Avenir Next or Futura included, all styles of a family added at once. Font collections (.ttc) are split into single fonts; Mac fonts whose character map the text engine could not read now work. Fonts installed on the computer are not packed into project files you pass on (licence); the PDF has text as outlines either way.
- *Fonts & styles…* is now also in the page panel, not only when a text is selected. Colours for pages, every text style, graphics and the cover were there already.
- Style and weight of a font are read from the font's own flags, so italic cuts are no longer taken for regular ones.

Fixes
- Backstage: smaller chapter titles so three lines no longer run into the caption.
- `updateSlot` ignores prototype keys in a patch.

## 0.13.0 – 26 Nov 2026

Book styles
- Eight new templates, 15 in all. Four follow the look of well-known photo books without copying any: *Reportage* (black and white on charcoal paper, the strongest photos across the spread, titles in spaced capitals), *Chronicle* (white paper, a strong grotesque, place and date under every photo, a red accent), *Cinematic* (much full bleed, a full-bleed left page next to a white right page, light italics) and *Backstage* (big heavy type, tight grids, a chapter per day). *Street* is hard black and white, mostly full bleed. Three follow the usual lab photo books: *Classic photo book*, *Collage* and *Memory book*.
- Applying a template without laying out again now also restyles photo-book pages (plates, pauses, single-photo spreads) in the template's rhythm; grids, free frames, text and chapter pages stay as they are, every photo stays in the book. The button says so: *Restyle, keep my pages*.
- Two cover layouts with a title on the photo: wrap-around photo + title, photo on the front + big title.

Cropping
- Crop ratio per photo like Lightroom's crop tool: original, 1:1, 4:5, 2:3, 3:2, 4:3, 16:9, 2:1, 3:1. Layouts that follow the photos shape the frame to it; drag and zoom choose the part. MCP: `adjust_image` with `aspect`.
- Portrait photos on landscape pages (and landscape photos on portrait pages) fill the page height instead of the canon block's two thirds.

Fixes
- The English interface had German left in two places (page count in the edition tab, a reload notice).
- Thumbnails are written under a temporary name first, so a parallel request never reads a half-written file.
- `adjust_image` can reset *fill* and the crop ratio (null now removes a setting).

## 0.12.0 – 26 Nov 2026

From a full run with a real Lightroom Classic catalog (two yearly books of 241 pages, 10,700 photos of 2026).

Lightroom
- Plug-in: *Library › Plug-in Extras › Export print files for Billerbook…* exports the project's photos as full-size JPEGs with all Lightroom edits into a folder Billerbook knows (`~/Pictures/Billerbook/<project>`), unless you set your own. Photos already exported and not edited since are skipped, so running it again after edits only renders what changed. The editor picks the files up while the export runs. No more manual export and folder setup.
- Photos without a Lightroom preview no longer show as blank pages. On a Mac, Billerbook shows the preview embedded in the RAW/DNG original (via Quick Look, without your Lightroom edits); a photo whose original is offline shows as a grey frame with its file name.
- Automatic layout can follow the order of your Lightroom collection, including a custom (drag-and-drop) order and the collection's sort by capture time, file name, rating or edit time, ascending or descending. Also by capture date, file name or stars. Default is the Lightroom order when the project uses a catalog. Time-gap page breaks apply to the capture-date order only.
- Plug-in menus in German and English.

Editor
- Drag a photo by its ⇄ handle onto any spread in the page strip to move it there.
- Automatic layout fills up to the print shop's page step (WIRmachenDRUCK: even page count) with blank pages at the end.

AI / MCP
- `auto_layout` has `order` (`lightroom`, `time`, `name`, `rating`, `given`).
- `list_formats` finds a print shop by name in any spelling ("WIRmachenDRUCK", "wir machen druck") as well as by id.

## 0.11.1 – 22 Nov 2026

Security (independent review of the 0.11.0 additions)
- IDML export: a tone value from a crafted project file could turn into a path and overwrite a JPEG outside the export folder. Tones are now checked against the known list on save, on import and in the export, and link files can only be written inside Links/.
- IDML export: page labels and text are fully escaped, so a crafted project cannot break or extend the IDML package.
- Page overview: control characters in names no longer stop the export; the sheet size is limited for extreme page ratios.
- Importing a .billerbook file drops the sender's folders, catalogs and Capture One source and keeps only the photos inside the package.

## 0.11.0 – 22 Nov 2026

Affinity, InDesign, Capture One
- IDML export: the book as an editable layout for Affinity (free, by Canva) and Adobe InDesign. Real pages and spreads with bleed, image frames with the same crops, photos in a Links folder (tones applied), text frames with font, size, leading, alignment and colour, page colours; the cover as its own file. Background graphics, page numbers and the barcode stay in the print PDF.
- Capture One (Mac): pick albums, projects or groups of the open catalog or session as the photo source. Processed JPEG/TIFF files from an export folder are matched to the variants by name; JPEG originals work directly. Read-only, through Capture One's AppleScript dictionary.

Page overview
- Overview tab with the cover as the first tile.
- Page overview PDF: every spread on A4 landscape sheets with page numbers, cover first, for sign-off before printing.
- MCP `view_overview`: the whole book as a contact sheet, so an assistant checks rhythm and repeated layouts before looking at single spreads.
- The interactive HTML book shows one page at a time on phones and tells an embedding page its height.

Design
- Seven book templates (Monograph, Year book, Gallery, Botanical, Travel journal, Wedding, Christmas year review) with a live preview from the project's photos; apply style only or lay the pages out again.
- Photo-book layouts on the Van de Graaf canon: plate, plate with caption, small photo with white, small photo in the corner, chapter page, canon text page; spreads: caption left and plate right, diptych, bleed left and white right.
- Four new covers: plate, full-bleed year cover, minimal, type only. Cover texts keep their role when the layout changes.
- Monograph auto layout (one photo per page, optional right pages only) and chapter pages per month or day.
- Nine bundled typefaces (SIL Open Font License) and your own TTF/OTF; text styles per edition with presets; text printed as outlines; the editor shows the PDF's line breaks.
- Black and white and four tones per photo; eleven background graphics; edition-wide page graphic.
- Free frames: move handle, position and size in millimetres, snapping to thirds and the canon block.
- Light theme (follows the system, or fixed light or dark).

Print and check
- Soft proof in the editor (P) with gamut warning (⇧P).
- Proof PDF with trim, safe area, glue zone and numbered preflight messages.
- ISBN check and EAN-13 barcode with price add-on as vector bars; KDP placeholder; IngramSpark requires it in preflight.
- Print PDFs carry PDF/X-4 identification (Info, XMP, output intent, trailer ID).
- Preflight: text that does not fit, text below 6 pt, spine text longer than the spine, barcode rules.

Share, import, files
- Interactive HTML book with embed snippet (Astro or any site), screen PDF, page or spread images (JPEG/PNG), Instagram carousel, fixed-layout EPUB, CBZ. Every export can take a page selection.
- Import PDFs (whole pages or photos and text blocks as movable frames), web pages and HTML files, `.billerbook` project files.
- `.billerbook` project file with all photos and fonts.
- File list (CSV, TXT of paths and of file names) and *Collect originals*.
- Spelling check with suggestions in the Mac app.

AI
- Connect AI dialog: Claude Desktop in one click, local HTTP MCP at /mcp, ChatGPT and claude.ai through a tunnel with OAuth 2.1 (PKCE, dynamic client registration, pairing code shown in the app, hashed and rotating tokens).
- New MCP tools: apply_template, design_catalog, set_text_style, format_text, add_font, set_tone, set_background_graphic, set_barcode, list_used_files, import_web_page, open_project_file; view_spread with page and soft proof; export_pdf with all formats and page selection (46 tools).


Print shops and formats
- 185 formats in 12 profiles. New: CEWE (PDF to Book, 8 sizes), WhiteWall Coffee Table Book (6 sizes), and "Standard formats" for any print shop: photo books, German and US book sizes, magazines and zines.
- KDP: all 16 paperback and 5 hardcover trim sizes from KDP's table (the 8.5 × 11 in hardcover KDP does not make is gone). IngramSpark: the trim matrix. Blurb: trade books and magazines. Mixam: magazines.
- Saddle stitching as a binding for magazines and booklets: pages in steps of four, no separate cover file.
- Give the assistant your print shop's data sheet: `read_print_spec` reads the PDF (path or link) and lists every measurement with the sentence it came from, `apply_print_spec` sets the edition up exactly like that and saves a profile for the shop.

Security (review before release)
- The local API only accepts changes from the editor itself: requests from other web pages are refused (Origin / Sec-Fetch-Site), JSON only as application/json, no CORS on localhost.
- Pairing codes: at most one new code per 10 seconds, pairing locks after 20 wrong codes until restart; the consent page names the address the approval goes to.
- Connecting ChatGPT or claude.ai now finishes in Chrome (the consent page allowed no redirect to the assistant).
- Colours, opacity and font names are checked on every save and on package import; the editor runs only its own scripts (CSP).
- Remote assistants get no tools that take file paths on the Mac; exports from them go to the default export folder.
- Web import checks addresses while connecting (also IPv6-mapped, CGNAT and redirects), with time limits.
- Uploads: images only, up to 400 MB. Package import: smaller limits, fonts only from the package.
- Desktop app: sandboxed window, links outside the editor only as web or mail links, no developer tools in releases.
- Refresh tokens: reuse of an old token ends the whole session; exports run at most two at a time.
- sharp 0.35.5, zod 4.6.7, MCP SDK 1.32.2.

## 0.10.0 – 21 Nov 2026

Print shops
- New profiles: Amazon KDP, Lulu, Blurb (PDF to Book), IngramSpark, Mixam, Saal Digital Professional Line, PrestoPhoto, each with sources and a status (verified / partial / manual).
- Spine width from the printer's formula or table per paper and page count; estimates are marked and link to the printer's calculator.
- Import the printer's cover template PDF: the cover takes its exact size and the spine follows from it.
- Interior PDF as single pages or as spreads (one PDF page per double page), optional blank first and last page.
- Cover joints (extra width beside the spine), cover mode "none".
- Page count rules per printer and paper, spine-text minimum, colour space check in preflight.
- Your own print profiles: export from an edition, import, share as JSON.

Pages
- Duplicate pages and spreads (⌘D), copy layout to the next page, a range or all pages with the same photo count (⇧⌘C / ⇧⌘V).
- Save page arrangements as your own layouts and reuse them.
- Background photo with opacity, margin and photo gap per page, hide the page number on a page.

Lightroom
- Lightroom Classic plug-in: a collection per edition and a "missing" collection, synced automatically while Billerbook runs.

AI
- MCP: get_print_specs, set_print_setup, import_cover_template, save_print_profile, page_tools, set_page_style, lightroom_usage (35 tools).

## 0.9.0 – 2026-11-21

First public release.

- Editions: several books from one photo pool, usage dots and *missing here* filter
- 23 page and spread layouts, justified auto grid that keeps aspect ratios, re-flow between formats
- Smart crop (saliency), space-bar variants, free frames with snapping, fill ⇄ whole photo, full-bleed in one key
- Lightroom Classic: collections, previews, cropped sizes, captions, book import (read-only)
- Folders without Lightroom: EXIF date, XMP/IPTC rating and caption
- Print PDF: bleed, TrimBox/BleedBox, CMYK with ICC output intent, output sharpening, page numbers, cover with spine
- Preflight: resolution, empty frames, missing print files, glue zone, page count, spine
- Print profiles: WIRmachenDRUCK (verified), custom
- MCP server with 28 tools, including spread previews as images
- macOS app with automatic updates; English and German UI
