// Pure core for opencode-go-model-limits. No JSX, no Solid, no host imports.
// Keeping the data, config and formatting logic here makes it easy to test
// with plain `node --test` and keeps the TUI layer focused on rendering.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyEdits, modify } from "jsonc-parser";

export const PLUGIN_VERSION = "0.3.1";
export const API_URL = "https://opencode.ai/inference/go/v1/models";
export const STATE_VERSION = 1;

export const VALID_PLANS = ["go", "go-plus", "go-teams"];
export const PLAN_KEYS = ["go", "go-plus", "go-teams"];
export const VALID_COLUMNS = ["mult", "name", "limit", "price", "context"];
export const VALID_SORTS = ["burn", "name", "limit", "config", "new", "changed"];
export const VALID_NAME_TRUNCATE = ["smart", "middle", "end"];
export const VALID_ICON_MODES = ["single", "multiple"];
export const VALID_PALETTES = ["traffic", "ocean", "rainbow", "grayscale", "pastel", "muted", "opencode", "custom"];
export const VALID_PALETTE_SCALES = ["log", "linear"];
export const VALID_PEAK_MODES = ["off", "current", "average"];
export const VALID_ACTIVE_PEAK_MODES = ["replace", "extra", "off"];
export const PALETTE_PRESETS = {
  ocean: ["#38bdf8", "#22d3ee", "#34d399", "#facc15", "#fb923c"],
  rainbow: ["#6366f1", "#3b82f6", "#22d3ee", "#22c55e", "#eab308", "#f97316", "#ef4444", "#d946ef"],
  grayscale: ["#6b7280", "#9ca3af", "#d1d5db", "#f3f4f6"],
  pastel: ["#93c5fd", "#a5f3fc", "#bbf7d0", "#fde68a", "#fdba74"],
  // Same subdued blue-grey → sage → sand → dusty rose palette that
  // opencode-go-usage uses as its fallback theme.
  muted: ["#8b9daf", "#9caf8b", "#c5b88d", "#b08a8a"],
  // Blues for cheap models warming into oranges for expensive ones.
  opencode: ["#5b9cf6", "#7dd3fc", "#fde2b8", "#fb923c", "#e8663d"],
};
export const ICON_KEYS = ["missing", "active", "new", "changed", "peak", "no-limit"];
export const DEFAULT_ICON_PRIORITY = ["missing", "active", "new", "changed", "peak", "no-limit"];
export const DEFAULT_ICON_GLYPHS = {
  active: "●",
  new: "✦",
  up: "↑",
  down: "↓",
  changed: "~",
  peak: "↯",
  "no-limit": "∞",
  missing: "⚠",
};
export const BUILTIN_LISTS = [
  "active",
  "all",
  "new",
  "no-limit",
  "featured",
  "changed-price",
  "changed-limit",
  "changed",
];

export const BUILTIN_TITLES = {
  active: "Active",
  all: "All",
  new: "New",
  "no-limit": "No limit",
  featured: "Featured",
  "changed-price": "Price changed",
  "changed-limit": "Limit changed",
  changed: "Changed",
};

export const DEFAULT_SECTIONS = [
  { list: "active", title: "Active" },
  { list: "new", title: "New" },
  { list: "changed-price", title: "Price changed" },
  { list: "changed-limit", title: "Limit changed" },
  { list: "no-limit", title: "No limit" },
  { list: "all", title: "All" },
];

export const DEFAULT_CONFIG = {
  plan: "go",
  refreshMinutes: 30,
  showTypes: ["chat"],
  new: { withinDays: 14 },
  baseline: "min",
  pricing: {
    inputWeight: 1,
    outputWeight: 0.3,
    cacheReadWeight: 0,
    cacheWriteWeight: 0,
    cacheWriteTtl: "min",
    peak: "off",
    contextTokens: null,
  },
  sections: DEFAULT_SECTIONS,
  lists: {},
  favoritesList: "favorites",
  columns: ["mult", "name", "limit"],
  name: {
    maxChars: 24,
    truncate: "smart",
    activeBold: true,
  },
  icons: {
    mode: "single",
    priority: [...DEFAULT_ICON_PRIORITY],
    gap: " ",
    activePeak: "replace",
    glyphs: { ...DEFAULT_ICON_GLYPHS },
  },
  colors: {
    heading: "muted",
    name: "text",
    active: "accent",
    detail: "muted",
    faint: "faint",
    goodUpTo: 1.5,
    warnUpTo: 5,
    good: "success",
    warning: "warning",
    bad: "error",
    palette: "traffic",
    paletteScale: "log",
    paletteMin: 0.5,
    paletteMax: 50,
    paletteStops: [],
  },
  history: {
    changedWithinDays: 14,
    retentionDays: 90,
    maxEntries: 1000,
  },
  alerts: {
    toastOnLimitChange: true,
    toastOnPriceChange: true,
  },
};

const DAY_MS = 86400000;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asString(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function stableStringify(value) {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
}

export function toMs(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? Date.now() : parsed;
  }
  return Date.now();
}

// ---------------------------------------------------------------------------
// JSONC parsing (comments + trailing commas) without external dependencies
// ---------------------------------------------------------------------------

export function parseJsonc(text) {
  let input = String(text ?? "");
  if (input.charCodeAt(0) === 0xfeff) input = input.slice(1);

  let out = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === "/" && next === "/") {
      while (i < input.length && input[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) i += 1;
      i += 1; // skip the closing slash too; the for-loop increment skips the rest
      continue;
    }

    out += ch;
  }

  if (inString) throw new Error("Unterminated string in JSONC");

  // Remove trailing commas outside strings only; a comma followed by `}` or
  // `]` inside a string literal is real content and must be preserved.
  let cleaned = "";
  inString = false;
  escaped = false;
  for (let i = 0; i < out.length; i += 1) {
    const ch = out[i];
    if (inString) {
      cleaned += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j += 1;
      if (out[j] === "}" || out[j] === "]") continue;
    }
    cleaned += ch;
  }
  return JSON.parse(cleaned);
}

// ---------------------------------------------------------------------------
// Config loading and normalization
// ---------------------------------------------------------------------------

export function resolveConfigPath(env = process.env, home = os.homedir()) {
  if (env.OPENCODE_GO_MODELS_CONFIG) return env.OPENCODE_GO_MODELS_CONFIG;
  const base = env.XDG_CONFIG_HOME || path.join(home, ".config");
  return path.join(base, "opencode", "go-models.jsonc");
}

export function resolveDataDir(env = process.env, home = os.homedir()) {
  if (env.OPENCODE_GO_MODELS_DATA_DIR) return env.OPENCODE_GO_MODELS_DATA_DIR;
  const base = env.XDG_DATA_HOME || path.join(home, ".local", "share");
  return path.join(base, "opencode", "go-models");
}

const COLOR_ROLE_NAMES = new Set(["text", "muted", "faint", "accent", "success", "warning", "error", "good", "bad"]);

export function isValidColorString(value) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text) return false;
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(text)) return true;
  return COLOR_ROLE_NAMES.has(text.toLowerCase());
}

export function resolveStatePath(env = process.env, home = os.homedir()) {
  return path.join(resolveDataDir(env, home), "state.json");
}

