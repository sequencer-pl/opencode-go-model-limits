# opencode-go-model-limits

OpenCode Go model allowances, burn-rate multipliers and change tracking in the OpenCode TUI sidebar.

The plugin reads the public OpenCode Go model catalog and turns it into configurable
sidebar sections: a global list, new models, limit-free models, models whose price or
limit changed recently, and your own named lists such as favorites or role-based picks.
No API keys, cookies or workspace configuration are needed.

```text
▼ Go Models                      go · 10:12

  Favorites · 4
  ● ✦ 1.0x DeepSeek V4.1 Flash 1214   $100
      4.1x GLM-5.3                    $200
      5.1x GPT-6 Luna                  $15
      0.5x Hy4.1 flash                $100

  New · 8
    ✦ 13x Kimi K3.2 Flash              $15
    ✦ 2.5x SubQ Savant 1.4             $30
    …

  Price changed · 1
    ↑ 4.1x GLM-5.3                      $200

  No limit · 2
    ∞ 0.0x Beam Contributor            free
    ∞ 0.0x Iceman Contributor Free     free

  All · 24 rows                        ▸
```

`●` is the currently selected Go model, `✦` marks a new model (release date within the
configured window), `↑` / `↓` / `~` mark a recent price or limit change, and `∞` marks a
model that does not consume the Go allowance.

## Requirements

- OpenCode 2.x with TUI plugin support (developed and tested on OpenCode 2.6.7).
- No runtime credentials: the plugin only calls `https://opencode.ai/inference/go/v1/models`.

## Install

From npm:

```sh
opencode plugin add opencode-go-model-limits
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
  "outputWeight": 0.3,             // blended price = input + outputWeight * output
  "sections": [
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
  "columns": ["mult", "name", "limit"], // also: "price", "context"
  "nameMaxChars": 26,
  "colors": {
    "goodUpTo": 1.5,
    "warnUpTo": 5,
    "good": "success",             // theme color name or #rrggbb
    "warning": "warning",
    "bad": "error"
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

### Sections

Sections render in the exact order of the `sections` array. Each section accepts:

| Key         | Meaning                                                                 |
| ----------- | ----------------------------------------------------------------------- |
| `list`      | Required. A built-in list id or a key from `lists`.                     |
| `title`     | Header text. Defaults to the built-in title or the list name.           |
| `collapsed` | Start collapsed (default `false`). Collapse state is stored per TUI.    |
| `limit`     | Show at most this many rows, with a `… +N more` footer.                 |
| `sort`      | `burn`, `name`, `limit`, `config`, `new` or `changed`.                  |
| `withinDays`| Override `history.changedWithinDays` for changed lists in this section. |
| `showEmpty` | Keep the section visible when it has no rows (default `false`).         |

Default sort: `burn` for `all` and `featured`, `new` for `new`, `changed` for the
`changed*` lists, `name` for `no-limit`, and `config` order for custom lists.

### Built-in lists

| List            | Rows                                                                     |
| --------------- | ------------------------------------------------------------------------ |
| `all`           | Every model matching `showTypes`.                                        |
| `new`           | Models whose `release_date` is inside `new.withinDays` days of today.     |
| `no-limit`      | Models without a monthly allowance on the selected plan, or free models.  |
| `featured`      | Models flagged `go.featured` by the API.                                 |
| `changed-price` | Models with a recorded price change inside the change window.            |
| `changed-limit` | Models with a recorded allowance change inside the change window.         |
| `changed`       | Union of `changed-price` and `changed-limit`.                            |

Custom lists live under `lists` and keep the order you write. An id that does not exist
is shown as `⚠ ? id` instead of silently disappearing.

### How the multiplier is calculated

OpenCode Go models share one allowance; each model's monthly limit controls how fast it
drains that shared pool. The plugin mirrors that as a relative burn rate:

```text
blended = input price + outputWeight * output price   (USD per 1M tokens)
burn    = blended / monthly limit for the selected plan
mult    = burn / baseline burn
```

- `baseline: "min"` uses the cheapest paid model in `showTypes` as `1.0x`.
- Any other baseline is matched by model id (case-insensitive); if it is missing or has
  no price/limit, the plugin falls back to `min`.
- A model without a positive monthly limit or with zero price is shown as `0.0x` and
  `free` (no allowance consumed).
- Missing price or limit data renders as `?` in muted color.
- Base input/output prices are used. Context-tier overrides and peak-hour multipliers are
  recorded as price changes, but are not yet folded into the burn multiplier.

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

- `/go-models` or `/go-models status` — summary toast: model counts, last refresh,
  config warnings.
- `/go-models refresh` — reload config and fetch immediately.
- `/go-models toggle` — show or hide the sidebar panel.
- Command palette: **Go Models: Refresh**, **Go Models: Toggle sidebar panel**.

The panel header toggles the whole panel; each section header toggles that section.
Section collapse state and panel visibility persist in OpenCode's plugin storage.

## Data and privacy

- One unauthenticated `GET https://opencode.ai/inference/go/v1/models` per refresh.
- No API keys, cookies, workspace ids or account data are read or sent.
- Snapshot and change history stay in `~/.local/share/opencode/go-models/state.json`.
- If a fetch fails, the last successful snapshot remains visible with an offline marker;
  a manual refresh reports the error in a toast.

## Known limitations

- "New" is derived from `release_date`, because the public models endpoint has no
  explicit new flag. Console's own "New" badges can differ slightly.
- Context-tier pricing and peak-hour multipliers are stored and diffed, but not yet
  included in the burn-rate formula.
- History starts at install time; changes made before the first run are not available.
- The models endpoint is public but not a formal API contract; if it changes, the plugin
  keeps the last snapshot and reports a fetch error.

## Roadmap

- v0.2: `/go-models insights` full-screen panel with Changes / New / Summary tabs.
- Later: tier and peak-aware pricing, per-section overrides, export.

## Development

```sh
npm install
npm test          # pure core tests with node --test
npm run build     # compile src/tui.tsx -> dist/tui.js
```

The tests cover JSONC config parsing, config validation, model normalization, burn-rate
math, new/changed classification, snapshot diffing and section building.

## License

MIT
