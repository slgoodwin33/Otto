# OTTO design system

**The rule (Samuel, Dec 22):** every screen uses the shared design tokens, never one-off values. A new token is made only
for a specific component. This file is the one written design system every OTTO session follows; keep it current in the
same commit whenever you add a token or a component.

- **Tokens:** `next/css/tokens.css` (all of them: the OTTO design tokens v0.1, then the component tokens and the older alias names).
- **Components:** `next/css/otto.css` (styles) and the shared builders in `next/js/` listed below. Use these before writing new ones.
- **JavaScript** never holds a colour: it reads tokens with `token('--name')` / `tokens(...)` from `next/js/tokens.js`
  (the map, canvas drawings and three.js need real values).
- **Checked:** `node tools/design-lint.mjs` fails on any raw colour, font size, weight, radius, spacing or duration, and on any
  custom property that isn't in `tokens.css`. `node next/tests/run.mjs` runs it first, so CI and every pre-ship test run enforce it.
  A line that truly must hold a literal ends with the comment `design-lint: allow (why)`; there is one today (an SDF mask in `js/map.js`).

## 1. Tokens

### Colour (semantic: always use these)
| Use | Tokens |
|---|---|
| Backgrounds | `--bg-page` (behind everything), `--bg-surface` (panels, cards), `--bg-raised` (menus, table headers), `--bg-sunken` (wells), `--bg-hover`, `--bg-pressed`, `--bg-overlay` (dims behind dialogs) |
| Text | `--text-primary`, `--text-secondary`, `--text-muted`, `--text-disabled` (all pass 4.5:1 except disabled) |
| Borders | `--border-subtle` (dividers, hairlines), `--border-strong`, `--border-control` (inputs, checkboxes: 3:1) |
| Accent (follows Settings) | `--accent`, `--accent-hover`, `--on-accent` (text on an accent fill), `--accent-soft` (tinted fill), `--focus-ring` |
| Status | `--success`, `--warning`, `--danger`, `--info`, each with `-soft` for its tinted background |
| Transaction amounts | `--amount-charge-1…5`: a charge is red, darker the bigger (under $10 / $20 / $40 / $80 / more, the Spending map's steps). Use `amountClass(cents)` / `amount(cents)` from `js/ui/amount.js` (table column type `charge`); money in uses `--success` (`.pos`). Only transactions get the reds: a bill or a budget is not a charge |
| Elevation | `--shadow-1` (cards), `--shadow-2` (floating controls), `--shadow-3` (menus, dialogs, side panels) |
| Map | `--layer-1…8` (layer colours, 3:1 on light and dark basemaps), `--map-select` (selection: his accent colour since Dec 27, read again when drawn), `--map-halo`, `--map-hover`, `--map-select-halo`, and the basemap-matched sets in §1.6 |

Light / dark / match device: `<html data-theme>`; 14 accents: `<html data-accent>` (blue default). Never test the theme in
CSS to pick a colour yourself: the semantic tokens already switch.

### Type
- Sizes: `--text-xs` 12 (captions, table headers, map labels) · `--text-sm` 13 (table cells, dense lists, secondary lines) ·
  `--text-md` 14 (default UI text; the app's base) · `--text-lg` 16 (body copy, inputs on touch) · `--text-xl` 18 (panel titles) ·
  `--text-2xl` 22 (page titles) · `--text-3xl` 28 (overview figures) · `--text-4xl` 36 (hero numbers).
- Weights: `--weight-regular` 400, `--weight-medium` 500 (names in lists), `--weight-semibold` 600 (titles, buttons, headings). There is no bold.
- `--leading-tight` 1.2 (titles), `--leading-normal` 1.5 (text). Fonts: `--font-sans`, `--font-mono` (codes like TD-00012 may use it).
- Numbers that line up (money, counts): `font-variant-numeric: tabular-nums`.

### Spacing
`--space-1` 2 · `--space-2` 4 · `--space-3` 8 · `--space-4` 12 · `--space-5` 16 · `--space-6` 20 · `--space-7` 24 · `--space-8` 32 ·
`--space-9` 40 · `--space-10` 48 · `--space-11` 64 (px). Every `padding`, `margin` and `gap` uses them (a 1px nudge for a hairline is the only literal).
Dense GIS parts (rows, toolbars, menus) use 4–12; panels and cards 12–16; page sections 24–32.

### Shape and motion
- Radius: `--radius-xs` 3 (tags, map chips) · `--radius-sm` 5 (inputs, small buttons) · `--radius-md` 8 (cards, menus, rows, buttons) ·
  `--radius-lg` 12 (side panels, dialogs, sheets, the button panel) · `--radius-full` (pills, badges, avatars). Circles: `50%`.
- Motion: `--duration-fast` 120 ms (hover, toggles), `--duration-normal` 200 ms (panels sliding), easing `--ease`. Both drop to 0 with
  reduced motion. Focus: one ring everywhere (`:focus-visible` in tokens.css); don't restyle it.

### Sizes and touch
`--control-height` 32 (desktop dense), `--control-height-touch` 44 (anything a thumb taps on iPhone: rows, buttons, menu items).

### 1.6 Component tokens (each belongs to one component)
| Component | Tokens |
|---|---|
| App layout | `--head-h` header · `--tabs-h` iPhone page tabs · `--panel-w` left panels · `--side-w` how much an open left panel covers (state) · `--record-w` record panel · `--chat-w` Ask Otto · `--table-w` attribute table beside a panel · `--safe-top` / `--safe-bottom` iPhone safe areas |
| Button panel (map rail) | `--rail-w`, `--rail-gap` (distance from the map edge), `--rail-label-size` (10.5px labels) |
| Left panel | `--lp-bar-h` title bar height (the workspace picker sticks under it) |
| Basemap picker | `--bm-dark-1/2`, `--bm-light-1/2`, `--bm-streets-1…4`, `--bm-sat-1…4` (the thumbnails are little pictures of each basemap) |
| Swatches | `--swatch-ring` (thin ring so a light colour shows on a light panel) |
| AR view | `--ar-bg`, `--ar-ink`, `--ar-ink-2`, `--ar-ink-3`, `--ar-scrim`, `--ar-row`, `--ar-line`, `--ar-fade`, `--ar-fade-strong`, `--ar-nocam-1/2` (always over a camera picture, so one light-on-dark set in every theme) |
| Colour by a field (map + legend) | `--ramp-1…5` (green → red, low → high), `--ramp-other` |
| Map relief, sky, labels (follow the basemap, not the theme) | `--map-relief-shadow/highlight/accent-dark/-light`, `--map-sky-dark/-light`, `--map-building-dark/-light` (3D buildings), `--map-horizon-dark/-light`, `--map-label-dark/-light`, `--map-halo-dark/-light`, `--map-select-glow` |
| Car on the map | `--car-icon-bg`, `--car-icon-fg` |
| Live flights status line (`.flights-status`) | shared tokens only: `--surface`, `--line`, `--shadow-2`, `--radius-full`, `--text-xs`, `--text-muted`; error `--danger` on `--danger-soft`. Planes use the `plane` map symbol (an SDF like the others), turned by the source's `heading` field |
| Body › Overview (3D body) | `--muscle-0…4` (muscle colour by recent work, none → most; 0 is also every untracked muscle), `--muscle-tendon`, `--muscle-bone`; the picked muscle is `--map-select` |
| Record panel › linked record / calculated field | `a.lv-rec` (the other record's name as a link, Change button beside it); `.lv-calc` (worked out, not tappable) |
| Map tools | `.map-tools` / `.map-tool` (`--map-tool-size`): small icon buttons on the map, top right; Basemaps and Legend (`.legend-panel`, `--legend-w`; `.lg-note`: the live radar's source and scan time) open to their left |
| Map › tapped feature / stacks | focus layers in `map.js`: the feature in its layer colour with an accent ring, a ring that spreads and fades on the tap, a fade on close (no motion with reduced motion); `stacks` count bubble (`--ink` on `--map-halo`) |
| Layers panel › base layers and groups | `.base-row` (a layer not made yet, unticked, quieter name), `.group-icon` (`groupIcon`) |
| Map › my location | `.me-marker` (dot `--me-dot-size`) with `.me-cone`, the heading cone (`--me-cone-size`, `--info` fading out), shown once a heading is known (`.has-heading`); the marker turns with the map |
| Record panel › photo / location field | `.lv-photo` (whole picture, up to `--field-photo-max-h`), `.lv-photo-field`; `.lv-loc` (value on its own line, then Map and Here) |
| Record panel › asset photo | `--record-hero-max-h` (the whole photo, never cropped, up to this tall), `--record-hero-empty-h` (no photo yet); tap → full screen (`dialog.photo-full`) |
| Vehicle › Tires | `--tire-body-radius` (the car outline between the tyres, rounder at the front) |
| Vehicle › Live (`css/vehicle-live.css`) | `--text-live` (speed and engine speed), `--text-live-full`, `--text-live-full-tall` (upright) and `--text-live-tile-full` (the driving screen, sized to be read from the driver's seat) |
| Calendar (`js/ui/calendar.js`, `css/calendar.css`) | `--cal-hour-h` (an hour in Day / Week), `--cal-gutter-w` (hour labels, and the times in List; 44 px in the phone's grid), `--cal-item-min-h` (shortest block, a 24 px target), `--cal-bar-w` (the calendar colour bar), `--cal-tint` (how much of the calendar's colour fills an event), `--cal-now` (the current time line, `--danger`), `--cal-mday-min-h` (a day in Month), `--cal-dialog-w` (the editor on wide screens). A calendar's colour is an accent name: the element carries `data-accent` and `.cal-c` reads that accent's own `--_acc-l` / `--_acc-d` into `--c` (like the accent swatches) |
| Ask Otto | `--pulse-duration` (the "thinking" dots) |
| Browser bar | `--chrome-light`, `--chrome-dark` (meta theme-color) |
| Run-time (set per element from JS) | `--c` (a layer's or accent's colour on its swatch) |
| model-viewer's own settings | `--poster-color`, `--progress-bar-color` (set to `transparent` on `<model-viewer>`; not ours, so not in tokens.css) |

Older alias names (`--bg`, `--surface`, `--raised`, `--line`, `--ink`, `--muted`, `--accent-ink`, `--warn`, `--bad`, `--pos`,
`--chart-1…3`, `--glass`, `--radius`, `--gap`) still work; new code uses the semantic names.

### Adding a token
1. First try the semantic tokens. Most "I need a new colour" cases are `--text-secondary`, `--accent-soft` or a `-soft` status.
2. Still needed? Add it to the **Component tokens** block of `tokens.css`, named `--<component>-<part>`, with a comment saying what it is for,
   and add it to the §1.6 table here in the same commit. Colour tokens need light and dark values that pass contrast
   (text 4.5:1, controls and map marks 3:1) on the surfaces they sit on.
3. Never add a general-purpose value (a new spacing step, a new grey). Those belong to the token set itself and change only with Samuel.

## 2. Components (use these; extend them, don't copy them)
| Component | Where | Notes |
|---|---|---|
| DOM builder `h()`, `clear()`, `icon(name, size)`, `toast(msg)` | `js/util.js` | Icons are one 24-grid line set in `ICONS`; add new ones there. Toast = the one status message (`role=status`). |
| Money / dates | `money(cents)`, `date()`, `dateTime()` in `js/util.js`; `amount(cents)` / `amountClass(cents)` in `js/ui/amount.js` for a transaction | Money is integer cents; minus sign is "−" (so colour is never the only cue). |
| Buttons | `.btn` (primary: accent fill), `.btn.ghost`, `.btn.sm`, `.btn.danger`, `.icon-btn` (+ `aria-label`), `.chip`, `.seg` (segmented radiogroup) | 44px tall on iPhone. |
| Forms | `.form-row`, `.form-field`, `.form-label`, `.form-hint`, `.form-msg`, `.check`, `.radio` | Inputs use `--border-control`; 16px text on touch (no iOS zoom). |
| Badges | `.badge` | Status words in tables. |
| Page | `.page`, `.page-title`, `.toolbar` (sticky), `.block` (a section card), `.empty` / `.empty-note` | Every module page is a full page (`js/ui/pages.js`). |
| Data table | `tablePage()` in `js/ui/pages.js`; `table.data` (`.dense`), `td.num`, `.pos`, `.amt.charge-N` (column type `charge`) | Sort on header press, drag headers to reorder (`dragHeader`), Alt+←/→, and the **Columns** menu (`columnsButton` in `js/ui/columns.js`) on every table. Declare tables in `js/modules.js`. |
| Attribute table (map) | `js/ui/attribute-table.js` | Tabs (Tasks, Projects, each layer on), resize bar, selection set, Map extent. |
| Record panel | `js/ui/record.js`, `js/ui/panel.js`; `.record-head`, `.record-hero` (asset photo), `.record-tabs`, `dl.fields` (hairlines), `.work-list` | Docked right / bottom sheet on iPhone; Details · Work · Attachments · History. |
| Left panel | `js/ui/layerpanel.js`; `.lp`, `.lp-bar`, `.lp-pick`, `.layer-group`, `.layer-row`, `.layer-editor`, `.legend` | Layers + work layers; ⋯ menus. |
| Menus | `.pop-menu` + `.pop-item` (⋯ menus, arrow keys, Escape returns focus), `.cols-menu` | |
| Dialogs and full pages | `<dialog>` (radius-lg), `.add-page` (Add layers) | Full screen on iPhone. |
| Cards and charts | `.dash-grid`, `.dash-card`, `.kpis`/`.kpi`, `bars()`, `line()`, `pairs()`, `hbars()` in `js/ui/charts.js` | Each chart has a screen-reader table. Chart colours: `--chart-1…3` / layer colours. |
| Map popup | `js/ui/popup.js`; `.feat-pop`, `.pop-pager`, `.pop-text` (a live layer's long text, e.g. a warning's NWS text: folded in a `<details>`, scrolls inside) | Stacked points page with arrows. Live weather layers (`js/live.js`) add a page each after the features, with the value read at the tapped spot. |
| Search | `mountSearch()` in `js/ui/search.js` | Header search; on the map, the floating map search. |
| Ask Otto | `js/ui/chat.js`; `.chat-panel`, `.msg` | |
| Account card | `js/ui/account.js`; `.account-card`, `.ac-dot` (accent swatches use `data-accent`) | |
| Layout editor | `.le-panes` (arrange beside preview from 960 px), `.le-section`, `.le-field`, `.le-grip` (drag handle, `touch-action: none`), `.le-tools` | Drag by the grip or use the arrows; every action also has a button. |
| Admin list (Structure, Layers) | `.st-list` / `.st-field` / `.st-row` (label, type on the right, key in mono below), tap → `.st-edit` in place; `.ls-line` + `.ls-order` for up / down | Lists of definitions: one hairline row each, edited where it is. No delete buttons: hide instead. |
| Record layout | `js/ui/layout-view.js` (`layoutView(layout, ctx)`), layouts in the database (`asset_classes / asset_types / activities.layout`, Admin › Layouts) with `js/layouts.js` as the fallback; `.lv-section`, `.lv-head`, `.lv-empty`, `.lv-note`, `.lv-form`, `.activity-block` | Every kind of record with a layout looks the same: sections with Edit, empty fields as "—". Use the shared form styles (`.form-grid`, `.form-field`). |
| 3D viewer | `js/ui/viewer3d.js` | `<model-viewer>`; models in the `models` bucket, or shipped with the app (`app:models/…`). `openViewer(model, { onLoad })` lets a module finish the model (Body colours it). |
| Admin Layers table | `.ls-fc` (feature class picker on each row), upload form `.lu-list` / `.lu-item` (one card per file: goes into, name, feature class, name by, replace by), `.is-bad` (a file that can't be read), `.lu-head` | `featureClassSelect()` in `admin-layers.js` is the one feature-class picker. |
| GIS integration upload card | `.lu-item` with Layer type, `.lu-fields` (a `<details>` table: field, alias input, type select) | Admin › GIS integration. |
| Layer type mark, No location | `.badge.layer-type` ("Asset" after a layer's name on the panel), `.badge.no-loc` (a table row with no location) | Muted, no capitals. |
| Panel layers list (Admin › Layers) | `js/ui/admin-panel-layers.js`; `.pl-group`, `.pl-head` (feature class band), `.pl-row` (`.is-hidden`), `.pl-name`, `.pl-fc`, `.pl-type`, `.pl-color` | One row per map layer; arrows reorder within its heading. |
| Home cards | `js/ui/home.js`; `.home-card` (a `.dash-card`, its heading links to the module), `.home-stats` / `.home-stat` (`.pos`, `.warn`), `.home-list` / `.home-item` (time, title, sub), `.home-sub` | One card per module: Money, Today, Health, Vehicle; each loads on its own. |
| Movable panel | `js/ui/movable.js` `movable(el, { key, handle, docked, widthVar, floatClass, phone })`; `.mv-resize` (corner grip, also the keyboard handle), `.mv-edge` (docked width), `.is-floating`, `body.layers-floating` | Header drag moves, corner resizes, double-click / Enter puts back; iPhone: `phone: 'sheet'` drags the height. |
| Feature class headings (Layers panel) | `.layer-group > .layer-class` on `--bg-sunken`, `.group-parent` (the parent class, muted: "Land ›") | One per feature class, in the Feature classes list's order. |
| New class (while importing) | `js/ui/new-class.js` `newClassForm({ kind, id, existing, onSaved, onCancel })`; `.new-class` (the form in place of the picker), `.lu-offer` (use it for the other files) | Warns on a name close to an existing class (`closeTo`). |
| Libraries | `js/ui/admin-libraries.js` (`#library-pick`, `.lib-value` rows: rename, Under, up / down, Retire / Offer again) | Values are retired, never deleted; a lookup field shows the label. |
| Shape editor | `js/ui/edit-shape.js`; `.edit-bar` (bottom toolbar: Undo, Redo, Here / Add points, Delete point, Cancel, Save; `role=toolbar`), `.edit-vertex` (a handle, 44 px target, arrow keys nudge), `.edit-mid` (+ between points), `.edit-undo` (Undo after saving) | On iPhone the bottom sheets fold away while editing (`body.is-editing-shape`). Map taps go to the editor (`setEditing` in `map.js`). |
| Calendar | `renderCalendar(nav)` in `js/ui/calendar.js` (page kind `calendar`); `.cal-bar`, `.cal-views` (Day · Week · Month · List, `aria-pressed`), `.cal-grid` (`.cal-strip` all-day / Tasks due, `.cal-col`, `.cal-item` an event or task block, `.is-task` dashed, `.cal-now`), `.cal-mday` (a Month day, a button that opens Day), `.cal-aday` / `.cal-arow` (List), `dialog.cal-editor` (event editor; full screen on iPhone; `.cal-confirm` delete step), `.cal-cals` (Calendars: show, rename, colour, add) | An event is a button, a task a link to its record. Times are New York time. Drag to move / resize on wide screens only; on the phone a tap opens the editor. |
| Map helpers | `js/map.js` (`ensureLayers`, `fitGeometry`, `fitGeometries`, `highlight`, `onStyle`), `js/car.js` | Map colours come from tokens (§1, §1.6). |

## 2.5 Words (Samuel, Dec 28: "We'll use the ESRI ArcPro Agol terminology like feature class, layer, feature")

On screen, OTTO uses the words of ArcGIS Pro and ArcGIS Online. Every session follows this list. It covers wording only: table and column names stay as they are unless Samuel approves a change.

| Say | Meaning in OTTO | Not |
|---|---|---|
| **Feature** | one row with a shape on the map (a lot, a hydrant, an asset with a location) | "item", "thing", "dot" |
| **Record** | a row with no shape (a bill, a task without a place) | |
| **Feature class** | a kind of feature that shares fields: Vehicle, Land › Parcels, Water… (`asset_classes` + the Feature classes list; `layer_sources.feature_class`) | "asset class" (since build next-2026-12-28.4) |
| Asset group, asset type | the two levels under a feature class, as in the ArcGIS Utility Network | |
| **Layer** | how a feature class (or a filtered part of one) is drawn on the map: symbols, filter, zoom range, on / off | "set", "overlay" |
| Group layer | a heading of layers in the Layers panel | |
| **Attribute table** | the table of a layer's features (the bottom panel) | "data grid" |
| **Field**, alias | a column; the alias is the label shown | "property", "attribute" on its own |
| **Display field** | the field that names a feature in its pop-up and lists | "Name features by" (until .5) |
| **Pop-up** | the box when a feature is tapped | "callout", "tooltip" |
| **Basemap** | the map under the layers | "background" |
| **Symbology** / style | how a layer is drawn; "Style" is the Map Viewer word on buttons | |
| **Filter** | a layer's conditions (a definition query in Pro) | |
| **Vertex**, vertices | the points of a line or polygon being edited ("Edit vertices", "Delete vertex") | "point", for a corner of a shape |
| **Append**, matching field | adding a file's features to a layer that's there; features with the same value in the matching field are updated | "replace" |
| **OBJECTID** / **GlobalID** | the row number (`id`) and the permanent ID set by the database (`gis_features.global_id`, shown as "GlobalID") | |
| Domain | a list of allowed values for a field. In OTTO these are **Libraries** (Admin › Libraries), Samuel's own word: keep "Library" until he decides | |

**One clash, kept for now:** in ArcGIS Pro a **layout** is a print page. In OTTO, Admin › Layouts arranges a record's fields in the side panel; the ArcGIS word for that is closer to a **form** (Field Maps / Map Viewer "Forms") or pop-up configuration. Recommendation: rename the screen to **Forms** when Samuel agrees. The tables (`asset_classes.layout`…) keep their names either way.

Checked against Esri's own terms from knowledge of ArcGIS Pro 3.x / ArcGIS Online. Esri's documentation site isn't reachable from the code sessions, so look up any new word there before adding it here.

## 3. Layout and behaviour rules
- The header (OTTO menu · page tabs · search · Ask Otto · account) is the same everywhere. Every module but Map is a full page.
- Panels, the attribute table and the record panel sit flush to the screen edge they come from. The map's button panel floats.
- iPhone first: test at 390×844 and look at every changed screen; touch targets ≥ 44px; side panels become bottom sheets.
- Accessibility: WCAG 2.2 AA, zero axe violations on every screen a test touches; keyboard for everything (arrows in menus and tabs, Escape closes).
- Words: plain and short; sentence case; "task" in the UI (the table is `todos`).

## 4. Working with the lead session
The lead session owns this file, `tokens.css`, the shared components above, the map and every database change (see `docs/AGENTS.md`).
A module session that needs a new shared component or a new token for its component adds it with this file in the same commit;
the lead reviews it when merging.