export function normalizeConfig(raw) {
  const warnings = [];
  const source = isObject(raw) ? raw : {};
  const config = cloneJson(DEFAULT_CONFIG);

  if (typeof source.plan === "string") {
    if (VALID_PLANS.includes(source.plan)) config.plan = source.plan;
    else warnings.push(`Unknown plan "${source.plan}", using "${config.plan}"`);
  }

  if (source.refreshMinutes !== undefined) {
    const n = finiteNumber(source.refreshMinutes);
    if (n !== null && n >= 1 && n <= 1440) config.refreshMinutes = n;
    else warnings.push("refreshMinutes must be between 1 and 1440, using default");
  }

  if (source.showTypes !== undefined) {
    if (Array.isArray(source.showTypes)) {
      const types = source.showTypes.filter((t) => typeof t === "string" && t.trim());
      if (types.length > 0) config.showTypes = [...new Set(types.map((t) => t.trim()))];
      else warnings.push("showTypes must contain at least one model type, using default");
    } else {
      warnings.push("showTypes must be an array of strings, using default");
    }
  }

  if (isObject(source.new)) {
    if (source.new.withinDays !== undefined) {
      const n = finiteNumber(source.new.withinDays);
      if (n !== null && n >= 0 && n <= 3650) config.new.withinDays = n;
      else warnings.push("new.withinDays must be between 0 and 3650, using default");
    }
  } else if (source.new !== undefined) {
    warnings.push("new must be an object, using default");
  }

  if (source.baseline !== undefined) {
    if (typeof source.baseline === "string" && source.baseline.trim()) {
      config.baseline = source.baseline.trim();
    } else {
      warnings.push("baseline must be a model id or \"min\", using default");
    }
  }

  let legacyOutputWeight = null;
  if (source.outputWeight !== undefined) {
    const n = finiteNumber(source.outputWeight);
    if (n !== null && n >= 0 && n <= 100) legacyOutputWeight = n;
    else warnings.push("outputWeight must be a number between 0 and 100, using default");
  }

  if (source.pricing !== undefined) {
    if (!isObject(source.pricing)) {
      warnings.push("pricing must be an object, using default");
    } else {
      const pricing = source.pricing;
      for (const key of ["inputWeight", "outputWeight", "cacheReadWeight", "cacheWriteWeight"]) {
        if (pricing[key] !== undefined) {
          const n = finiteNumber(pricing[key]);
          if (n !== null && n >= 0 && n <= 1000) config.pricing[key] = n;
          else warnings.push(`pricing.${key} must be a number between 0 and 1000, using default`);
        }
      }
      if (pricing.cacheWriteTtl !== undefined) {
        if (typeof pricing.cacheWriteTtl === "string" && pricing.cacheWriteTtl.trim()) {
          config.pricing.cacheWriteTtl = pricing.cacheWriteTtl.trim();
        } else {
          warnings.push('pricing.cacheWriteTtl must be "min" or a TTL key string, using default');
        }
      }
      if (pricing.peak !== undefined) {
        if (VALID_PEAK_MODES.includes(pricing.peak)) config.pricing.peak = pricing.peak;
        else warnings.push(`pricing.peak must be one of ${VALID_PEAK_MODES.join(", ")}`);
      }
      if (pricing.contextTokens !== undefined) {
        if (pricing.contextTokens === null) config.pricing.contextTokens = null;
        else {
          const n = finiteNumber(pricing.contextTokens);
          if (n !== null && n >= 1 && n <= 10000000) config.pricing.contextTokens = n;
          else warnings.push("pricing.contextTokens must be null or a number between 1 and 10000000, using default");
        }
      }
    }
  }
  if (legacyOutputWeight !== null && !(isObject(source.pricing) && source.pricing.outputWeight !== undefined)) {
    config.pricing.outputWeight = legacyOutputWeight;
  }

  if (source.columns !== undefined) {
    if (Array.isArray(source.columns)) {
      const cols = [];
      for (const col of source.columns) {
        if (VALID_COLUMNS.includes(col) && !cols.includes(col)) cols.push(col);
        else if (!VALID_COLUMNS.includes(col)) warnings.push(`Unknown column "${col}" ignored`);
      }
      if (!cols.includes("name")) cols.unshift("name");
      if (cols.length > 0) config.columns = cols;
    } else {
      warnings.push("columns must be an array, using default");
    }
  }

  if (source.name !== undefined || source.nameMaxChars !== undefined) {
    const nameSource = isObject(source.name) ? source.name : {};
    if (source.name !== undefined && !isObject(source.name)) {
      warnings.push("name must be an object, using default");
    }
    if (nameSource.maxChars !== undefined) {
      const n = finiteNumber(nameSource.maxChars);
      if (n !== null && n >= 4 && n <= 80) config.name.maxChars = Math.floor(n);
      else warnings.push("name.maxChars must be between 4 and 80, using default");
    } else if (source.nameMaxChars !== undefined) {
      // Legacy alias from v0.1.0.
      const n = finiteNumber(source.nameMaxChars);
      if (n !== null && n >= 4 && n <= 80) config.name.maxChars = Math.floor(n);
      else warnings.push("nameMaxChars must be between 4 and 80, using default");
    }
    if (nameSource.truncate !== undefined) {
      if (VALID_NAME_TRUNCATE.includes(nameSource.truncate)) config.name.truncate = nameSource.truncate;
      else warnings.push(`name.truncate must be one of ${VALID_NAME_TRUNCATE.join(", ")}`);
    }
    if (nameSource.activeBold !== undefined) {
      if (typeof nameSource.activeBold === "boolean") config.name.activeBold = nameSource.activeBold;
      else warnings.push("name.activeBold must be a boolean, using default");
    }
  }

  if (source.icons !== undefined) {
    if (!isObject(source.icons)) {
      warnings.push("icons must be an object, using default");
    } else {
      const icons = source.icons;
      if (icons.mode !== undefined) {
        if (VALID_ICON_MODES.includes(icons.mode)) config.icons.mode = icons.mode;
        else warnings.push(`icons.mode must be one of ${VALID_ICON_MODES.join(", ")}`);
      }
      if (icons.priority !== undefined) {
        if (!Array.isArray(icons.priority)) {
          warnings.push("icons.priority must be an array, using default");
        } else {
          const clean = [];
          for (const key of icons.priority) {
            if (ICON_KEYS.includes(key)) {
              if (!clean.includes(key)) clean.push(key);
            } else {
              warnings.push(`Unknown icon key "${key}" ignored`);
            }
          }
          if (clean.length === 0) warnings.push("icons.priority is empty, using default");
          else config.icons.priority = clean;
        }
      }
      if (icons.gap !== undefined) {
        if (typeof icons.gap === "string" && icons.gap.length <= 4) config.icons.gap = icons.gap;
        else warnings.push("icons.gap must be a string of at most 4 characters, using default");
      }
      if (icons.activePeak !== undefined) {
        if (VALID_ACTIVE_PEAK_MODES.includes(icons.activePeak)) config.icons.activePeak = icons.activePeak;
        else warnings.push(`icons.activePeak must be one of ${VALID_ACTIVE_PEAK_MODES.join(", ")}`);
      }
      if (icons.glyphs !== undefined) {
        if (!isObject(icons.glyphs)) {
          warnings.push("icons.glyphs must be an object, using default");
        } else {
          for (const key of Object.keys(DEFAULT_ICON_GLYPHS)) {
            if (icons.glyphs[key] === undefined) continue;
            const glyph = icons.glyphs[key];
            if (typeof glyph === "string" && glyph.length > 0 && Array.from(glyph).length <= 4) {
              config.icons.glyphs[key] = glyph;
            } else {
              warnings.push(`icons.glyphs.${key} must be a non-empty string of at most 4 characters`);
            }
          }
        }
      }
    }
  }

  if (isObject(source.colors)) {
    const colors = source.colors;
    for (const key of ["goodUpTo", "warnUpTo"]) {
      if (colors[key] !== undefined) {
        const n = finiteNumber(colors[key]);
        if (n !== null && n >= 0) config.colors[key] = n;
        else warnings.push(`colors.${key} must be a non-negative number, using default`);
      }
    }
    if (config.colors.goodUpTo > config.colors.warnUpTo) {
      warnings.push("colors.goodUpTo is greater than colors.warnUpTo; thresholds swapped");
      const tmp = config.colors.goodUpTo;
      config.colors.goodUpTo = config.colors.warnUpTo;
      config.colors.warnUpTo = tmp;
    }
    for (const key of ["heading", "name", "active", "detail", "faint", "good", "warning", "bad"]) {
      if (colors[key] !== undefined) {
        if (isValidColorString(colors[key])) config.colors[key] = colors[key].trim();
        else warnings.push(`colors.${key} must be a theme color name or #rgb/#rrggbb hex color, using default`);
      }
    }
    if (colors.palette !== undefined) {
      if (typeof colors.palette === "string" && VALID_PALETTES.includes(colors.palette)) {
        config.colors.palette = colors.palette;
      } else {
        warnings.push(`colors.palette must be one of ${VALID_PALETTES.join(", ")}`);
      }
    }
    if (colors.paletteScale !== undefined) {
      if (typeof colors.paletteScale === "string" && VALID_PALETTE_SCALES.includes(colors.paletteScale)) {
        config.colors.paletteScale = colors.paletteScale;
      } else {
        warnings.push(`colors.paletteScale must be one of ${VALID_PALETTE_SCALES.join(", ")}`);
      }
    }
    for (const key of ["paletteMin", "paletteMax"]) {
      if (colors[key] !== undefined) {
        const n = finiteNumber(colors[key]);
        if (n !== null && n > 0) config.colors[key] = n;
        else warnings.push(`colors.${key} must be a positive number, using default`);
      }
    }
    if (config.colors.paletteMin > config.colors.paletteMax) {
      warnings.push("colors.paletteMin is greater than colors.paletteMax; bounds swapped");
      const tmp = config.colors.paletteMin;
      config.colors.paletteMin = config.colors.paletteMax;
      config.colors.paletteMax = tmp;
    } else if (config.colors.paletteMin === config.colors.paletteMax) {
      warnings.push("colors.paletteMin equals colors.paletteMax; using default palette bounds");
      config.colors.paletteMin = DEFAULT_CONFIG.colors.paletteMin;
      config.colors.paletteMax = DEFAULT_CONFIG.colors.paletteMax;
    }
    if (colors.paletteStops !== undefined) {
      if (!Array.isArray(colors.paletteStops)) {
        warnings.push("colors.paletteStops must be an array of color strings");
      } else {
        const stops = [];
        for (const stop of colors.paletteStops) {
          if (isValidColorString(stop)) stops.push(stop.trim());
          else warnings.push(`colors.paletteStops entry "${stop}" is not a #rgb/#rrggbb or theme color name`);
        }
        if (stops.length >= 2) config.colors.paletteStops = stops;
        else if (stops.length > 0) warnings.push("colors.paletteStops needs at least two colors, ignoring");
      }
    }
    if (config.colors.palette === "custom" && config.colors.paletteStops.length < 2) {
      warnings.push("colors.palette \"custom\" needs colors.paletteStops with at least two colors, using \"traffic\"");
      config.colors.palette = "traffic";
    }
  } else if (source.colors !== undefined) {
    warnings.push("colors must be an object, using default");
  }

  if (isObject(source.history)) {
    const h = source.history;
    if (h.changedWithinDays !== undefined) {
      const n = finiteNumber(h.changedWithinDays);
      if (n !== null && n >= 0 && n <= 3650) config.history.changedWithinDays = n;
      else warnings.push("history.changedWithinDays must be between 0 and 3650, using default");
    }
    if (h.retentionDays !== undefined) {
      const n = finiteNumber(h.retentionDays);
      if (n !== null && n >= 1 && n <= 3650) config.history.retentionDays = Math.floor(n);
      else warnings.push("history.retentionDays must be between 1 and 3650, using default");
    }
    if (h.maxEntries !== undefined) {
      const n = finiteNumber(h.maxEntries);
      if (n !== null && n >= 1 && n <= 100000) config.history.maxEntries = Math.floor(n);
      else warnings.push("history.maxEntries must be between 1 and 100000, using default");
    }
  } else if (source.history !== undefined) {
    warnings.push("history must be an object, using default");
  }

  if (isObject(source.alerts)) {
    for (const key of ["toastOnLimitChange", "toastOnPriceChange"]) {
      if (source.alerts[key] !== undefined) {
        if (typeof source.alerts[key] === "boolean") config.alerts[key] = source.alerts[key];
        else warnings.push(`alerts.${key} must be a boolean, using default`);
      }
    }
  } else if (source.alerts !== undefined) {
    warnings.push("alerts must be an object, using default");
  }

  // Custom lists.
  if (source.lists !== undefined) {
    if (isObject(source.lists)) {
      for (const [name, ids] of Object.entries(source.lists)) {
        if (!name.trim()) continue;
        if (BUILTIN_LISTS.includes(name)) {
          warnings.push(`lists.${name} conflicts with a built-in list and was ignored`);
          continue;
        }
        if (!Array.isArray(ids)) {
          warnings.push(`lists.${name} must be an array of model ids`);
          continue;
        }
        const clean = [];
        for (const id of ids) {
          if (typeof id !== "string" || !id.trim()) continue;
          if (!clean.includes(id.trim())) clean.push(id.trim());
        }
        config.lists[name] = clean;
      }
    } else {
      warnings.push("lists must be an object, using default");
    }
  }

  if (source.favoritesList !== undefined) {
    if (typeof source.favoritesList === "string" && source.favoritesList.trim()) {
      const name = source.favoritesList.trim();
      if (BUILTIN_LISTS.includes(name)) {
        warnings.push(`favoritesList "${name}" is a built-in list; using default`);
      } else if (name === "custom") {
        warnings.push('favoritesList "custom" is reserved; using default');
      } else {
        config.favoritesList = name;
      }
    } else {
      warnings.push("favoritesList must be a non-empty string, using default");
    }
  }

  // Sections.
  if (source.sections !== undefined) {
    if (!Array.isArray(source.sections)) {
      warnings.push("sections must be an array, using default");
    } else {
      const sections = [];
      source.sections.forEach((entry, index) => {
        const rawEntry = typeof entry === "string" ? { list: entry } : entry;
        if (!isObject(rawEntry) || typeof rawEntry.list !== "string" || !rawEntry.list.trim()) {
          warnings.push(`sections[${index}] has no list name and was skipped`);
          return;
        }
        const list = rawEntry.list.trim();
        const known = BUILTIN_LISTS.includes(list) || Object.prototype.hasOwnProperty.call(config.lists, list);
        if (!known) {
          warnings.push(`sections[${index}] references unknown list "${list}" and was skipped`);
          return;
        }
        const section = { list };
        section.title =
          typeof rawEntry.title === "string" && rawEntry.title.trim()
            ? rawEntry.title.trim()
            : BUILTIN_TITLES[list] || list;
        if (rawEntry.collapsed !== undefined) {
          if (typeof rawEntry.collapsed === "boolean") section.collapsed = rawEntry.collapsed;
          else warnings.push(`sections[${index}].collapsed must be a boolean`);
        }
        if (rawEntry.limit !== undefined) {
          const n = finiteNumber(rawEntry.limit);
          if (n !== null && n >= 1 && n <= 10000) section.limit = Math.floor(n);
          else warnings.push(`sections[${index}].limit must be a positive integer`);
        }
        if (rawEntry.sort !== undefined) {
          if (VALID_SORTS.includes(rawEntry.sort)) section.sort = rawEntry.sort;
          else warnings.push(`sections[${index}].sort must be one of ${VALID_SORTS.join(", ")}`);
        }
        if (rawEntry.withinDays !== undefined) {
          const n = finiteNumber(rawEntry.withinDays);
          if (n !== null && n >= 0 && n <= 3650) section.withinDays = n;
          else warnings.push(`sections[${index}].withinDays must be between 0 and 3650`);
        }
        if (rawEntry.showEmpty !== undefined) {
          if (typeof rawEntry.showEmpty === "boolean") section.showEmpty = rawEntry.showEmpty;
          else warnings.push(`sections[${index}].showEmpty must be a boolean`);
        }
        if (rawEntry.expandable !== undefined) {
          if (typeof rawEntry.expandable === "boolean") section.expandable = rawEntry.expandable;
          else warnings.push(`sections[${index}].expandable must be a boolean`);
        }
        if (rawEntry.highlightActive !== undefined) {
          if (typeof rawEntry.highlightActive === "boolean") section.highlightActive = rawEntry.highlightActive;
          else warnings.push(`sections[${index}].highlightActive must be a boolean`);
        }
        if (rawEntry.iconPriority !== undefined) {
          if (!Array.isArray(rawEntry.iconPriority)) {
            warnings.push(`sections[${index}].iconPriority must be an array`);
          } else {
            const clean = [];
            for (const key of rawEntry.iconPriority) {
              if (ICON_KEYS.includes(key)) {
                if (!clean.includes(key)) clean.push(key);
              } else {
                warnings.push(`sections[${index}].iconPriority unknown icon key "${key}" ignored`);
              }
            }
            if (clean.length === 0) warnings.push(`sections[${index}].iconPriority is empty, using section default`);
            else section.iconPriority = clean;
          }
        }
        sections.push(section);
      });
      config.sections = sections;
    }
  }

  return { config, warnings };
}

