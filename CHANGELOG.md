# Changelog

All notable changes to `opencode-go-model-limits`.

## 0.3.1

- Burn sorting now puts free / `0.0x` models first and unknown prices last (sidebar
  sections and Insights → Details).
- `parseJsonc` keeps `,}` and `,]` sequences inside string literals intact.
- Section collapse/expand keys are stable across section reordering.
- Renaming a custom list updates `sections[].list` and `favoritesList`; deleting a list
  cleans up sections and resets the favorites list after confirmation.
- Settings changes reschedule the refresh timer immediately.
- The icon gap prompt preserves spaces; colors are validated against `#rgb`/`#rrggbb`
  and known theme role names.
- `formatPriceValue` keeps precision for very small prices.
- Invalid `release_date` values and non-object config roots are handled gracefully.
- Insights footer shows the range shortcut only on the Changes tab.

## 0.3.0

- Pricing v2: configurable input/output/cache token weights, cache-write TTL selection,
  context-tier overrides via `contextTokens`, and peak multipliers via
  `pricing.peak` (`off` / `current` / `average`).
- Peak glyph (`↯` by default) with `icons.activePeak` modes (`replace` / `extra` / `off`);
  the active model is highlighted during peak windows.
- Settings → Pricing, Insights Summary and Details show the full formula breakdown.
- Minute clock keeps `peak: "current"` accurate across window boundaries.

## 0.2.0

- Insights panel (`/go-models insights`): Changes, New, Summary and Details tabs with
  keyboard/click navigation, range filter, formula breakdown and per-model history.

## 0.1.8

- Favorite picker keeps the cursor on the last toggled model when reopened.

## 0.1.7

- Searchable favorites picker (`/go-models favorite`) and model picker for every custom
  list; `favoritesList` config option.

## 0.1.6

- Added `pastel`, `muted` and `opencode` multiplier palettes.

## 0.1.5

- Settings wizard (`/go-models settings`) editing the JSONC config through
  `jsonc-parser` while preserving comments and formatting.

## 0.1.4

- Multiplier color palettes: `traffic`, `ocean`, `rainbow`, `grayscale`, `custom`
  (log/linear scales, custom stops).

## 0.1.3

- `/go-models` opens an interactive action menu; added `/go-models help`
  (`?`, `-h`); fixed slash-command argument parsing.

## 0.1.2

- Truncated sections get a clickable `▸ +N more` / `▾ show fewer` toggle; expansion is
  ephemeral and can be disabled per section with `expandable: false`.

## 0.1.1

- Configurable icons: `single`/`multiple` mode, priority order, gap, custom glyphs.
- Smart model-name truncation preserving distinguishing suffixes (`name.truncate`).
- Color role configuration (`heading`, `name`, `active`, `detail`, `faint`) and
  `name.activeBold`.

## 0.1.0

- Initial plugin: Go model catalog from `https://opencode.ai/inference/go/v1/models`,
  configurable sidebar sections, built-in and custom lists, burn-rate multipliers,
  local snapshot/history, change lists, toast alerts, `/go-models` commands, JSONC
  config and local state.
