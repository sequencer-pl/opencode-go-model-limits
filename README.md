# opencode-go-model-limits

[![npm version](https://img.shields.io/npm/v/opencode-go-model-limits.svg)](https://www.npmjs.com/package/opencode-go-model-limits)
[![CI](https://github.com/sequencer-pl/opencode-go-model-limits/actions/workflows/ci.yml/badge.svg)](https://github.com/sequencer-pl/opencode-go-model-limits/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

OpenCode Go model allowances, burn-rate multipliers and change tracking in the OpenCode TUI sidebar.

The plugin reads the public OpenCode Go model catalog and turns it into configurable
sidebar sections: the active model, a global list, new models, limit-free models, models
whose price or limit changed recently, and your own named lists such as favorites or
role-based picks.
It also ships an Insights panel (changes, new models, summary, per-model formula details),
a settings wizard, a searchable favorites picker, color palettes and optional peak/cache/
context-tier aware pricing. No API keys, cookies or workspace configuration are needed.

## Screenshots

### Sidebar

![Sidebar with sections, peak glyph and pastel multipliers](https://raw.githubusercontent.com/sequencer-pl/opencode-go-model-limits/main/docs/sidebar.svg)

### Insights panel

![Insights panel showing formula details for the active model](https://raw.githubusercontent.com/sequencer-pl/opencode-go-model-limits/main/docs/insights.svg)

### Settings wizard

![Settings wizard menu](https://raw.githubusercontent.com/sequencer-pl/opencode-go-model-limits/main/docs/settings.svg)

```text
▼ Go Models                      go · 10:12

  Favorites · 4
  ● 1.0x DeepSeek V4.1 Flash 1214   $100
    4.1x GLM-5.3                    $200
    5.1x GPT-6 Luna                  $15
    0.5x Hy4.1 flash                $100

  New · 8
    ✦ 13x Kimi K3.2 Flash            $15
    ✦ 2.5x SubQ Savant 1.4           $30
    ✦ 2.5x SubQ Savant 1.5           $30
    …

  Price changed · 1
    ↑ 4.1x GLM-5.3                   $200

  No limit · 2
    ∞ 0.0x Beam Contributor          free
    ∞ 0.0x Iceman Contributor Free   free

  All · 24 rows                      ▸
```

Icons: `●` selected Go model, `✦` new model (release date within the configured
window), `↑` / `↓` / `~` recent price or limit change, `↯` peak pricing factor active,
`∞` model that does not consume the Go allowance, `⚠` unknown custom-list entry. With
the default `single` icon mode the highest-priority icon is shown; `multiple` mode
shows every applicable icon. The selected model's name is also bold and accent-colored
by default; while the selected model is in a peak window, `↯` replaces `●` by default
(`icons.activePeak`).

## Requirements

- OpenCode 2.x with TUI plugin support (developed and tested on OpenCode 2.6.7).
- No runtime credentials: the plugin only calls `https://opencode.ai/inference/go/v1/models`.

## Install

From npm:

```sh
opencode plugin add opencode-go-model-limits
```

Or directly from GitHub (the repository includes the built `dist/`):

```sh
opencode plugin add github:sequencer-pl/opencode-go-model-limits
```

Then restart OpenCode or run `/reload`.

From a local checkout:

```sh
npm install
npm run build
```

Add the directory to `plugins` in `~/.config/opencode/cli.json`:

```jsonc
{
  "plugins": [
    "other-tui-plugins",
    {
      "package": "/absolute/path/to/opencode-go-model-limits",
      "options": {}
    }
  ]
}
```

The local package resolves `./tui` to `dist/tui.js`; run `npm run build` after changing
the source.

## Configuration

The optional config file lives at `~/.config/opencode/go-models.jsonc` (JSON with
comments and trailing commas is fine). Every key is optional; defaults are shown below.

```jsonc
{
  "plan": "go",                    // "go" | "go-plus" | "go-teams"
  "refreshMinutes": 30,            // fetch interval, 1..1440
  "showTypes": ["chat"],           // "chat" | "decision" | "embedding"
  "new": {
    "withinDays": 14               // release_date window for the "new" list
  },
  "baseline": "min",               // "min" or a model id, e.g. "deepseek-v4.1-flash"
  "pricing": {
    "inputWeight": 1,              // relative token weights
    "outputWeight": 0.3,           // legacy top-level outputWeight is an alias
    "cacheReadWeight": 0,          // 0 = ignore cache prices (default)
    "cacheWriteWeight": 0,
    "cacheWriteTtl": "min",        // "min" or a TTL key like "30m" / "1h" / "12h"
    "peak": "off",                 // "off" | "current" | "average"
    "contextTokens": null          // null = base tier; number = apply context overrides
  },
  "sections": [
    { "list": "active", "title": "Active" },
    { "list": "new", "title": "New" },
    { "list": "changed-price", "title": "Price changed" },
    { "list": "changed-limit", "title": "Limit changed" },
    { "list": "no-limit", "title": "No limit" },
    { "list": "all", "title": "All" }
  ],
  "lists": {
    // custom named lists; ids are OpenCode Go model ids
    // "favorites": ["deepseek-v4.1-flash", "glm-5.3"]
  },
  "favoritesList": "favorites",   // custom list managed by /go-models favorite
  "columns": ["mult", "name", "limit"], // also: "price", "context"
  "name": {
    "maxChars": 24,                // 4..80 (legacy alias: top-level nameMaxChars)
    "truncate": "smart",           // "smart" | "middle" | "end"
    "activeBold": true             // bold the selected model's name
  },
  "icons": {
    "mode": "single",              // "single" (one priority icon) | "multiple"
    "activePeak": "replace",       // "replace" | "extra" | "off" (highlight active model in peak)
    "priority": ["missing", "active", "new", "changed", "peak", "no-limit"],
    "gap": " ",                    // separator after/between icons, max 4 characters
    "glyphs": {
      "active": "●",
      "new": "✦",
      "up": "↑",
      "down": "↓",
      "changed": "~",
      "peak": "↯",
      "no-limit": "∞",
      "missing": "⚠"
    }
  },
  "colors": {
    "heading": "muted",            // section headers
    "name": "text",                // normal model names
    "active": "accent",            // selected model name and icon
    "detail": "muted",             // limit, price, context
    "faint": "faint",              // counts, empty rows, "+N more"
    "good": "success",             // theme color name or #rrggbb
    "warning": "warning",
    "bad": "error",
    "goodUpTo": 1.5,               // traffic palette thresholds for good/warning
    "warnUpTo": 5,
    "palette": "traffic",          // traffic | ocean | rainbow | grayscale | pastel | muted | opencode | custom
    "paletteScale": "log",         // log | linear for gradient palettes
    "paletteMin": 0.5,             // multiplier mapped to the first gradient stop
    "paletteMax": 50,              // multiplier mapped to the last gradient stop
    "paletteStops": []             // custom colors (or override a preset); needs 2+ entries
  },
  "history": {
    "changedWithinDays": 14,       // window for changed-* lists and row markers
    "retentionDays": 90,           // drop history older than this
    "maxEntries": 1000
  },
  "alerts": {
    "toastOnLimitChange": true,
    "toastOnPriceChange": true
  }
}
```

Set `OPENCODE_GO_MODELS_CONFIG` to use a different config file, or
`OPENCODE_GO_MODELS_DATA_DIR` to move the local snapshot/history directory.

The config is re-read on every refresh (automatic or `/go-models refresh`), so edits
apply without restarting OpenCode.

### Model names

`name.maxChars` caps the displayed name. `name.truncate` picks how it is shortened:

- `smart` (default): keeps the trailing word(s) that distinguish models (`Fast`, `Free`,
  `Pro`, `1214`, ...) when they fit in roughly 40% of the width, and cuts the middle:
  `DeepSeek V4.1 Flash 1214 Fast` → `DeepSeek V4.1 Fl…1214 Fast`.
- `middle`: a balanced middle cut, half prefix and half suffix.
- `end`: classic end truncation (keeps the beginning only).

If the last word itself is too long for `smart`, it falls back to `middle`.
`name.activeBold` controls whether the selected model's name is rendered in bold
(default `true`).

### Icons

Each row can carry several applicable icons: `missing` (unknown custom-list entry),
`active` (selected model), `new` (release date inside `new.withinDays`), `changed`
(price or limit changed inside the window), `peak` (active peak factor > 1) and
`no-limit` (free model / no allowance).

- `icons.mode: "single"` (default) shows only the first applicable icon according to
  `icons.priority`; `multiple` shows every applicable icon in that order, separated by
  `icons.gap`, and aligns the multiplier column using the widest row in the section.
- In the `changed-price`, `changed-limit` and `changed` sections the `changed` icon
  (`↑` / `↓` / `~`) is promoted above `new`, `active`, `peak` and `no-limit`, so the
  direction of the recorded change is always visible — even on new or active rows (the
  active row's name stays bold and accent-colored). Set `sections[].iconPriority` to
  override the order for one section, e.g. `["new", "changed", "active"]`. In `multiple`
  mode the change icon simply comes first and the other icons remain visible.
- `icons.priority` accepts any subset of `missing`, `active`, `new`, `changed`, `peak`,
  `no-limit`. Default order: `missing`, `active`, `new`, `changed`, `peak`, `no-limit`.
  For example with the default, a new free model shows `✦` (not `∞`), while an active
  new model shows `●` (its name is still accent-colored and bold).
- `icons.activePeak`: `"replace"` (default) shows the `peak` glyph instead of `●` on
  the active row while its peak factor is > 1; `"extra"` shows `●` and `peak` together;
  `"off"` disables the special active highlight (normal priority still applies).
  `replace` / `extra` only apply when `active` would otherwise be the selected icon, so
  they do not hide a higher-priority icon such as `changed` in a changed section.
- `icons.glyphs` overrides any individual glyph (`active`, `new`, `up`, `down`,
  `changed`, `peak`, `no-limit`, `missing`); values must be 1–4 characters.
- `icons.gap` is appended after each icon and joins icons in `multiple` mode
  (default one space, at most 4 characters).

### Colors

All color values accept a theme role name (`text`, `muted`, `faint`, `accent`,
`success`, `warning`, `error`, `good`, `bad`) or a `#rrggbb` hex color.

| Role      | Default | Used for                                             |
| --------- | ------- | ---------------------------------------------------- |
| `heading` | `muted` | Section headers                                      |
| `name`    | `text`  | Normal model names                                   |
| `active`  | `accent`| Selected model name and `active` icon                |
| `detail`  | `muted` | Limit, price and context columns                     |
| `faint`   | `faint` | Counts, empty rows, `+N more`, no-limit icon         |
| `good`    | `success` | Low burn multiplier, good price/limit changes       |
| `warning` | `warning` | Middle burn multiplier and medium change indicators |
| `bad`     | `error` | High burn multiplier, bad price/limit changes        |

`colors.goodUpTo` and `colors.warnUpTo` set the multiplier thresholds for `good` and
`warning`; values above `warnUpTo` use `bad`. The defaults keep the data-first look:
muted section headers, primary-colored model names and a single accent+bold selected
row. For an OpenCode-like hierarchy set e.g. `heading: "text"`, `name: "muted"`,
`detail: "faint"`.

### Multiplier palettes

`colors.palette` changes how the burn multiplier is colored:

| Palette     | Look                                                                 |
| ----------- | -------------------------------------------------------------------- |
| `traffic`   | Default three-step `good` / `warning` / `bad` thresholds             |
| `ocean`     | Blue → cyan → green → yellow → orange gradient                       |
| `rainbow`   | Blue → cyan → green → yellow → orange → red → magenta gradient       |
| `grayscale` | Dim gray → bright gray gradient                                      |
| `pastel`    | Soft blue → cyan → mint → butter → peach gradient                    |
| `muted`     | Subdued blue-grey → sage → sand → dusty rose                         |
| `opencode`  | Cool blues warming through cream into orange (OpenCode-style)        |
| `custom`    | Your own `colors.paletteStops` list (at least two colors)            |

Gradient palettes map the multiplier onto the stops with a logarithmic scale by default
(`paletteScale: "log"`; switch to `"linear"` if you prefer), anchored at `paletteMin`
(default `0.5`) and `paletteMax` (default `50`). Free / no-limit rows and unknown values
use the first stop (or the `muted` role if no gradient is configured). Stops accept
`#rgb` / `#rrggbb` hex values (interpolated smoothly) or theme color names (nearest stop
is used).

```jsonc
"colors": {
  "palette": "ocean",
  "paletteScale": "log",
  "paletteMin": 0.5,
  "paletteMax": 50
}
```

`paletteStops` can also override a preset gradient, e.g.
`["#38bdf8", "#34d399", "#fb923c"]`.

### Sections

Sections render in the exact order of the `sections` array. Each section accepts:

| Key         | Meaning                                                                 |
| ----------- | ----------------------------------------------------------------------- |
| `list`      | Required. A built-in list id or a key from `lists`.                     |
| `title`     | Header text. Defaults to the built-in title or the list name.           |
| `collapsed` | Start collapsed (default `false`). Collapse state is stored per TUI.    |
| `limit`     | Show at most this many rows, with a `… +N more` footer.                 |
| `expandable`| Make the `+N more` footer clickable to show/hide all remaining rows (default `true`). |
| `sort`      | `burn`, `name`, `limit`, `config`, `new` or `changed`.                  |
| `withinDays`| Override `history.changedWithinDays` for changed lists in this section. |
| `iconPriority` | Per-section icon priority: array of icon keys, e.g. `["changed", "active"]`. Defaults to `icons.priority`; changed-* lists put `changed` first. |
| `highlightActive` | Highlight the active model in this section with `●`, accent name and bold (default `true`). Set `false` to render it as a normal row; other icons still apply. |
| `showEmpty` | Keep the section visible when it has no rows (default `false`).         |

When a section has a `limit`, the footer becomes `▸ +N more`. Clicking it expands all
hidden rows in that section and the footer switches to `▾ show fewer`; clicking again
returns to the configured limit. Expansion is per section and ephemeral: it survives
plugin reloads but resets to `limit` when the TUI exits. Set `"expandable": false` to
keep the old static `… +N more` footer.

In `changed-limit`, and in `changed` when the latest recorded change is a limit change,
the `limit` column shows the old » new value (e.g. `$200 » $100`) instead of the current
limit when the `limit` column is enabled. Other sections keep showing the current limit.

Default sort: `burn` for `all` and `featured`, `new` for `new`, `changed` for the
`changed*` lists, `name` for `no-limit`, and `config` order for custom lists.

### Built-in lists

| List            | Rows                                                                     |
| --------------- | ------------------------------------------------------------------------ |
| `active`        | The currently selected OpenCode Go model (one row; hidden unless `showEmpty` when no Go model is active). |
| `all`           | Every model matching `showTypes`.                                        |
| `new`           | Models whose `release_date` is inside `new.withinDays` days of today.     |
| `no-limit`      | Models without a monthly allowance on the selected plan, or free models.  |
| `featured`      | Models flagged `go.featured` by the API.                                 |
| `changed-price` | Models with a recorded price change inside the change window.            |
| `changed-limit` | Models with a recorded allowance change inside the change window.         |
| `changed`       | Union of `changed-price` and `changed-limit`.                            |

Custom lists live under `lists` and keep the order you write. An id that does not exist
is shown as `⚠ ? id` instead of silently disappearing. `favoritesList` names the custom
list managed by the `/go-models favorite` picker (default `favorites`); it is created on
first use if missing.

### Favorites

`/go-models favorite` opens a searchable model picker: entries marked `✓` are currently
in the favorites list, selecting an entry toggles it and keeps the picker open for more
changes. Esc closes it. `/go-models favorite <model-id>` toggles a single model directly.

The same picker is available in Settings → Lists & sections → Custom lists → Models…
for every custom list; use “Edit ids as text…” when you need bulk edits or custom order.
The Favorites list itself can be switched in Settings → Lists & sections.

### How the multiplier is calculated

OpenCode Go models share one allowance; each model's monthly limit controls how fast it
drains that shared pool. The plugin mirrors that as a relative burn rate:

```text
base prices     = catalog input/output/cache prices
effective prices = base → context tier override (if contextTokens matches) → peak factor
blended = inputWeight * input + outputWeight * output
        + cacheReadWeight * cacheRead + cacheWriteWeight * cacheWrite   (USD per 1M tokens)
burn    = blended / monthly limit for the selected plan
mult    = burn / baseline burn
```

- `baseline: "min"` uses the cheapest paid model in `showTypes` as `1.0x`.
- Any other baseline is matched by model id (case-insensitive); if it is missing or has
  no price/limit, the plugin falls back to `min`.
- A model without a positive monthly limit or with zero price is shown as `0.0x` and
  `free` (no allowance consumed).
- Missing price or limit data renders as `?` in muted color.
- Defaults (`inputWeight: 1`, `outputWeight: 0.3`, cache weights `0`, `peak: "off"`,
  `contextTokens: null`) reproduce the original base-price formula exactly. The legacy
  top-level `outputWeight` key is still accepted as an alias for `pricing.outputWeight`.

#### Pricing v2 options

- **Cache weights:** `cacheReadWeight` / `cacheWriteWeight` are token weights relative
  to `inputWeight` (like the default `outputWeight: 0.3`). When a model has no cache
  price and the corresponding weight is positive, the input price is used (no cache
  discount) and the Details card marks the fallback with `*`. `cacheWriteTtl` selects a
  TTL key from multi-TTL cache-write prices; `"min"` (default) takes the cheapest.
- **Context tiers:** `contextTokens` is an assumed request context size. When set,
  matching `input.overrides` / `output.overrides` rules replace input/output/cache
  prices (e.g. context above 272K on GPT-6 Luna). `null` keeps base prices.
- **Peak hours:** `peak` evaluates `cost.multipliers` conditions (`utc_days.in`,
  `utc_hours.gte/lt`, `any`/`all`):
  - `off` — ignore multipliers (base prices),
  - `current` — apply the factor active right now (e.g. DeepSeek V4.1 Flash / V4 Pro are
    ×2 on Mon–Fri 01:00–04:00 and 06:00–10:00 UTC),
  - `average` — apply the time-weighted average factor over a UTC week (DeepSeek
    ≈ ×1.2083).
  The sidebar refreshes on a 1-minute clock so `current` flips at peak boundaries
  without waiting for the next catalog fetch.

When `pricing.peak` is active and a model's peak factor is greater than 1, the `peak`
glyph (`↯` by default) appears. With `icons.activePeak: "replace"` (default) it replaces
the active `●` on the currently selected model so peak-time testing is obvious; the
active model stays bold/accent-colored. `"extra"` shows both icons, `"off"` disables
the special active-row highlight. On other rows `peak` follows normal icon priority.
Peak changes automatically flip when the hour window opens or closes.

Insights → Details shows the full chain: base prices, context tier, peak factor,
effective prices, weights, `blended`, `burn`, baseline and multiplier.

## History and change tracking

The first successful fetch creates a local baseline in
`~/.local/share/opencode/go-models/state.json`. There is no historical data before that
first run.

On later refreshes the plugin compares the new catalog with the previous snapshot and
records changes to:

- monthly allowances for `go`, `go-plus` and `go-teams`;
- input, output and cache-read prices;
- cache-write definitions, tier overrides and peak-hour multipliers;
- added and removed models.

History older than `history.retentionDays` is pruned, and at most `history.maxEntries`
entries are kept. The `changed-*` lists and row markers read from this history. When a
limit or price changes, the plugin shows a toast (configurable under `alerts`).

## Commands

- `/go-models` (no arguments) — opens an action menu: Refresh now, Toggle sidebar
  panel, Manage favorites, Insights, Settings, Status, Help / usage.
- `/go-models status` — summary toast: model counts, last refresh, config warnings.
- `/go-models refresh` (alias `reload`) — reload config and fetch immediately.
- `/go-models toggle` — show or hide the sidebar panel.
- `/go-models favorite [model-id]` (aliases `fav`, `favorites`) — open the searchable
  favorites picker, or toggle one model by id.
- `/go-models insights` (alias `insight`) — open the Insights panel (toggles it).
- `/go-models settings` (alias `config`) — open the settings wizard.
- `/go-models help` (aliases `?`, `-h`, `--help`) — list commands and the config path.
- An unknown argument shows the usage line in a warning toast.
- Command palette: **Go Models: Refresh**, **Go Models: Toggle sidebar panel**,
  **Go Models: Insights**, **Go Models: Settings**.

The panel header toggles the whole panel; each section header toggles that section.
Section collapse state and panel visibility persist in OpenCode's plugin storage.

## Insights panel

`/go-models insights` opens a full-screen session panel (`session.panel`) with four
tabs:

- **Changes** — recorded history sorted newest first, with a `7d / 14d / 30d / all`
  range filter (`t` cycles). Each row shows time, arrow, model id, kind (`LIMIT`,
  `PRICE`, `NEW`, `REMOVED`) and the `old → new` detail. History starts with the first
  snapshot; before anything changes it explains that no changes have been recorded yet.
- **New** — models whose `release_date` is inside `new.withinDays`, with release date,
  first-seen date, multiplier and monthly limit.
- **Summary** — plan, baseline (and its burn), blended formula, show-types, catalog
  counts (paid, no-limit, new, per-type breakdown), cheapest and most expensive model,
  changes in range/total, history start, first snapshot and last refresh.
- **Details** — sortable model list (cursor `↑/↓` or `j/k`, `PageUp/PageDown`,
  `Home/End`); `Enter` opens the model card with the full formula breakdown
  (`input + outputWeight × output`, limit, burn, baseline, multiplier), prices, cache,
  monthly limits per plan, price-rule flags, metadata and that model's change history.
  `Backspace` or `←` returns to the list.

Keyboard: `1-4`, `Tab` / `Shift+Tab` (or `[` / `]`) switch tabs; `t` cycles the
Changes range; `r` refreshes the catalog; `f` toggles fullscreen; `Esc` closes the
panel. Tab headers, range labels and the model list are also clickable.

## Settings wizard

`/go-models settings` opens a menu-driven settings editor built on OpenCode's native
select/prompt/confirm dialogs. Changes are written immediately to
`~/.config/opencode/go-models.jsonc` through `jsonc-parser`, so comments and formatting
are preserved, and the sidebar updates live without a restart.

Categories:

- **Plan & limits** — plan, baseline (searchable list of catalog models or `min`),
  refresh interval, new-model window.
- **Pricing** — input/output/cache-read/cache-write weights, cache-write TTL, peak mode
  (`off` / `current` / `average`), context token assumption.
- **Display** — name max chars, truncation mode, active bold, columns.
- **Icons** — single/multiple mode, active-peak highlight (`replace` / `extra` / `off`),
  priority order, gap, individual glyphs.
- **Colors & palettes** — palette preset, scale, range, custom stops, traffic
  thresholds, role colors.
- **History & alerts** — changed window, retention, max entries, toast toggles.
- **Lists & sections** — choose the favorites list; create/edit/rename/delete custom
  lists (searchable model picker or bulk text editor); add sections (built-in or custom
  list); edit section title, list source, collapsed, expandable, row limit, sort,
  changed-window override, icon priority, highlight-active, show-empty; move sections
  up/down, move to a numbered position, or delete them.
- **Reset to defaults** — removes all overrides while keeping comments.
- **Show config path** — toast with the active config file location.

Prompts validate ranges and show a warning toast for invalid input; Esc cancels the
current dialog. Optional fields (row limit, sort, changed-window override, custom stops)
use empty input to clear the override.

## Data and privacy

- One unauthenticated `GET https://opencode.ai/inference/go/v1/models` per refresh.
- No API keys, cookies, workspace ids or account data are read or sent.
- Snapshot and change history stay in `~/.local/share/opencode/go-models/state.json`.
- If a fetch fails, the last successful snapshot remains visible with an offline marker;
  a manual refresh reports the error in a toast.

## Known limitations

- "New" is derived from `release_date`, because the public models endpoint has no
  explicit new flag. Console's own "New" badges can differ slightly.
- The burn multiplier is a configurable approximation, not an official OpenCode Console
  estimate: actual cost varies with the real input/output/cache token mix, and the
  `contextTokens` tier assumption is static. Defaults (base prices, `peak: "off"`,
  cache weights `0`) keep the simple `input + outputWeight * output` formula.
- Peak rules currently understand `utc_days.in`, `utc_hours.gte/gt/lt/lte` and nested
  `any`/`all`; unknown condition fields are ignored. Cache prices missing on a model fall
  back to its input price when cache weights are positive (marked with `*` in Details).
- History starts at install time; changes made before the first run are not available.
- The models endpoint is public but not a formal API contract; if it changes, the plugin
  keeps the last snapshot and reports a fetch error.
- TUI plugin APIs evolve between OpenCode releases; developed and tested on OpenCode
  2.6.7.

## Roadmap

- Export snapshot/history as JSON/CSV and more Insights polish (filters, comparisons).
- Optional release workflow with npm trusted publishing.

## Development

```sh
npm install
npm test          # pure core tests with node --test
npm run build     # compile src/tui.tsx -> dist/tui.js
```

`dist/` is committed so GitHub installs work without a build step; CI runs the build
and verifies that committed `dist/` is up to date. `npm pack`/`npm publish` rebuild it
again through the `prepack` script.

The tests cover JSONC config parsing and comment-preserving edits, config validation,
model normalization, burn-rate math, pricing v2 (peak current/average, cache weights,
TTL, context tiers), new/changed classification, snapshot diffing, section building,
favorites, Insights data, palettes and icons.

## License

MIT