export function loadConfig(filePath = resolveConfigPath()) {
  let exists = false;
  try {
    exists = fs.existsSync(filePath);
  } catch {
    exists = false;
  }
  if (!exists) {
    return { config: cloneJson(DEFAULT_CONFIG), warnings: [], path: filePath, exists: false };
  }
  try {
    const text = fs.readFileSync(filePath, "utf8");
    const raw = parseJsonc(text);
    if (!isObject(raw)) {
      const result = normalizeConfig({});
      result.warnings.unshift(`Config ${filePath} root must be a JSON object, using defaults`);
      return { ...result, path: filePath, exists: true };
    }
    const result = normalizeConfig(raw);
    return { ...result, path: filePath, exists: true };
  } catch (error) {
    const result = normalizeConfig({});
    result.warnings.unshift(`Cannot read config ${filePath}: ${error.message}`);
    return { ...result, path: filePath, exists: true };
  }
}

// ---------------------------------------------------------------------------
// Comment-preserving config edits used by the settings UI
// ---------------------------------------------------------------------------

const JSONC_EDIT_OPTIONS = {
  formattingOptions: { insertSpaces: true, tabSize: 2, eol: "\n" },
};

function readEditableConfig(filePath) {
  if (!fs.existsSync(filePath)) return "{}\n";
  const text = fs.readFileSync(filePath, "utf8");
  let parsed;
  try {
    parsed = parseJsonc(text);
  } catch (error) {
    throw new Error(`Config is not valid JSONC: ${error.message}`);
  }
  if (!isObject(parsed)) throw new Error("Config root must be a JSON object");
  return text;
}

function writeConfigText(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text, "utf8");
}

export function setConfigValue(filePath, keyPath, value) {
  const text = readEditableConfig(filePath);
  const edits = modify(text, keyPath, value, JSONC_EDIT_OPTIONS);
  const next = applyEdits(text, edits);
  writeConfigText(filePath, next);
  return loadConfig(filePath);
}

export function deleteConfigValue(filePath, keyPath) {
  const text = readEditableConfig(filePath);
  const edits = modify(text, keyPath, undefined, JSONC_EDIT_OPTIONS);
  const next = applyEdits(text, edits);
  writeConfigText(filePath, next);
  return loadConfig(filePath);
}

export function resetConfigFile(filePath = resolveConfigPath()) {
  if (!fs.existsSync(filePath)) return loadConfig(filePath);
  let text = readEditableConfig(filePath);
  const parsed = parseJsonc(text);
  for (const key of Object.keys(parsed)) {
    const edits = modify(text, [key], undefined, JSONC_EDIT_OPTIONS);
    text = applyEdits(text, edits);
  }
  writeConfigText(filePath, text);
  return loadConfig(filePath);
}

// ---------------------------------------------------------------------------
// API normalization
// ---------------------------------------------------------------------------

function normalizeMonthlyUsage(raw) {
  if (!isObject(raw)) return null;
  const monthly = {};
  for (const key of PLAN_KEYS) {
    const value = finiteNumber(raw[key]);
    monthly[key] = value;
  }
  return monthly;
}

function normalizePrice(cost) {
  const text = isObject(cost?.text) ? cost.text : {};
  const input = finiteNumber(text.input?.price);
  const output = finiteNumber(text.output?.price);
  const cacheRead = finiteNumber(text.input?.cache?.read);
  const cacheWriteRaw = text.input?.cache?.write;
  const inputOverridesRaw = text.input?.overrides;
  const outputOverridesRaw = text.output?.overrides;
  const multipliersRaw = cost?.multipliers;
  return {
    input,
    output,
    cacheRead,
    cacheWrite: cacheWriteRaw === undefined ? null : stableStringify(cacheWriteRaw),
    inputOverrides: inputOverridesRaw === undefined ? null : stableStringify(inputOverridesRaw),
    outputOverrides: outputOverridesRaw === undefined ? null : stableStringify(outputOverridesRaw),
    multipliers: multipliersRaw === undefined ? null : stableStringify(multipliersRaw),
  };
}

export function normalizeModel(raw) {
  if (!isObject(raw) || typeof raw.id !== "string" || !raw.id.trim()) {
    throw new Error("Model entry has no id");
  }
  const id = raw.id.trim();
  const go = isObject(raw.go) ? raw.go : {};
  return {
    id,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : id,
    type: typeof raw.type === "string" ? raw.type : "chat",
    description: typeof raw.description === "string" ? raw.description : "",
    releaseDate: typeof raw.release_date === "string" ? raw.release_date : null,
    lastUpdated: typeof raw.last_updated === "string" ? raw.last_updated : null,
    context: finiteNumber(raw.limit?.context),
    monthlyUsage: normalizeMonthlyUsage(go.monthly_usage),
    featured: go.featured === true,
    training: typeof go.training === "boolean" ? go.training : null,
    zdr: typeof go.zdr === "boolean" ? go.zdr : null,
    limitedRegions: go.limited_regions === true,
    price: normalizePrice(raw.cost),
  };
}

export function normalizeApiModels(payload) {
  if (!isObject(payload) || !Array.isArray(payload.data)) {
    throw new Error("Unexpected models API response (missing data array)");
  }
  const models = [];
  for (const entry of payload.data) {
    try {
      models.push(normalizeModel(entry));
    } catch {
      // Skip malformed entries rather than dropping the whole catalog.
    }
  }
  if (models.length === 0) throw new Error("Models API returned no usable models");
  return models;
}

export function snapshotFromModels(models) {
  const snapshot = {};
  for (const model of models) snapshot[model.id] = model;
  return snapshot;
}

// ---------------------------------------------------------------------------
// State, fetching and history
// ---------------------------------------------------------------------------

export function defaultState() {
  return {
    version: STATE_VERSION,
    initialized: false,
    firstSeenAt: null,
    lastSuccessAt: null,
    models: {},
    firstSeen: {},
    history: [],
  };
}

export function parseState(text) {
  const parsed = JSON.parse(text);
  if (!isObject(parsed)) throw new Error("State is not an object");
  const safe = defaultState();
  safe.version = STATE_VERSION;
  safe.initialized = parsed.initialized === true;
  safe.firstSeenAt = typeof parsed.firstSeenAt === "string" ? parsed.firstSeenAt : null;
  safe.lastSuccessAt = typeof parsed.lastSuccessAt === "string" ? parsed.lastSuccessAt : null;
  safe.models = isObject(parsed.models) ? parsed.models : {};
  safe.firstSeen = isObject(parsed.firstSeen) ? parsed.firstSeen : {};
  safe.history = Array.isArray(parsed.history) ? parsed.history.filter(isObject) : [];
  return safe;
}

export function loadState(filePath = resolveStatePath()) {
  try {
    if (!fs.existsSync(filePath)) return { state: defaultState(), path: filePath, error: null };
    const text = fs.readFileSync(filePath, "utf8");
    return { state: parseState(text), path: filePath, error: null };
  } catch (error) {
    return { state: defaultState(), path: filePath, error: error.message };
  }
}

export function saveState(filePath, state) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, filePath);
}

export async function fetchGoModels({ fetchImpl = globalThis.fetch, url = API_URL, timeoutMs = 10000 } = {}) {
  if (typeof fetchImpl !== "function") throw new Error("fetch is not available");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: {
        accept: "application/json",
        "user-agent": `opencode-go-model-limits/${PLUGIN_VERSION}`,
      },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    return normalizeApiModels(payload);
  } finally {
    clearTimeout(timer);
  }
}

function numericDirection(oldValue, newValue) {
  if (typeof oldValue === "number" && typeof newValue === "number") {
    return newValue > oldValue ? "up" : newValue < oldValue ? "down" : "changed";
  }
  if (oldValue === null && typeof newValue === "number") return "up";
  if (typeof oldValue === "number" && newValue === null) return "down";
  return "changed";
}

const PRICE_FIELDS = [
  ["input", true],
  ["output", true],
  ["cacheRead", true],
  ["cacheWrite", false],
  ["inputOverrides", false],
  ["outputOverrides", false],
  ["multipliers", false],
];

export function pruneHistory(history, config, now) {
  const nowMs = toMs(now);
  const retentionMs = config.history.retentionDays * DAY_MS;
  let out = history.filter((entry) => {
    const at = Date.parse(entry?.at);
    return Number.isFinite(at) && nowMs - at <= retentionMs;
  });
  const maxEntries = config.history.maxEntries;
  if (out.length > maxEntries) out = out.slice(out.length - maxEntries);
  return out;
}

export function applyFetch({ state, models, config, now = Date.now(), preserveFirstSeen = true }) {
  const nowMs = toMs(now);
  const iso = new Date(nowMs).toISOString();
  const prevState = state && isObject(state) ? state : defaultState();
  const prevModels = isObject(prevState.models) ? prevState.models : {};
  const nextModels = snapshotFromModels(models);
  const wasInitialized = prevState.initialized === true;
  const firstSeen = { ...(isObject(prevState.firstSeen) ? prevState.firstSeen : {}) };
  const entries = [];
  const alerts = [];

  // Drop firstSeen entries for models that disappeared. If they return later,
  // they are treated as newly observed again.
  for (const id of Object.keys(firstSeen)) {
    if (!nextModels[id]) delete firstSeen[id];
  }

  if (!wasInitialized) {
    for (const id of Object.keys(nextModels)) {
      if (!firstSeen[id]) firstSeen[id] = iso;
    }
  } else {
    for (const id of Object.keys(nextModels)) {
      const next = nextModels[id];
      const prev = prevModels[id];
      if (!prev) {
        firstSeen[id] = iso;
        entries.push({ at: iso, kind: "added", id, field: null, old: null, new: next.name, direction: "up" });
        continue;
      }
      if (!firstSeen[id]) firstSeen[id] = iso;

      for (const planKey of PLAN_KEYS) {
        const oldLimit = finiteNumber(prev.monthlyUsage?.[planKey]);
        const newLimit = finiteNumber(next.monthlyUsage?.[planKey]);
        if (oldLimit !== newLimit) {
          entries.push({
            at: iso,
            kind: "limit",
            id,
            field: planKey,
            old: oldLimit,
            new: newLimit,
            direction: numericDirection(oldLimit, newLimit),
          });
        }
      }

      const prevPrice = prev.price || {};
      const nextPrice = next.price || {};
      for (const [field, numeric] of PRICE_FIELDS) {
        const oldValue = numeric ? finiteNumber(prevPrice[field]) : prevPrice[field] ?? null;
        const newValue = numeric ? finiteNumber(nextPrice[field]) : nextPrice[field] ?? null;
        if (oldValue !== newValue) {
          entries.push({
            at: iso,
            kind: "price",
            id,
            field,
            old: oldValue,
            new: newValue,
            direction: numeric ? numericDirection(oldValue, newValue) : "changed",
          });
        }
      }
    }

    for (const id of Object.keys(prevModels)) {
      if (!nextModels[id]) {
        const prev = prevModels[id];
        entries.push({ at: iso, kind: "removed", id, field: null, old: prev?.name ?? id, new: null, direction: "down" });
      }
    }
  }

  for (const entry of entries) {
    if (entry.kind === "limit" && config.alerts.toastOnLimitChange) alerts.push(entry);
    if (entry.kind === "price" && config.alerts.toastOnPriceChange) alerts.push(entry);
  }

  const history = pruneHistory([...(Array.isArray(prevState.history) ? prevState.history : []), ...entries], config, nowMs);

  return {
    state: {
      version: STATE_VERSION,
      initialized: true,
      firstSeenAt: prevState.firstSeenAt || iso,
      lastSuccessAt: iso,
      models: nextModels,
      firstSeen,
      history,
    },
    entries,
    alerts,
    isInitial: !wasInitialized,
    preservedFirstSeen: preserveFirstSeen,
  };
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function clipText(text, max) {
  const value = String(text ?? "");
  if (max < 4) max = 4;
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function middleTruncate(name, max, ellipsis = "…") {
  const available = max - ellipsis.length;
  if (available <= 1) return name.slice(0, Math.max(1, max));
  const headLen = Math.ceil(available * 0.55);
  const tailLen = available - headLen;
  const head = name.slice(0, headLen).trimEnd();
  const tail = name.slice(name.length - tailLen).trimStart();
  return `${head}${ellipsis}${tail}`;
}

// Truncate a model name while trying to keep the trailing words people use to
// tell models apart (`Fast`, `Free`, `Pro`, `1214`, ...). Falls back to a
// balanced middle cut when the suffix alone is too long.
export function truncateModelName(name, config) {
  const value = String(name ?? "");
  const max = config?.name?.maxChars ?? 24;
  const mode = config?.name?.truncate ?? "smart";
  const ellipsis = "…";
  if (value.length <= max) return value;
  if (mode === "end" || max < 4) return clipText(value, max);

  if (mode === "middle") {
    return middleTruncate(value, max, ellipsis);
  }

  const words = value.trim().split(/\s+/);
  if (words.length < 2) return middleTruncate(value, max, ellipsis);

  const lastWord = words[words.length - 1];
  const suffixBudget = Math.max(lastWord.length, Math.floor(max * 0.4));
  let suffix = "";
  for (let i = words.length - 1; i >= 1; i -= 1) {
    const candidate = words.slice(i).join(" ");
    if (candidate.length <= suffixBudget) suffix = candidate;
    else break;
  }
  if (!suffix) suffix = lastWord;
  const headBudget = max - ellipsis.length - suffix.length;
  if (headBudget < 3) return middleTruncate(value, max, ellipsis);
  const head = value.slice(0, headBudget).trimEnd();
  if (!head) return middleTruncate(value, max, ellipsis);
  return `${head}${ellipsis}${suffix}`;
}

export function formatMultiplier(mult) {
  if (mult === null || mult === undefined || !Number.isFinite(mult)) return "?";
  if (mult === 0) return "0.0x";
  if (mult >= 10) return `${Math.round(mult)}x`;
  return `${mult.toFixed(1)}x`;
}

export function formatLimit(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "?";
  return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function formatPriceValue(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "?";
  const abs = Math.abs(value);
  const digits = abs >= 1 ? 2 : abs >= 0.1 ? 3 : abs >= 0.01 ? 4 : abs >= 0.001 ? 5 : 6;
  let text = value.toFixed(digits).replace(/0+$/, "").replace(/\.$/, "");
  if (text === "0" && value !== 0) text = Number(value.toPrecision(2)).toString();
  return `$${text}`;
}

export function formatPrice(model) {
  const input = formatPriceValue(model.price?.input);
  const output = formatPriceValue(model.price?.output);
  return `${input}/${output}`;
}

export function formatContext(context) {
  if (context === null || context === undefined || !Number.isFinite(context)) return "?";
  if (context >= 1000000) return `${context / 1000000}M`;
  if (context >= 1000) return `${Math.round(context / 1000)}k`;
  return String(context);
}

export function formatClock(value) {
  const ms = toMs(value);
  const date = new Date(ms);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatChangeValue(field, value) {
  if (value === null || value === undefined) return "–";
  if (typeof value === "number") {
    if (["input", "output", "cacheRead"].includes(field)) return formatPriceValue(value);
    return formatLimit(value);
  }
  if (field === "cacheWrite" || field === "inputOverrides" || field === "outputOverrides" || field === "multipliers") {
    return "changed";
  }
  return String(value);
}

// ---------------------------------------------------------------------------
// Metrics and views
// ---------------------------------------------------------------------------

export function isNewModel(model, config, now = Date.now()) {
  const withinDays = config.new?.withinDays ?? 14;
  if (withinDays <= 0 || !model.releaseDate) return false;
  const released = Date.parse(`${model.releaseDate}T00:00:00Z`);
  if (!Number.isFinite(released)) return false;
  const age = toMs(now) - released;
  return age >= -DAY_MS && age <= withinDays * DAY_MS;
}

function releaseDateMs(value) {
  if (typeof value !== "string" || !value) return -Infinity;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : -Infinity;
}

export function resolveActiveModelId(activeModel) {
  if (!activeModel) return null;
  if (typeof activeModel === "string") return activeModel;
  if (typeof activeModel === "object") {
    if (activeModel.providerID && activeModel.providerID !== "opencode-go" && activeModel.providerID !== "go") {
      return null;
    }
    return activeModel.modelID || activeModel.id || null;
  }
  return null;
}

export function isActiveModel(modelId, activeModel) {
  const activeId = resolveActiveModelId(activeModel);
  if (!activeId) return false;
  if (activeId === modelId) return true;
  const shortActive = String(activeId).split("/").pop();
  return shortActive === modelId;
}

const PEAK_AVERAGE_CACHE = new Map();

function parseJsonField(value) {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function parseUtcMinutes(value) {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function matchCondition(condition, context) {
  if (!isObject(condition)) return false;
  for (const [key, value] of Object.entries(condition)) {
    if (key === "all") {
      if (!Array.isArray(value) || !value.every((item) => matchCondition(item, context))) return false;
    } else if (key === "any") {
      if (!Array.isArray(value) || !value.some((item) => matchCondition(item, context))) return false;
    } else if (key === "utc_days") {
      if (!(context.date instanceof Date) || !isObject(value) || !Array.isArray(value.in)) return false;
      const day = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][context.date.getUTCDay()];
      const allowed = value.in.map((item) => String(item).toLowerCase());
      if (!allowed.includes(day)) return false;
    } else if (key === "utc_hours") {
      if (!(context.date instanceof Date) || !isObject(value)) return false;
      const current = context.date.getUTCHours() * 60 + context.date.getUTCMinutes();
      for (const [op, rawTarget] of Object.entries(value)) {
        const target = parseUtcMinutes(rawTarget);
        if (target === null) return false;
        if (op === "gte" && !(current >= target)) return false;
        else if (op === "gt" && !(current > target)) return false;
        else if (op === "lt" && !(current < target)) return false;
        else if (op === "lte" && !(current <= target)) return false;
        else if (!["gte", "gt", "lt", "lte"].includes(op)) return false;
      }
    } else if (key === "context") {
      if (typeof context.contextTokens !== "number" || !isObject(value)) return false;
      for (const [op, rawTarget] of Object.entries(value)) {
        const target = finiteNumber(rawTarget);
        if (target === null) return false;
        if (op === "gt" && !(context.contextTokens > target)) return false;
        else if (op === "gte" && !(context.contextTokens >= target)) return false;
        else if (op === "lt" && !(context.contextTokens < target)) return false;
        else if (op === "lte" && !(context.contextTokens <= target)) return false;
        else if (!["gt", "gte", "lt", "lte"].includes(op)) return false;
      }
    } else {
      return false;
    }
  }
  return true;
}

function peakFactorAt(rules, date) {
  let factor = 1;
  for (const rule of rules) {
    if (!isObject(rule) || !matchCondition(rule.when, { date })) continue;
    const value = finiteNumber(rule.factor);
    if (value !== null) factor *= value;
  }
  return factor;
}

function averagePeakFactor(rules) {
  const key = JSON.stringify(rules);
  if (PEAK_AVERAGE_CACHE.has(key)) return PEAK_AVERAGE_CACHE.get(key);
  const start = Date.UTC(2024, 0, 1, 0, 0, 0); // Monday
  const samples = 7 * 24 * 60;
  let total = 0;
  for (let i = 0; i < samples; i += 1) {
    total += peakFactorAt(rules, new Date(start + i * 60000));
  }
  const average = total / samples;
  PEAK_AVERAGE_CACHE.set(key, average);
  return average;
}

function resolveCacheWritePrice(raw, ttl) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (isObject(raw)) {
    const entries = Object.entries(raw)
      .map(([key, value]) => [key, finiteNumber(value)])
      .filter(([, value]) => value !== null);
    if (entries.length === 0) return null;
    if (typeof ttl === "string" && ttl !== "min") {
      const exact = entries.find(([key]) => key === ttl);
      if (exact) return exact[1];
    }
    return Math.min(...entries.map(([, value]) => value));
  }
  return null;
}

function computeEffectivePricing(model, pricing, nowMs) {
  const base = {
    input: finiteNumber(model.price?.input),
    output: finiteNumber(model.price?.output),
    cacheRead: finiteNumber(model.price?.cacheRead),
    cacheWrite: resolveCacheWritePrice(parseJsonField(model.price?.cacheWrite), pricing.cacheWriteTtl),
  };
  const tier = { ...base };
  let contextTier = null;

  if (typeof pricing.contextTokens === "number" && pricing.contextTokens > 0) {
    const context = { contextTokens: pricing.contextTokens };
    const inputRules = parseJsonField(model.price?.inputOverrides);
    if (Array.isArray(inputRules)) {
      const rule = inputRules.find((entry) => isObject(entry) && matchCondition(entry.when, context));
      if (rule) {
        if (finiteNumber(rule.price) !== null) {
          tier.input = finiteNumber(rule.price);
          contextTier = "input";
        }
        if (isObject(rule.cache)) {
          if (finiteNumber(rule.cache.read) !== null) tier.cacheRead = finiteNumber(rule.cache.read);
          if (rule.cache.write !== undefined) {
            tier.cacheWrite = resolveCacheWritePrice(parseJsonField(rule.cache.write), pricing.cacheWriteTtl);
          }
        }
        if (contextTier === null) contextTier = "input";
      }
    }
    const outputRules = parseJsonField(model.price?.outputOverrides);
    if (Array.isArray(outputRules)) {
      const rule = outputRules.find((entry) => isObject(entry) && matchCondition(entry.when, context));
      if (rule && finiteNumber(rule.price) !== null) {
        tier.output = finiteNumber(rule.price);
        contextTier = contextTier ? "input+output" : "output";
      }
    }
  }

  const rules = parseJsonField(model.price?.multipliers);
  const peakMode = pricing.peak ?? "off";
  let peakFactor = 1;
  if (Array.isArray(rules) && rules.length > 0 && peakMode !== "off") {
    peakFactor = peakMode === "average" ? averagePeakFactor(rules) : peakFactorAt(rules, new Date(nowMs));
  }
  const scaled = (value) => (value === null ? null : value * peakFactor);
  const effective = {
    input: scaled(tier.input),
    output: scaled(tier.output),
    cacheRead: scaled(tier.cacheRead),
    cacheWrite: scaled(tier.cacheWrite),
  };

  return {
    base,
    tier,
    effective,
    contextTier,
    peakFactor,
    peakMode,
    peakActive: peakMode !== "off" && Number.isFinite(peakFactor) && peakFactor > 1,
    hasPeakRules: Array.isArray(rules) && rules.length > 0,
  };
}

export function computeMetrics(models, config, now = Date.now()) {
  const baseById = new Map();
  const rawBurn = new Map();
  const showTypes = new Set(config.showTypes ?? SHOW_TYPES_DEFAULT);
  const pricing = { ...DEFAULT_CONFIG.pricing, ...(isObject(config.pricing) ? config.pricing : {}) };
  const nowMs = toMs(now);
  const inputWeight = finiteNumber(pricing.inputWeight) ?? 1;
  const outputWeight = finiteNumber(pricing.outputWeight) ?? 0.3;
  const cacheReadWeight = finiteNumber(pricing.cacheReadWeight) ?? 0;
  const cacheWriteWeight = finiteNumber(pricing.cacheWriteWeight) ?? 0;

  for (const model of models) {
    const info = computeEffectivePricing(model, pricing, nowMs);
    const input = info.effective.input;
    const blended =
      input === null
        ? null
        : inputWeight * input +
          outputWeight * (info.effective.output ?? 0) +
          cacheReadWeight * (info.effective.cacheRead ?? input) +
          cacheWriteWeight * (info.effective.cacheWrite ?? input);
    const limit = finiteNumber(model.monthlyUsage?.[config.plan]);
    const hasPositiveLimit = limit !== null && limit > 0;
    const noLimit = !hasPositiveLimit || (blended !== null && blended <= 0);
    const burn = noLimit ? 0 : blended !== null ? blended / limit : null;
    const view = {
      model,
      id: model.id,
      name: model.name,
      type: model.type,
      featured: model.featured === true,
      releaseDate: model.releaseDate,
      limit: hasPositiveLimit ? limit : null,
      blended,
      noLimit,
      burn,
      context: model.context,
      priceText: `${formatPriceValue(info.effective.input)}/${formatPriceValue(info.effective.output)}`,
      contextText: formatContext(model.context),
      limitText: noLimit ? "free" : formatLimit(hasPositiveLimit ? limit : null),
      peakActive: info.peakActive,
      pricingInfo: {
        weights: {
          input: inputWeight,
          output: outputWeight,
          cacheRead: cacheReadWeight,
          cacheWrite: cacheWriteWeight,
        },
        cacheWriteTtl: pricing.cacheWriteTtl,
        contextTokens: pricing.contextTokens,
        peakMode: info.peakMode,
        peakFactor: info.peakFactor,
        peakActive: info.peakActive,
        hasPeakRules: info.hasPeakRules,
        contextTier: info.contextTier,
        base: info.base,
        tier: info.tier,
        effective: info.effective,
        cacheReadFallback: cacheReadWeight > 0 && info.effective.cacheRead === null,
        cacheWriteFallback: cacheWriteWeight > 0 && info.effective.cacheWrite === null,
      },
    };
    baseById.set(model.id, view);
    if (typeof burn === "number" && Number.isFinite(burn) && burn > 0) {
      rawBurn.set(model.id, { burn, type: model.type });
    }
  }

  let baselineBurn = null;
  let baselineId = null;

  const baselineConfig = String(config.baseline ?? "min").trim();
  if (baselineConfig.toLowerCase() !== "min") {
    const match = [...baseById.values()].find((v) => v.id.toLowerCase() === baselineConfig.toLowerCase());
    if (match && typeof match.burn === "number" && match.burn > 0) {
      baselineBurn = match.burn;
      baselineId = match.id;
    }
  }

  if (baselineBurn === null && rawBurn.size > 0) {
    let minBurn = Infinity;
    let minId = null;
    for (const [id, info] of rawBurn.entries()) {
      if (!showTypes.has(info.type)) continue;
      if (info.burn < minBurn) {
        minBurn = info.burn;
        minId = id;
      }
    }
    if (minId !== null) {
      baselineBurn = minBurn;
      baselineId = minId;
    }
  }

  return { views: [...baseById.values()], baselineBurn, baselineId };
}

function colorClassFor(view, config) {
  if (view.noLimit || view.multValue === null || !Number.isFinite(view.multValue)) return "muted";
  if (view.multValue <= config.colors.goodUpTo) return "good";
  if (view.multValue <= config.colors.warnUpTo) return "warning";
  return "bad";
}

function parseHexColor(value) {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return null;
  let hex = match[1];
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function mixHexColors(a, b, t) {
  const parseda = parseHexColor(a);
  const parsedb = parseHexColor(b);
  if (!parseda || !parsedb) return t < 0.5 ? a : b;
  const channels = parseda.map((value, index) => Math.round(value + (parsedb[index] - value) * t));
  return `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function paletteStopsFor(colors) {
  if (Array.isArray(colors?.paletteStops) && colors.paletteStops.length >= 2) return colors.paletteStops;
  return PALETTE_PRESETS[colors?.palette] ?? PALETTE_PRESETS.ocean;
}

// Return a small, theme-independent color descriptor for a model's multiplier.
// "traffic" uses the classic good/warning/bad roles; gradient palettes map the
// multiplier onto a list of color stops (logarithmic by default).
export function multiplierColorSpec(multValue, noLimit, colors) {
  const palette = colors?.palette ?? "traffic";
  if (palette === "traffic") {
    if (noLimit || multValue === null || multValue === undefined || !Number.isFinite(multValue)) {
      return { kind: "role", value: "muted" };
    }
    if (multValue <= colors.goodUpTo) return { kind: "role", value: "good" };
    if (multValue <= colors.warnUpTo) return { kind: "role", value: "warning" };
    return { kind: "role", value: "bad" };
  }

  const stops = paletteStopsFor(colors);
  if (!stops || stops.length < 2) return { kind: "role", value: "muted" };
  if (noLimit) return { kind: "color", value: stops[0] };
  if (multValue === null || multValue === undefined || !Number.isFinite(multValue)) {
    return { kind: "role", value: "muted" };
  }

  const min = Number(colors?.paletteMin) > 0 ? Number(colors.paletteMin) : 0.5;
  const max = Number(colors?.paletteMax) > 0 ? Number(colors.paletteMax) : 50;
  let t;
  if (colors?.paletteScale === "linear") {
    t = (multValue - min) / (max - min);
  } else {
    t = (Math.log(Math.max(multValue, 1e-9)) - Math.log(min)) / (Math.log(max) - Math.log(min));
  }
  t = Math.min(1, Math.max(0, t));
  const scaled = t * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  const fraction = scaled - index;
  return { kind: "color", value: mixHexColors(stops[index], stops[index + 1], fraction) };
}

export function finalizeViews(metrics, config, { activeModel = null, now = Date.now() } = {}) {
  const { views, baselineBurn, baselineId } = metrics;
  return views.map((view) => {
    const multValue =
      view.noLimit ? 0 : view.burn !== null && baselineBurn ? view.burn / baselineBurn : null;
    const enriched = {
      ...view,
      multValue,
      multText: view.noLimit ? "0.0x" : formatMultiplier(multValue),
      isNew: isNewModel(view.model, config, now),
      isActive: isActiveModel(view.id, activeModel),
      baselineId,
      baselineBurn,
    };
    enriched.colorClass = colorClassFor(enriched, config);
    enriched.colorSpec = multiplierColorSpec(multValue, view.noLimit, config.colors);
    return enriched;
  });
}

function historyForModel(history, id) {
  if (!Array.isArray(history) || history.length === 0) return [];
  return history.filter((entry) => entry.id === id);
}

function within(entry, nowMs, days) {
  const at = Date.parse(entry.at);
  if (!Number.isFinite(at)) return false;
  return nowMs - at <= Math.max(0, days) * DAY_MS && at <= nowMs + 60000;
}

export function latestChange(modelHistory, nowMs, withinDays, kinds) {
  let latest = null;
  for (const entry of modelHistory) {
    if (kinds && !kinds.includes(entry.kind)) continue;
    if (!within(entry, nowMs, withinDays)) continue;
    if (!latest || Date.parse(entry.at) >= Date.parse(latest.at)) latest = entry;
  }
  return latest;
}

export function changeTone(change) {
  if (!change) return null;
  if (change.direction === "changed") return "warn";
  if (change.kind === "limit") return change.direction === "up" ? "good" : "bad";
  if (change.kind === "price") return change.direction === "up" ? "bad" : "good";
  return "warn";
}

function sortViews(views, sort, history, { nowMs, withinDays }) {
  const list = [...views];
  if (sort === "name") {
    list.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  } else if (sort === "limit") {
    list.sort((a, b) => (b.limit ?? -1) - (a.limit ?? -1) || a.name.localeCompare(b.name));
  } else if (sort === "new") {
    list.sort((a, b) => {
      const da = releaseDateMs(a.releaseDate);
      const db = releaseDateMs(b.releaseDate);
      if (da === db) return a.name.localeCompare(b.name);
      return da < db ? 1 : -1; // newest first; invalid/missing dates last
    });
  } else if (sort === "changed") {
    const latestMs = (view) => {
      const entry = latestChange(historyForModel(history, view.id), nowMs, withinDays, ["price", "limit"]);
      return entry ? Date.parse(entry.at) : -Infinity;
    };
    list.sort((a, b) => {
      const ca = latestMs(a);
      const cb = latestMs(b);
      if (ca === cb) return a.name.localeCompare(b.name);
      return ca < cb ? 1 : -1;
    });
  } else if (sort === "config") {
    list.sort((a, b) => a._configIndex - b._configIndex);
  } else {
    // burn: ascending, free/no-limit (0.0x) first; unknown values last.
    list.sort((a, b) => {
      const ka = a.noLimit ? 0 : a.burn === null ? Infinity : a.burn;
      const kb = b.noLimit ? 0 : b.burn === null ? Infinity : b.burn;
      return ka - kb || a.name.localeCompare(b.name);
    });
  }
  return list;
}

function changedList(list) {
  return list === "changed-price" || list === "changed-limit" || list === "changed";
}

// Changed-* sections should always reveal the direction of the recorded change,
// so the change glyph is promoted above new/active/peak unless the section
// explicitly overrides its icon priority.
function effectiveIconPriority(config, section, list) {
  if (Array.isArray(section?.iconPriority)) return section.iconPriority;
  const global = Array.isArray(config.icons?.priority) ? config.icons.priority : DEFAULT_ICON_PRIORITY;
  if (!changedList(list) || !global.includes("changed")) return global;
  return ["changed", ...global.filter((key) => key !== "changed")];
}

function buildRowIcons(flags, config, iconPriority = null) {
  const iconsConfig = config.icons ?? DEFAULT_CONFIG.icons;
  const glyphs = { ...DEFAULT_ICON_GLYPHS, ...(iconsConfig.glyphs ?? {}) };
  const priority = Array.isArray(iconPriority)
    ? iconPriority
    : Array.isArray(iconsConfig.priority)
      ? iconsConfig.priority
      : DEFAULT_ICON_PRIORITY;
  const mode = iconsConfig.mode === "multiple" ? "multiple" : "single";
  const activePeakMode = iconsConfig.activePeak ?? "replace";

  const applicable = new Map();
  if (flags.missing) {
    applicable.set("missing", { key: "missing", glyph: glyphs.missing, colorKey: "warn" });
  } else {
    if (flags.active) {
      applicable.set("active", { key: "active", glyph: glyphs.active, colorKey: "active" });
    }
    if (flags.isNew) {
      applicable.set("new", { key: "new", glyph: glyphs.new, colorKey: "accent" });
    }
    if (flags.change) {
      const direction = flags.change.direction;
      const glyph = direction === "up" ? glyphs.up : direction === "down" ? glyphs.down : glyphs.changed;
      applicable.set("changed", {
        key: "changed",
        glyph,
        colorKey: flags.change.tone ?? "warn",
      });
    }
    if (flags.peakActive) {
      applicable.set("peak", { key: "peak", glyph: glyphs.peak, colorKey: "warn" });
    }
    if (flags.noLimit) {
      applicable.set("no-limit", { key: "no-limit", glyph: glyphs["no-limit"], colorKey: "faint" });
    }
  }

  const ordered = priority.filter((key) => applicable.has(key)).map((key) => applicable.get(key));

  if (mode === "multiple") {
    let result = [...ordered];
    if (flags.active && flags.peakActive && activePeakMode !== "off" && applicable.has("peak") && !result.some((icon) => icon.key === "peak")) {
      const peakIcon = applicable.get("peak");
      const activeIndex = result.findIndex((icon) => icon.key === "active");
      if (activeIndex >= 0) result.splice(activeIndex + 1, 0, peakIcon);
      else result.unshift(peakIcon);
    }
    return result;
  }

  const first = ordered[0] ?? null;
  if (flags.active && flags.peakActive && activePeakMode === "replace" && first?.key === "active") {
    return [applicable.get("peak")];
  }
  if (flags.active && flags.peakActive && activePeakMode === "extra" && first?.key === "active") {
    return [applicable.get("active"), applicable.get("peak")];
  }
  return first ? [first] : [];
}

function rowFromView(view, { config, now, withinDays, history, list, iconPriority = null, highlightActive = true }) {
  const modelHistory = historyForModel(history, view.id);
  const latestAny = latestChange(modelHistory, now, withinDays, ["price", "limit"]);
  const latestPrice = latestChange(modelHistory, now, withinDays, ["price"]);
  const latestLimit = latestChange(modelHistory, now, withinDays, ["limit"]);
  const change =
    list === "changed-price"
      ? latestPrice
      : list === "changed-limit"
        ? latestLimit
        : list === "new" || list === "no-limit"
          ? null
          : latestAny;
  const changeInfo = change
    ? {
        at: change.at,
        kind: change.kind,
        field: change.field,
        old: change.old,
        new: change.new,
        direction: change.direction,
        tone: changeTone(change),
      }
    : null;
  const limitChangeText =
    changedList(list) && changeInfo?.kind === "limit"
      ? `${formatChangeValue("limit", changeInfo.old)} » ${formatChangeValue("limit", changeInfo.new)}`
      : null;
  const activeHighlight = view.isActive && highlightActive;
  return {
    id: view.id,
    name: truncateModelName(view.name, config),
    fullName: view.name,
    type: view.type,
    active: view.isActive,
    highlightActive: activeHighlight,
    isNew: view.isNew,
    noLimit: view.noLimit,
    peakActive: view.peakActive === true,
    icons: buildRowIcons(
      {
        missing: false,
        active: activeHighlight,
        isNew: view.isNew,
        noLimit: view.noLimit,
        peakActive: view.peakActive === true,
        change: changeInfo,
      },
      config,
      iconPriority
    ),
    multValue: view.multValue,
    multText: view.multText,
    limit: view.limit,
    limitText: view.limitText,
    limitChangeText,
    priceText: view.priceText,
    contextText: view.contextText,
    colorClass: view.colorClass,
    colorSpec: view.colorSpec,
    change: changeInfo,
    _configIndex: view._configIndex,
    _latestChangeAt: change ? Date.parse(change.at) : null,
  };
}

function missingRow(id, config, iconPriority = null) {
  return {
    id,
    name: truncateModelName(`? ${id}`, config),
    fullName: id,
    missing: true,
    active: false,
    highlightActive: false,
    isNew: false,
    noLimit: false,
    icons: buildRowIcons({ missing: true }, config, iconPriority),
    multValue: null,
    multText: "?",
    limit: null,
    limitText: "?",
    limitChangeText: null,
    priceText: "?",
    contextText: "?",
    colorClass: "muted",
    colorSpec: { kind: "role", value: "muted" },
    change: null,
  };
}

const SHOW_TYPES_DEFAULT = ["chat"];

export function buildSections({ state, config, activeModel = null, now = Date.now() }) {
  const nowMs = toMs(now);
  const models = Object.values(isObject(state?.models) ? state.models : {});
  const showTypes = config.showTypes ?? SHOW_TYPES_DEFAULT;
  const metrics = computeMetrics(models, config, nowMs);
  const views = finalizeViews(metrics, config, { activeModel, now: nowMs });
  const viewsById = new Map(views.map((v) => [v.id, v]));
  const history = Array.isArray(state?.history) ? state.history : [];
  const visibleViews = views.filter((v) => showTypes.includes(v.type));

  const viewForBuiltinList = (list, sectionWithinDays) => {
    switch (list) {
      case "active":
        return visibleViews.filter((v) => v.isActive);
      case "all":
        return visibleViews.filter(() => true);
      case "new":
        return visibleViews.filter((v) => v.isNew);
      case "no-limit":
        return visibleViews.filter((v) => v.noLimit);
      case "featured":
        return visibleViews.filter((v) => v.featured);
      case "changed-price":
        return visibleViews.filter(
          (v) => latestChange(historyForModel(history, v.id), nowMs, sectionWithinDays, ["price"]) !== null
        );
      case "changed-limit":
        return visibleViews.filter(
          (v) => latestChange(historyForModel(history, v.id), nowMs, sectionWithinDays, ["limit"]) !== null
        );
      case "changed":
        return visibleViews.filter(
          (v) => latestChange(historyForModel(history, v.id), nowMs, sectionWithinDays, ["price", "limit"]) !== null
        );
      default:
        return [];
    }
  };

  const sections = [];
  const warnings = [];
  const sectionList = Array.isArray(config.sections) ? config.sections : [];
  const sectionKeyCounts = new Map();
  let totalRows = 0;

  sectionList.forEach((section, index) => {
    if (!isObject(section) || typeof section.list !== "string") return;
    const list = section.list;
    const withinDays = section.withinDays ?? config.history.changedWithinDays;
    const isBuiltin = BUILTIN_LISTS.includes(list);
    const customIds = !isBuiltin && Array.isArray(config.lists?.[list]) ? config.lists[list] : null;
    if (!isBuiltin && !customIds) {
      warnings.push(`Unknown list "${list}"`);
      return;
    }

    let sourceViews;
    let defaultSort;
    if (isBuiltin) {
      sourceViews = viewForBuiltinList(list, withinDays).map((v) => ({ ...v, _configIndex: 0 }));
      defaultSort =
        list === "new"
          ? "new"
          : list === "changed-price" || list === "changed-limit" || list === "changed"
            ? "changed"
            : list === "no-limit"
              ? "name"
              : "burn";
    } else {
      sourceViews = [];
      customIds.forEach((id, idx) => {
        const view = viewsById.get(id);
        if (view) sourceViews.push({ ...view, _configIndex: idx });
        else warnings.push(`List "${list}" references unknown model "${id}"`);
      });
      defaultSort = "config";
    }

    // Attach change metadata before sorting by "changed".
    const rows = [];
    const missing = [];
    if (!isBuiltin && customIds) {
      customIds.forEach((id, idx) => {
        if (!viewsById.has(id)) missing.push({ id, idx });
      });
    }

    const sort = section.sort ?? defaultSort;
    const iconPriority = effectiveIconPriority(config, section, list);
    const highlightActive = section.highlightActive !== false;
    const sorted = sortViews(sourceViews, sort, history, { nowMs, withinDays }).map((view) =>
      rowFromView(view, {
        config,
        now: nowMs,
        withinDays,
        history,
        list,
        iconPriority,
        highlightActive,
      })
    );

    const merged = [...sorted];
    if (missing.length > 0) {
      for (const item of missing) {
        const row = missingRow(item.id, config, iconPriority);
        row._configIndex = item.idx;
        merged.push(row);
      }
      if (sort === "config") merged.sort((a, b) => (a._configIndex ?? 0) - (b._configIndex ?? 0));
    }

    const limit = section.limit;
    const truncated = typeof limit === "number" && merged.length > limit;
    const finalRows = truncated ? merged.slice(0, limit) : merged;
    const hiddenRows = truncated ? merged.slice(limit) : [];
    const title = section.title || BUILTIN_TITLES[list] || list;
    const showEmpty = section.showEmpty === true;

    if (finalRows.length > 0 || showEmpty) {
      const iconSlots = Math.max(1, ...merged.map((row) => (Array.isArray(row.icons) ? row.icons.length : 0)));
      const baseKey = `${list}::${title}`;
      const seen = sectionKeyCounts.get(baseKey) ?? 0;
      sectionKeyCounts.set(baseKey, seen + 1);
      const key = seen === 0 ? baseKey : `${baseKey}#${seen + 1}`;
      sections.push({
        key,
        index,
        list,
        title,
        builtin: isBuiltin,
        collapsed: section.collapsed === true,
        expandable: section.expandable !== false,
        rows: finalRows,
        hiddenRows,
        hiddenCount: hiddenRows.length,
        iconSlots,
      });
      totalRows += finalRows.length;
    }
  });

  const activeView = views.find((v) => v.isActive) || null;
  return {
    sections,
    warnings,
    baselineId: metrics.baselineId,
    baselineBurn: metrics.baselineBurn,
    counts: {
      total: visibleViews.length,
      noLimit: visibleViews.filter((v) => v.noLimit).length,
      new: visibleViews.filter((v) => v.isNew).length,
      rows: totalRows,
    },
    active: activeView
      ? { id: activeView.id, name: activeView.name, limitText: activeView.limitText, multText: activeView.multText }
      : null,
  };
}

// ---------------------------------------------------------------------------
// Insights data
// ---------------------------------------------------------------------------

export function formatDateTime(value) {
  const ms = toMs(value);
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const HISTORY_FIELD_LABELS = {
  input: "input",
  output: "output",
  cacheRead: "cache read",
  cacheWrite: "cache write",
  inputOverrides: "input tiers",
  outputOverrides: "output tiers",
  multipliers: "peak rules",
};

function historyEntryView(entry, glyphs, modelById) {
  const id = String(entry.id ?? "");
  const model = modelById?.get(id);
  const arrowFor = (direction) =>
    direction === "up" ? glyphs.up : direction === "down" ? glyphs.down : glyphs.changed;

  let kindLabel = "CHANGE";
  let detail = "";
  let arrow = arrowFor(entry.direction);
  let tone = changeTone(entry) ?? "warn";

  if (entry.kind === "limit") {
    kindLabel = "LIMIT";
    detail = `${entry.field}: ${formatLimit(entry.old)} → ${formatLimit(entry.new)}`;
  } else if (entry.kind === "price") {
    kindLabel = "PRICE";
    const fieldLabel = HISTORY_FIELD_LABELS[entry.field] ?? entry.field;
    if (["input", "output", "cacheRead"].includes(entry.field)) {
      detail = `${fieldLabel}: ${formatPriceValue(entry.old)} → ${formatPriceValue(entry.new)}`;
    } else {
      detail = `${fieldLabel} changed`;
    }
  } else if (entry.kind === "added") {
    kindLabel = "NEW";
    detail = entry.new ? `added: ${entry.new}` : "added to catalog";
    arrow = glyphs.new;
    tone = "good";
  } else if (entry.kind === "removed") {
    kindLabel = "REMOVED";
    detail = entry.old ? `removed: ${entry.old}` : "removed from catalog";
    arrow = "×";
    tone = "warn";
  }

  return {
    at: entry.at,
    when: formatDateTime(entry.at),
    kind: entry.kind,
    id,
    modelName: model?.name ?? id,
    kindLabel,
    detail,
    arrow,
    tone,
    field: entry.field,
    old: entry.old,
    new: entry.new,
    direction: entry.direction,
  };
}

export function buildInsights({ state, config, activeModel = null, now = Date.now(), rangeDays = 0 }) {
  const nowMs = toMs(now);
  const models = Object.values(isObject(state?.models) ? state.models : {});
  const showTypes = config.showTypes ?? SHOW_TYPES_DEFAULT;
  const metrics = computeMetrics(models, config, nowMs);
  const views = finalizeViews(metrics, config, { activeModel, now: nowMs });
  const visible = views.filter((v) => showTypes.includes(v.type));
  const modelById = new Map(views.map((v) => [v.id, v]));
  const history = Array.isArray(state?.history) ? state.history : [];
  const glyphs = { ...DEFAULT_ICON_GLYPHS, ...(config.icons?.glyphs ?? {}) };
  const cutoff = rangeDays > 0 ? nowMs - rangeDays * DAY_MS : null;
  const historyInRange = history.filter((entry) => {
    const at = Date.parse(entry.at);
    return Number.isFinite(at) && (cutoff === null || at >= cutoff);
  });
  const sortedHistory = [...historyInRange].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const changes = sortedHistory.map((entry) => historyEntryView(entry, glyphs, modelById));

  const newModels = visible
    .filter((v) => v.isNew)
    .sort((a, b) => {
      const da = releaseDateMs(a.releaseDate);
      const db = releaseDateMs(b.releaseDate);
      if (da === db) return a.name.localeCompare(b.name);
      return da < db ? 1 : -1;
    })
    .map((v) => ({
      id: v.id,
      name: v.name,
      type: v.type,
      releaseDate: v.releaseDate,
      lastUpdated: v.model.lastUpdated ?? null,
      firstSeen: state?.firstSeen?.[v.id] ?? null,
      multText: v.multText,
      limitText: v.limitText,
      colorClass: v.colorClass,
      colorSpec: v.colorSpec,
      active: v.isActive,
    }));

  const paid = visible.filter((v) => !v.noLimit && v.burn !== null);
  const paidByBurn = [...paid].sort((a, b) => a.burn - b.burn);
  const descriptive = (v) =>
    v
      ? {
          id: v.id,
          name: v.name,
          multText: v.multText,
          limitText: v.limitText,
          colorClass: v.colorClass,
          colorSpec: v.colorSpec,
        }
      : null;

  const typeCounts = {};
  for (const model of models) {
    const type = model.type ?? "unknown";
    typeCounts[type] = (typeCounts[type] ?? 0) + 1;
  }
  const historyTimes = history
    .map((entry) => Date.parse(entry.at))
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);

  const detailViews = [...visible].sort((a, b) => {
    const ka = a.noLimit ? 0 : a.burn === null ? Infinity : a.burn;
    const kb = b.noLimit ? 0 : b.burn === null ? Infinity : b.burn;
    return ka - kb || a.name.localeCompare(b.name);
  });

  const details = detailViews.map((v) => {
    const modelHistory = history
      .filter((entry) => entry.id === v.id)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .map((entry) => historyEntryView(entry, glyphs, modelById));
    const price = v.model.price ?? {};
    return {
      id: v.id,
      name: v.name,
      type: v.type,
      active: v.isActive,
      isNew: v.isNew,
      noLimit: v.noLimit,
      multValue: v.multValue,
      multText: v.multText,
      limitText: v.limitText,
      colorClass: v.colorClass,
      colorSpec: v.colorSpec,
      input: price.input ?? null,
      output: price.output ?? null,
      cacheRead: price.cacheRead ?? null,
      cacheWrite: price.cacheWrite ?? null,
      inputOverrides: price.inputOverrides ?? null,
      outputOverrides: price.outputOverrides ?? null,
      multipliers: price.multipliers ?? null,
      peakActive: v.peakActive === true,
      pricing: v.pricingInfo,
      context: v.context,
      blended: v.blended,
      limit: v.limit,
      burn: v.burn,
      baselineBurn: metrics.baselineBurn,
      baselineId: metrics.baselineId,
      monthlyUsage: v.model.monthlyUsage ?? null,
      releaseDate: v.releaseDate,
      lastUpdated: v.lastUpdated,
      firstSeen: state?.firstSeen?.[v.id] ?? null,
      training: v.model.training ?? null,
      zdr: v.model.zdr ?? null,
      limitedRegions: v.model.limitedRegions === true,
      featured: v.model.featured === true,
      history: modelHistory,
    };
  });

  return {
    now: nowMs,
    rangeDays,
    changes,
    newModels,
    details,
    summary: {
      plan: config.plan,
      baseline: config.baseline,
      baselineId: metrics.baselineId,
      baselineBurn: metrics.baselineBurn,
      outputWeight: config.pricing?.outputWeight ?? 0.3,
      pricing: { ...(config.pricing ?? DEFAULT_CONFIG.pricing) },
      showTypes: [...showTypes],
      visibleCount: visible.length,
      paidCount: paid.length,
      noLimitCount: visible.filter((v) => v.noLimit).length,
      newCount: newModels.length,
      catalogCount: models.length,
      typeCounts,
      cheapest: descriptive(paidByBurn[0] ?? null),
      mostExpensive: descriptive(paidByBurn[paidByBurn.length - 1] ?? null),
      changesInRange: changes.length,
      changesTotal: history.length,
      historyStart: historyTimes.length ? new Date(historyTimes[0]).toISOString() : null,
      historyEnd: historyTimes.length ? new Date(historyTimes[historyTimes.length - 1]).toISOString() : null,
      firstSnapshotAt: state?.firstSeenAt ?? null,
      lastSuccessAt: state?.lastSuccessAt ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// Misc helpers used by the TUI
// ---------------------------------------------------------------------------

export function readStoreValue(value) {
  return typeof value === "function" ? value() : value;
}

export function toggleModelInList(ids, modelId) {
  const current = Array.isArray(ids) ? ids : [];
  return current.includes(modelId) ? current.filter((id) => id !== modelId) : [...current, modelId];
}

// Slash commands registered with `arguments: true` receive the raw prompt
// input, including the command token itself (`/go-models refresh`). Strip a
// leading slash command and return the lower-cased argument text.
export function parseCommandInput(input, commandNames = ["go-models"]) {
  const tokens = String(input ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length > 0) {
    const first = tokens[0].toLowerCase();
    if (first.startsWith("/") || commandNames.includes(first)) tokens.shift();
  }
  return tokens.join(" ").trim().toLowerCase();
}

export function isoOrNow(value) {
  const ms = toMs(value);
  return new Date(ms).toISOString();
}
