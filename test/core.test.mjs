import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  applyFetch,
  buildInsights,
  buildSections,
  computeMetrics,
  defaultState,
  deleteConfigValue,
  finalizeViews,
  formatMultiplier,
  formatLimit,
  formatPrice,
  formatPriceValue,
  isValidColorString,
  isNewModel,
  loadConfig,
  normalizeApiModels,
  normalizeConfig,
  normalizeModel,
  parseJsonc,
  parseCommandInput,
  parseState,
  pruneHistory,
  resetConfigFile,
  resolveConfigPath,
  resolveDataDir,
  setConfigValue,
  toggleModelInList,
  multiplierColorSpec,
  truncateModelName,
  DEFAULT_CONFIG,
} from "../src/core.js";

const NOW = Date.parse("2026-12-25T10:00:00Z");

function rawModel(overrides = {}) {
  const id = overrides.id ?? "test-model";
  const input = overrides.input ?? 0.15;
  const output = overrides.output ?? 0.6;
  const limit = overrides.limit === undefined ? 100 : overrides.limit;
  const releaseDate = overrides.release_date ?? "2026-08-14";
  const monthly = limit === null ? undefined : { go: limit, "go-plus": limit * 2, "go-teams": limit + 5 };
  return {
    id,
    name: overrides.name ?? id,
    type: overrides.type ?? "chat",
    release_date: releaseDate,
    last_updated: releaseDate,
    limit: { context: overrides.context ?? 200000, output: 32000 },
    cost: {
      text: {
        input: { price: input, cache: { read: 0.01 } },
        output: { price: output },
      },
    },
    go: {
      monthly_usage: monthly,
      featured: overrides.featured ?? false,
      zdr: true,
      training: false,
    },
    ...overrides.extra,
  };
}

const RAW_MODELS = [
  rawModel({ id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", input: 0.15, output: 0.6, limit: 100, release_date: "2026-12-14" }),
  rawModel({ id: "glm-5.3", name: "GLM-5.3", input: 1.4, output: 4.4, limit: 200, release_date: "2026-08-14" }),
  rawModel({ id: "gpt-6-luna", name: "GPT-6 Luna", input: 0.1, output: 0.5, limit: 15, release_date: "2026-09-22" }),
  rawModel({ id: "hy4-flash", name: "Hy4 Flash", input: 0.07, output: 0.281, limit: 100, release_date: "2026-11-30" }),
  rawModel({ id: "subq-savant-1.4", name: "SubQ Savant 1.4", input: 0.1, output: 0.5, limit: 30, release_date: "2026-12-22" }),
  rawModel({ id: "subq-savant-1.5", name: "SubQ Savant 1.5", input: 0.1, output: 0.5, limit: 30, release_date: "2026-12-22" }),
  rawModel({ id: "beam-contributor", name: "Beam Contributor", input: 0, output: 0, limit: null, release_date: "2026-12-01" }),
  rawModel({ id: "text-embedding-3-small", name: "Embedding", input: 0.001, output: 0, limit: 10, type: "embedding", release_date: "2024-01-25" }),
];

function models() {
  return normalizeApiModels({ data: RAW_MODELS });
}

function baseConfig(overrides = {}) {
  return normalizeConfig({ ...overrides }).config;
}

function initialState() {
  return defaultState();
}

test("parseJsonc handles comments, URLs in strings and trailing commas", () => {
  const text = `{
    // line comment
    "url": "https://example.com/a//b",
    "note": "a /* not a comment */ b",
    "commas": "a,} and b,] and c, ]",
    /* block
       comment */
    "arr": [1, 2, 3,],
    "nested": { "ok": true, },
  }`;
  const parsed = parseJsonc(text);
  assert.deepEqual(parsed, {
    url: "https://example.com/a//b",
    note: "a /* not a comment */ b",
    commas: "a,} and b,] and c, ]",
    arr: [1, 2, 3],
    nested: { ok: true },
  });
});

test("parseJsonc throws on broken JSON", () => {
  assert.throws(() => parseJsonc("{ nope"));
  assert.throws(() => parseJsonc('{"a": "unterminated'));
});

test("parseCommandInput strips the leading slash command token", () => {
  assert.equal(parseCommandInput("/go-models"), "");
  assert.equal(parseCommandInput("/go-models "), "");
  assert.equal(parseCommandInput("/go-models refresh"), "refresh");
  assert.equal(parseCommandInput("/go-models   Toggle "), "toggle");
  assert.equal(parseCommandInput("/go-models help"), "help");
  assert.equal(parseCommandInput("refresh"), "refresh");
  assert.equal(parseCommandInput("  STATUS  "), "status");
  assert.equal(parseCommandInput(undefined), "");
  assert.equal(parseCommandInput("/go-models ?"), "?");
  assert.equal(parseCommandInput("go-models refresh"), "refresh");
});

test("resolve paths respect XDG and explicit overrides", () => {
  assert.equal(
    resolveConfigPath({ XDG_CONFIG_HOME: "/x/cfg" }, "/home/u"),
    "/x/cfg/opencode/go-models.jsonc"
  );
  assert.equal(resolveConfigPath({ OPENCODE_GO_MODELS_CONFIG: "/tmp/a.jsonc" }, "/home/u"), "/tmp/a.jsonc");
  assert.equal(resolveDataDir({ XDG_DATA_HOME: "/x/data" }, "/home/u"), "/x/data/opencode/go-models");
  assert.equal(resolveDataDir({ OPENCODE_GO_MODELS_DATA_DIR: "/tmp/d" }, "/home/u"), "/tmp/d");
});

test("normalizeConfig returns defaults and preserves section order", () => {
  const { config, warnings } = normalizeConfig({});
  assert.deepEqual(warnings, []);
  assert.equal(config.plan, "go");
  assert.equal(config.baseline, "min");
  assert.equal(config.new.withinDays, 14);
  assert.equal(config.history.changedWithinDays, 14);
  assert.deepEqual(
    config.sections.map((s) => s.list),
    ["active", "new", "changed-price", "changed-limit", "no-limit", "all"]
  );

  const custom = normalizeConfig({
    sections: [
      { list: "ulubione", title: "Favorites" },
      { list: "new" },
      "no-limit",
    ],
    lists: { ulubione: ["glm-5.3", "deepseek-v4.1-flash", "glm-5.3"] },
  });
  assert.deepEqual(custom.warnings, []);
  assert.deepEqual(custom.config.lists.ulubione, ["glm-5.3", "deepseek-v4.1-flash"]);
  assert.deepEqual(
    custom.config.sections.map((s) => [s.list, s.title]),
    [
      ["ulubione", "Favorites"],
      ["new", "New"],
      ["no-limit", "No limit"],
    ]
  );
});

test("normalizeConfig validates values and reports warnings", () => {
  const { config, warnings } = normalizeConfig({
    plan: "pro",
    refreshMinutes: 0,
    showTypes: [],
    new: { withinDays: -1 },
    outputWeight: "x",
    pricing: {
      inputWeight: -1,
      outputWeight: 2000,
      cacheReadWeight: "x",
      cacheWriteWeight: 5,
      cacheWriteTtl: "",
      peak: "bogus",
      contextTokens: -5,
    },
    columns: ["limit", "name", "limit", "bogus"],
    name: { maxChars: 99, truncate: "weird", activeBold: "yes" },
    icons: {
      mode: "weird",
      activePeak: "bogus",
      priority: ["bogus", "new", "new"],
      gap: "toolong",
      glyphs: { active: "", new: 123, up: "▲", bogus: "x" },
    },
    colors: { goodUpTo: 9, warnUpTo: 2, good: 123, heading: 42, name: "accent", detail: "muted" },
    history: { retentionDays: 0, maxEntries: 0 },
    alerts: { toastOnLimitChange: "yes" },
    lists: { new: ["x"], bad: "nope", empty: [1, "glm-5.3"] },
    sections: [{ list: "missing" }, { list: "all", sort: "bogus", limit: 0, collapsed: "yes", expandable: "yes" }],
  });
  assert.equal(config.plan, "go");
  assert.equal(config.refreshMinutes, 30);
  assert.deepEqual(config.showTypes, ["chat"]);
  assert.equal(config.new.withinDays, 14);
  assert.equal(config.pricing.inputWeight, 1);
  assert.equal(config.pricing.outputWeight, 0.3);
  assert.equal(config.pricing.cacheReadWeight, 0);
  assert.equal(config.pricing.cacheWriteWeight, 5);
  assert.equal(config.pricing.cacheWriteTtl, "min");
  assert.equal(config.pricing.peak, "off");
  assert.equal(config.pricing.contextTokens, null);
  assert.deepEqual(config.columns, ["limit", "name"]);
  assert.equal(config.name.maxChars, 24);
  assert.equal(config.name.truncate, "smart");
  assert.equal(config.name.activeBold, true);
  assert.equal(config.icons.mode, "single");
  assert.equal(config.icons.activePeak, "replace");
  assert.deepEqual(config.icons.priority, ["new"]);
  assert.equal(config.icons.gap, " ");
  assert.equal(config.icons.glyphs.active, "●");
  assert.equal(config.icons.glyphs.new, "✦");
  assert.equal(config.icons.glyphs.up, "▲");
  assert.equal(config.colors.goodUpTo, 2);
  assert.equal(config.colors.warnUpTo, 9);
  assert.equal(config.colors.good, "success");
  assert.equal(config.colors.heading, "muted");
  assert.equal(config.colors.name, "accent");
  assert.equal(config.colors.detail, "muted");
  assert.equal(config.history.retentionDays, 90);
  assert.equal(config.history.maxEntries, 1000);
  assert.equal(config.alerts.toastOnLimitChange, true);
  assert.deepEqual(config.lists, { empty: ["glm-5.3"] });
  assert.deepEqual(config.sections, [{ list: "all", title: "All" }]);
  assert.ok(warnings.some((w) => w.includes("Unknown plan")));
  assert.ok(warnings.some((w) => w.includes("conflicts with a built-in list")));
  assert.ok(warnings.some((w) => w.includes("unknown list")));
  assert.ok(warnings.some((w) => w.includes("icons.mode")));
  assert.ok(warnings.some((w) => w.includes("icons.activePeak")));
  assert.ok(warnings.some((w) => w.includes("Unknown icon key")));
  assert.ok(warnings.some((w) => w.includes("icons.glyphs.active")));
  assert.ok(warnings.some((w) => w.includes("expandable must be a boolean")));
  assert.ok(warnings.some((w) => w.includes("pricing.peak")));
  assert.ok(warnings.some((w) => w.includes("pricing.inputWeight")));
});

test("name config supports v0.1.0 nameMaxChars alias and full options", () => {
  const legacy = normalizeConfig({ nameMaxChars: 30 });
  assert.equal(legacy.config.name.maxChars, 30);
  assert.equal(legacy.config.name.truncate, "smart");
  assert.equal(legacy.config.name.activeBold, true);

  const full = normalizeConfig({
    name: { maxChars: 32, truncate: "middle", activeBold: false },
    icons: {
      mode: "multiple",
      priority: ["changed", "active", "new", "no-limit", "missing"],
      gap: "  ",
      glyphs: { active: "▶", new: "★", up: "△", down: "▽", changed: "*", "no-limit": "∅", missing: "!" },
    },
  });
  assert.deepEqual(full.warnings, []);
  assert.deepEqual(full.config.name, { maxChars: 32, truncate: "middle", activeBold: false });
  assert.equal(full.config.icons.mode, "multiple");
  assert.deepEqual(full.config.icons.priority, ["changed", "active", "new", "no-limit", "missing"]);
  assert.equal(full.config.icons.gap, "  ");
  assert.equal(full.config.icons.glyphs.active, "▶");
  assert.equal(full.config.icons.glyphs["no-limit"], "∅");
});

test("normalizeApiModels rejects malformed payloads and skips broken entries", () => {
  assert.throws(() => normalizeApiModels({ nope: [] }), /Unexpected models API response/);
  assert.throws(() => normalizeApiModels({ data: [] }), /no usable models/);
  const [model] = normalizeApiModels({
    data: [rawModel({ id: "ok", limit: 60 }), { name: "no id" }, null],
  });
  assert.equal(model.id, "ok");
  assert.equal(model.monthlyUsage.go, 60);
  assert.equal(model.price.input, 0.15);
});

test("computeMetrics with baseline min and explicit model", () => {
  const list = models();
  const min = computeMetrics(list, baseConfig());
  assert.equal(min.baselineId, "hy4-flash");
  assert.ok(min.baselineBurn > 0);

  const minViews = finalizeViews(min, baseConfig(), { now: NOW });
  const byId = Object.fromEntries(minViews.map((v) => [v.id, v]));
  assert.equal(byId["hy4-flash"].multValue, 1);
  assert.equal(byId["hy4-flash"].multText, "1.0x");
  assert.ok(byId["deepseek-v4.1-flash"].multValue > 1);
  assert.equal(byId["beam-contributor"].noLimit, true);
  assert.equal(byId["beam-contributor"].multText, "0.0x");
  assert.equal(byId["beam-contributor"].limitText, "free");
  assert.equal(byId["beam-contributor"].colorClass, "muted");

  const deepseek = baseConfig({ baseline: "deepseek-v4.1-flash" });
  const explicit = finalizeViews(computeMetrics(list, deepseek), deepseek, { now: NOW });
  const exp = Object.fromEntries(explicit.map((v) => [v.id, v]));
  assert.equal(exp["deepseek-v4.1-flash"].multText, "1.0x");
  assert.equal(exp["hy4-flash"].multText, "0.5x");
  assert.equal(exp["glm-5.3"].multText, "4.1x");
  assert.equal(exp["gpt-6-luna"].multText, "5.1x");
  assert.equal(exp["glm-5.3"].colorClass, "warning");
  assert.equal(exp["hy4-flash"].colorClass, "good");
});

test("missing baseline falls back to min; unknown price or limit becomes ?", () => {
  const list = [
    rawModel({ id: "a", input: 1, output: 1, limit: 100 }),
    rawModel({ id: "b", input: 2, output: 2, limit: 100 }),
    rawModel({ id: "unknown-price", input: null, output: null, limit: 100, extra: { cost: {} } }),
  ];
  const normalized = normalizeApiModels({ data: list });
  const cfg = baseConfig({ baseline: "does-not-exist" });
  const metrics = computeMetrics(normalized, cfg);
  assert.equal(metrics.baselineId, "a");
  const views = Object.fromEntries(finalizeViews(metrics, cfg, { now: NOW }).map((v) => [v.id, v]));
  assert.equal(views.a.multText, "1.0x");
  assert.equal(views.b.multText, "2.0x");
  assert.equal(views["unknown-price"].multText, "?");
  assert.equal(views["unknown-price"].colorClass, "muted");
});

test("new models use release_date, not an explicit new flag", () => {
  const cfg = baseConfig();
  const list = models();
  const byId = Object.fromEntries(list.map((m) => [m.id, m]));
  assert.equal(isNewModel(byId["deepseek-v4.1-flash"], cfg, NOW), true);
  assert.equal(isNewModel(byId["subq-savant-1.4"], cfg, NOW), true);
  assert.equal(isNewModel(byId["subq-savant-1.5"], cfg, NOW), true);
  assert.equal(isNewModel(byId["hy4-flash"], cfg, NOW), false);
  assert.equal(isNewModel(byId["glm-5.3"], cfg, NOW), false);
  assert.equal(isNewModel(byId["deepseek-v4.1-flash"], baseConfig({ new: { withinDays: 5 } }), NOW), false);
  assert.equal(isNewModel(byId["deepseek-v4.1-flash"], baseConfig({ new: { withinDays: 0 } }), NOW), false);
});

test("applyFetch initial snapshot records no history and stores firstSeen", () => {
  const first = applyFetch({ state: initialState(), models: models(), config: baseConfig(), now: NOW });
  assert.equal(first.isInitial, true);
  assert.deepEqual(first.entries, []);
  assert.equal(first.state.initialized, true);
  assert.equal(first.state.lastSuccessAt, new Date(NOW).toISOString());
  assert.ok(first.state.firstSeen["glm-5.3"]);
  assert.deepEqual(first.state.history, []);

  // Parsing serialized state round-trips cleanly.
  const parsed = parseState(JSON.stringify(first.state));
  assert.equal(parsed.initialized, true);
  assert.equal(Object.keys(parsed.models).length, RAW_MODELS.length);
});

test("applyFetch detects limit, price, added and removed changes and prunes history", () => {
  const cfg = baseConfig();
  const first = applyFetch({ state: initialState(), models: models(), config: cfg, now: NOW });

  const raw2 = JSON.parse(JSON.stringify(RAW_MODELS));
  const glm = raw2.find((m) => m.id === "glm-5.3");
  glm.go.monthly_usage.go = 15;
  const ds = raw2.find((m) => m.id === "deepseek-v4.1-flash");
  ds.cost.text.input.price = 0.2;
  raw2.push(rawModel({ id: "fresh-model", name: "Fresh Model", release_date: "2026-12-24" }));
  const withoutBeam = raw2.filter((m) => m.id !== "beam-contributor");

  const second = applyFetch({
    state: first.state,
    models: normalizeApiModels({ data: withoutBeam }),
    config: cfg,
    now: NOW + 60000,
  });
  assert.equal(second.isInitial, false);
  const byKey = new Map(second.entries.map((e) => [`${e.kind}:${e.id}:${e.field}`, e]));
  assert.equal(byKey.get("limit:glm-5.3:go").old, 200);
  assert.equal(byKey.get("limit:glm-5.3:go").new, 15);
  assert.equal(byKey.get("limit:glm-5.3:go").direction, "down");
  assert.equal(byKey.get("price:deepseek-v4.1-flash:input").old, 0.15);
  assert.equal(byKey.get("price:deepseek-v4.1-flash:input").new, 0.2);
  assert.equal(byKey.get("price:deepseek-v4.1-flash:input").direction, "up");
  assert.equal(byKey.get("added:fresh-model:null").kind, "added");
  assert.equal(byKey.get("removed:beam-contributor:null").kind, "removed");
  assert.equal(second.state.firstSeen["fresh-model"], new Date(NOW + 60000).toISOString());
  assert.equal(second.state.firstSeen["beam-contributor"], undefined);
  assert.equal(second.state.history.length, second.entries.length);

  const oldHistory = [{ at: new Date(NOW - 100 * 86400000).toISOString(), kind: "price", id: "x", field: "input", old: 1, new: 2, direction: "up" }];
  const pruned = pruneHistory([...oldHistory, ...second.state.history], cfg, NOW + 60000);
  assert.equal(pruned.some((e) => e.id === "x"), false);
  assert.equal(pruned.length, second.state.history.length);
});

test("buildSections builds ordered sections, built-ins, custom lists and markers", () => {
  const cfg = baseConfig({
    baseline: "deepseek-v4.1-flash",
    lists: {
      favorites: ["glm-5.3", "deepseek-v4.1-flash", "missing-id"],
    },
    sections: [
      { list: "favorites", title: "Favorites" },
      { list: "new" },
      { list: "changed-price", title: "Price changed" },
      { list: "changed-limit", title: "Limit changed" },
      { list: "no-limit" },
      { list: "all", limit: 3, collapsed: true },
    ],
  });
  const first = applyFetch({ state: initialState(), models: models(), config: cfg, now: NOW });

  const raw2 = JSON.parse(JSON.stringify(RAW_MODELS));
  raw2.find((m) => m.id === "glm-5.3").go.monthly_usage.go = 15;
  raw2.find((m) => m.id === "gpt-6-luna").cost.text.input.price = 0.2;
  const second = applyFetch({
    state: first.state,
    models: normalizeApiModels({ data: raw2 }),
    config: cfg,
    now: NOW + 60000,
  });

  const built = buildSections({
    state: second.state,
    config: cfg,
    activeModel: { providerID: "opencode-go", modelID: "deepseek-v4.1-flash" },
    now: NOW + 60000,
  });

  assert.deepEqual(
    built.sections.map((s) => [s.list, s.title]),
    [
      ["favorites", "Favorites"],
      ["new", "New"],
      ["changed-price", "Price changed"],
      ["changed-limit", "Limit changed"],
      ["no-limit", "No limit"],
      ["all", "All"],
    ]
  );

  const favorites = built.sections[0];
  assert.deepEqual(favorites.rows.map((r) => r.id), ["glm-5.3", "deepseek-v4.1-flash", "missing-id"]);
  assert.equal(favorites.rows[0].change.direction, "down");
  assert.equal(favorites.rows[0].change.tone, "bad");
  assert.equal(favorites.rows[1].active, true);
  assert.equal(favorites.rows[2].missing, true);
  assert.equal(favorites.rows[2].name, "? missing-id");

  const newSection = built.sections[1];
  assert.deepEqual(newSection.rows.map((r) => r.id).sort(), ["deepseek-v4.1-flash", "subq-savant-1.4", "subq-savant-1.5"]);

  const priceSection = built.sections[2];
  assert.deepEqual(priceSection.rows.map((r) => r.id), ["gpt-6-luna"]);
  assert.equal(priceSection.rows[0].change.kind, "price");
  assert.equal(priceSection.rows[0].change.direction, "up");
  assert.equal(priceSection.rows[0].change.tone, "bad");

  const limitSection = built.sections[3];
  assert.deepEqual(limitSection.rows.map((r) => r.id), ["glm-5.3"]);
  assert.equal(limitSection.rows[0].change.kind, "limit");
  assert.equal(limitSection.rows[0].change.direction, "down");
  assert.equal(limitSection.rows[0].limitText, "$15");
  assert.equal(limitSection.rows[0].limitChangeText, "$200 » $15");
  // Other sections still show the current limit only.
  assert.equal(favorites.rows[0].limitChangeText, null);
  assert.equal(priceSection.rows[0].limitChangeText, null);

  const noLimit = built.sections[4];
  assert.deepEqual(noLimit.rows.map((r) => r.id), ["beam-contributor"]);

  const all = built.sections[5];
  assert.equal(all.collapsed, true);
  assert.equal(all.expandable, true);
  assert.equal(all.rows.length, 3);
  assert.equal(all.hiddenCount, 4); // 7 chat models, 3 shown
  assert.equal(all.hiddenRows.length, 4);
  assert.equal(all.rows.length + all.hiddenRows.length, 7);
  assert.equal(built.counts.total, 7);
  assert.equal(built.counts.noLimit, 1);
  assert.equal(built.counts.new, 3);
  assert.equal(built.active.id, "deepseek-v4.1-flash");
});

test("formatters", () => {
  assert.equal(formatMultiplier(0), "0.0x");
  assert.equal(formatMultiplier(1), "1.0x");
  assert.equal(formatMultiplier(4.12), "4.1x");
  assert.equal(formatMultiplier(12.6), "13x");
  assert.equal(formatMultiplier(null), "?");
  assert.equal(formatLimit(100), "$100");
  assert.equal(formatLimit(1000), "$1,000");
  assert.equal(formatLimit(15.5), "$15.5");
  assert.equal(formatLimit(null), "?");
  const m = normalizeModel(rawModel({ id: "p", input: 0.15, output: 0.6 }));
  assert.equal(formatPrice(m), "$0.15/$0.6");
});

test("truncateModelName smart mode keeps distinguishing suffixes", () => {
  const cfg = (name) => baseConfig({ name });
  assert.equal(
    truncateModelName("DeepSeek V4.1 Flash 1214", cfg({ maxChars: 24, truncate: "smart" })),
    "DeepSeek V4.1 Flash 1214"
  );
  assert.equal(
    truncateModelName("DeepSeek V4.1 Flash 1214 Fast", cfg({ maxChars: 26, truncate: "smart" })),
    "DeepSeek V4.1 Fl…1214 Fast"
  );
  assert.equal(
    truncateModelName("DeepSeek V4.1 Flash 1214", cfg({ maxChars: 22, truncate: "smart" })),
    "DeepSeek V4.1 Fla…1214"
  );
  assert.equal(
    truncateModelName("Kimi K3.1 Pro Fast", cfg({ maxChars: 16, truncate: "smart" })),
    "Kimi K3.1 P…Fast"
  );

  assert.equal(
    truncateModelName("DeepSeek V4.1 Flash 1214 Fast", cfg({ maxChars: 26, truncate: "end" })),
    "DeepSeek V4.1 Flash 1214 …"
  );
  const middle = truncateModelName("DeepSeek V4.1 Flash 1214 Fast", cfg({ maxChars: 26, truncate: "middle" }));
  assert.ok(middle.length <= 26);
  assert.ok(middle.includes("…"));
  assert.ok(middle.startsWith("DeepSeek"));
  assert.ok(middle.endsWith("Fast"));

  // A single very long token falls back to a balanced middle cut.
  const longToken = truncateModelName("Supercalifragilisticexpialidocious", cfg({ maxChars: 14, truncate: "smart" }));
  assert.ok(longToken.length <= 14);
  assert.ok(longToken.includes("…"));
});

test("row icons use single-mode priority, multiple mode and custom glyphs", () => {
  const cfg = baseConfig({
    new: { withinDays: 30 },
    sections: [
      { list: "no-limit", title: "No limit" },
      { list: "new", title: "New" },
    ],
  });
  const state = applyFetch({ state: initialState(), models: models(), config: cfg, now: NOW }).state;
  const built = buildSections({
    state,
    config: cfg,
    activeModel: { providerID: "opencode-go", modelID: "deepseek-v4.1-flash" },
    now: NOW,
  });
  const noLimit = built.sections[0];
  const beam = noLimit.rows.find((r) => r.id === "beam-contributor");
  // beam is both new (24 days < 30) and no-limit; default priority puts new first.
  assert.deepEqual(beam.icons.map((i) => [i.key, i.glyph]), [["new", "✦"]]);
  assert.equal(noLimit.iconSlots, 1);

  const newSection = built.sections[1];
  const activeRow = newSection.rows.find((r) => r.id === "deepseek-v4.1-flash");
  assert.deepEqual(activeRow.icons.map((i) => [i.key, i.glyph]), [["active", "●"]]);

  // Swap priority: no-limit wins over new in single mode.
  const noLimitFirst = baseConfig({
    new: { withinDays: 30 },
    icons: { mode: "single", priority: ["no-limit", "new", "changed", "active", "missing"] },
    sections: [{ list: "no-limit", title: "No limit" }],
  });
  const built2 = buildSections({
    state: applyFetch({ state: initialState(), models: models(), config: noLimitFirst, now: NOW }).state,
    config: noLimitFirst,
    now: NOW,
  });
  const beam2 = built2.sections[0].rows.find((r) => r.id === "beam-contributor");
  assert.deepEqual(beam2.icons.map((i) => [i.key, i.glyph]), [["no-limit", "∞"]]);

  // Multiple mode shows every applicable icon in priority order and reserves slots.
  const multiple = baseConfig({
    new: { withinDays: 30 },
    icons: {
      mode: "multiple",
      priority: ["active", "new", "no-limit", "changed", "missing"],
      gap: " ",
      glyphs: { active: "▶", new: "★", up: "△", down: "▽", changed: "*", "no-limit": "∅", missing: "!" },
    },
    sections: [
      { list: "no-limit", title: "No limit" },
      { list: "new", title: "New" },
    ],
  });
  const state3 = applyFetch({ state: initialState(), models: models(), config: multiple, now: NOW }).state;
  const built3 = buildSections({
    state: state3,
    config: multiple,
    activeModel: { providerID: "opencode-go", modelID: "deepseek-v4.1-flash" },
    now: NOW,
  });
  const noLimit3 = built3.sections[0];
  const beam3 = noLimit3.rows.find((r) => r.id === "beam-contributor");
  assert.deepEqual(beam3.icons.map((i) => [i.key, i.glyph]), [
    ["new", "★"],
    ["no-limit", "∅"],
  ]);
  assert.equal(noLimit3.iconSlots, 2);
  const active3 = built3.sections[1].rows.find((r) => r.id === "deepseek-v4.1-flash");
  assert.deepEqual(active3.icons.map((i) => [i.key, i.glyph]), [
    ["active", "▶"],
    ["new", "★"],
  ]);
});

test("active section shows the current model and changed sections prioritize change direction", () => {
  const cfg = baseConfig({
    new: { withinDays: 14 },
    baseline: "deepseek-v4.1-flash",
    sections: [
      { list: "active", title: "Active" },
      { list: "changed-limit", title: "Limit changed" },
      { list: "new", title: "New" },
    ],
  });
  const first = applyFetch({ state: initialState(), models: models(), config: cfg, now: NOW });
  const raw2 = JSON.parse(JSON.stringify(RAW_MODELS));
  // Both changed models are also inside the new window; subq-savant-1.4 is active.
  raw2.find((m) => m.id === "subq-savant-1.4").go.monthly_usage.go = 15;
  raw2.find((m) => m.id === "subq-savant-1.5").go.monthly_usage.go = 45;
  const second = applyFetch({
    state: first.state,
    models: normalizeApiModels({ data: raw2 }),
    config: cfg,
    now: NOW + 60000,
  });
  const activeModel = { providerID: "opencode-go", modelID: "subq-savant-1.4" };

  const built = buildSections({ state: second.state, config: cfg, activeModel, now: NOW + 60000 });
  const [activeSection, limitSection, newSection] = built.sections;
  assert.deepEqual(activeSection.rows.map((r) => r.id), ["subq-savant-1.4"]);
  assert.deepEqual(activeSection.rows[0].icons.map((i) => [i.key, i.glyph]), [["active", "●"]]);

  const downRow = limitSection.rows.find((r) => r.id === "subq-savant-1.4");
  const upRow = limitSection.rows.find((r) => r.id === "subq-savant-1.5");
  assert.equal(downRow.isNew, true);
  assert.deepEqual(downRow.icons.map((i) => [i.key, i.glyph]), [["changed", "↓"]]);
  assert.deepEqual(upRow.icons.map((i) => [i.key, i.glyph]), [["changed", "↑"]]);
  assert.equal(downRow.limitChangeText, "$30 » $15");
  assert.equal(upRow.limitChangeText, "$30 » $45");
  assert.equal(activeSection.rows[0].limitChangeText, null);
  assert.equal(newSection.rows.find((r) => r.id === "subq-savant-1.5").limitChangeText, null);
  // The same new+changed models keep their normal icons in the New section.
  assert.deepEqual(
    newSection.rows
      .filter((r) => r.id.startsWith("subq-savant"))
      .map((r) => [r.id, r.icons[0].key]),
    [
      ["subq-savant-1.4", "active"],
      ["subq-savant-1.5", "new"],
    ]
  );

  // No active model -> section is omitted; showEmpty keeps an empty section.
  const noActive = buildSections({ state: second.state, config: cfg, now: NOW + 60000 });
  assert.equal(noActive.sections.some((s) => s.list === "active"), false);
  const showEmptyCfg = baseConfig({
    sections: [{ list: "active", title: "Active", showEmpty: true }],
  });
  const empty = buildSections({ state: second.state, config: showEmptyCfg, now: NOW + 60000 });
  assert.equal(empty.sections[0].rows.length, 0);

  // Multiple mode puts the change direction first, then active/new in priority order.
  const multiCfg = baseConfig({
    new: { withinDays: 14 },
    icons: { mode: "multiple", priority: ["active", "new", "changed", "peak", "no-limit", "missing"] },
    sections: [{ list: "changed-limit", title: "Limit changed" }],
  });
  const multi = buildSections({ state: second.state, config: multiCfg, activeModel, now: NOW + 60000 });
  const multiDown = multi.sections[0].rows.find((r) => r.id === "subq-savant-1.4");
  assert.deepEqual(multiDown.icons.map((i) => i.key), ["changed", "active", "new"]);

  // Section-level iconPriority overrides the changed-section default.
  const overrideCfg = baseConfig({
    new: { withinDays: 14 },
    sections: [
      {
        list: "changed-limit",
        title: "Limit changed",
        iconPriority: ["new", "changed", "active"],
      },
    ],
  });
  const override = buildSections({ state: second.state, config: overrideCfg, activeModel, now: NOW + 60000 });
  const overrideRow = override.sections[0].rows.find((r) => r.id === "subq-savant-1.4");
  assert.deepEqual(overrideRow.icons.map((i) => [i.key, i.glyph]), [["new", "✦"]]);
});

test("section highlightActive false renders the active model as a normal row", () => {
  const cfg = baseConfig({
    new: { withinDays: 14 },
    lists: { favorites: ["deepseek-v4.1-flash"] },
    sections: [
      { list: "active", title: "Active" },
      { list: "favorites", title: "Favorites", highlightActive: false },
      { list: "all", title: "All", highlightActive: true },
    ],
  });
  const state = applyFetch({ state: initialState(), models: models(), config: cfg, now: NOW }).state;
  const activeModel = { providerID: "opencode-go", modelID: "deepseek-v4.1-flash" };
  const built = buildSections({ state, config: cfg, activeModel, now: NOW });
  const activeRow = built.sections[0].rows[0];
  const favRow = built.sections[1].rows[0];
  const allRow = built.sections[2].rows.find((r) => r.id === "deepseek-v4.1-flash");

  assert.equal(activeRow.active, true);
  assert.equal(activeRow.highlightActive, true);
  assert.deepEqual(activeRow.icons.map((i) => [i.key, i.glyph]), [["active", "●"]]);

  assert.equal(favRow.active, true);
  assert.equal(favRow.highlightActive, false);
  assert.deepEqual(favRow.icons.map((i) => [i.key, i.glyph]), [["new", "✦"]]);

  assert.equal(allRow.highlightActive, true);
  assert.deepEqual(allRow.icons.map((i) => [i.key, i.glyph]), [["active", "●"]]);

  const bad = normalizeConfig({ sections: [{ list: "all", highlightActive: "no" }] });
  assert.equal(bad.config.sections[0].highlightActive, undefined);
  assert.ok(bad.warnings.some((w) => w.includes("sections[0].highlightActive must be a boolean")));
});

test("section iconPriority config validation", () => {
  const { config, warnings } = normalizeConfig({
    sections: [
      { list: "changed-limit", iconPriority: ["changed", "active", "changed", "bogus"] },
      { list: "all", iconPriority: [] },
      { list: "new", iconPriority: "changed" },
    ],
  });
  assert.deepEqual(config.sections[0].iconPriority, ["changed", "active"]);
  assert.equal(config.sections[1].iconPriority, undefined);
  assert.equal(config.sections[2].iconPriority, undefined);
  assert.ok(warnings.some((w) => w.includes("sections[0].iconPriority unknown icon key")));
  assert.ok(warnings.some((w) => w.includes("sections[1].iconPriority is empty")));
  assert.ok(warnings.some((w) => w.includes("sections[2].iconPriority must be an array")));
});

test("section expandable false keeps the old static truncation", () => {
  const cfg = baseConfig({
    sections: [{ list: "all", title: "All", limit: 3, expandable: false }],
  });
  const state = applyFetch({ state: initialState(), models: models(), config: cfg, now: NOW }).state;
  const built = buildSections({ state, config: cfg, now: NOW });
  const all = built.sections[0];
  assert.equal(all.expandable, false);
  assert.equal(all.rows.length, 3);
  assert.equal(all.hiddenRows.length, 4);
  assert.equal(all.hiddenCount, 4);
});

test("palette config validation and custom fallback", () => {
  const { config, warnings } = normalizeConfig({
    colors: {
      palette: "rainbow",
      paletteScale: "linear",
      paletteMin: 2,
      paletteMax: 20,
      paletteStops: ["#111111", "#eeeeee"],
    },
  });
  assert.deepEqual(warnings, []);
  assert.equal(config.colors.palette, "rainbow");
  assert.equal(config.colors.paletteScale, "linear");
  assert.equal(config.colors.paletteMin, 2);
  assert.equal(config.colors.paletteMax, 20);
  assert.deepEqual(config.colors.paletteStops, ["#111111", "#eeeeee"]);

  const bad = normalizeConfig({
    colors: {
      palette: "nope",
      paletteScale: "cubic",
      paletteMin: 0,
      paletteMax: -1,
      paletteStops: ["#fff"],
    },
  });
  assert.equal(bad.config.colors.palette, "traffic");
  assert.equal(bad.config.colors.paletteScale, "log");
  assert.equal(bad.config.colors.paletteMin, 0.5);
  assert.equal(bad.config.colors.paletteMax, 50);
  assert.deepEqual(bad.config.colors.paletteStops, []);
  assert.ok(bad.warnings.some((w) => w.includes("colors.palette")));

  const swapped = normalizeConfig({ colors: { paletteMin: 20, paletteMax: 2 } });
  assert.equal(swapped.config.colors.paletteMin, 2);
  assert.equal(swapped.config.colors.paletteMax, 20);

  const customMissing = normalizeConfig({ colors: { palette: "custom" } });
  assert.equal(customMissing.config.colors.palette, "traffic");
  assert.ok(customMissing.warnings.some((w) => w.includes("needs colors.paletteStops")));
});

test("multiplierColorSpec supports traffic, gradient and custom palettes", () => {
  const traffic = baseConfig().colors;
  assert.deepEqual(multiplierColorSpec(1, false, traffic), { kind: "role", value: "good" });
  assert.deepEqual(multiplierColorSpec(2, false, traffic), { kind: "role", value: "warning" });
  assert.deepEqual(multiplierColorSpec(6, false, traffic), { kind: "role", value: "bad" });
  assert.deepEqual(multiplierColorSpec(0, true, traffic), { kind: "role", value: "muted" });
  assert.deepEqual(multiplierColorSpec(null, false, traffic), { kind: "role", value: "muted" });

  const ocean = baseConfig({ colors: { palette: "ocean" } }).colors;
  assert.deepEqual(multiplierColorSpec(0, true, ocean), { kind: "color", value: "#38bdf8" });
  assert.deepEqual(multiplierColorSpec(0.5, false, ocean), { kind: "color", value: "#38bdf8" });
  assert.deepEqual(multiplierColorSpec(5, false, ocean), { kind: "color", value: "#34d399" });
  assert.deepEqual(multiplierColorSpec(50, false, ocean), { kind: "color", value: "#fb923c" });
  assert.deepEqual(multiplierColorSpec(500, false, ocean), { kind: "color", value: "#fb923c" });

  const custom = baseConfig({
    colors: {
      palette: "custom",
      paletteStops: ["#000000", "#ffffff"],
      paletteScale: "linear",
      paletteMin: 1,
      paletteMax: 3,
    },
  }).colors;
  assert.deepEqual(multiplierColorSpec(2, false, custom), { kind: "color", value: "#808080" });
  assert.deepEqual(multiplierColorSpec(0, true, custom), { kind: "color", value: "#000000" });

  // Non-hex stops are passed through (resolved by the TUI theme), not mixed.
  const named = baseConfig({
    colors: { palette: "custom", paletteStops: ["success", "error"], paletteMin: 1, paletteMax: 3, paletteScale: "linear" },
  }).colors;
  assert.deepEqual(multiplierColorSpec(1.1, false, named), { kind: "color", value: "success" });
  assert.deepEqual(multiplierColorSpec(2.9, false, named), { kind: "color", value: "error" });
});

test("built-in pastel, muted and opencode palettes have presets", () => {
  const pastel = baseConfig({ colors: { palette: "pastel" } }).colors;
  assert.deepEqual(multiplierColorSpec(0, true, pastel), { kind: "color", value: "#93c5fd" });
  assert.deepEqual(multiplierColorSpec(50, false, pastel), { kind: "color", value: "#fdba74" });

  const muted = baseConfig({ colors: { palette: "muted" } }).colors;
  assert.deepEqual(multiplierColorSpec(0, true, muted), { kind: "color", value: "#8b9daf" });
  assert.deepEqual(multiplierColorSpec(50, false, muted), { kind: "color", value: "#b08a8a" });

  const opencode = baseConfig({ colors: { palette: "opencode" } }).colors;
  assert.deepEqual(multiplierColorSpec(0, true, opencode), { kind: "color", value: "#5b9cf6" });
  assert.deepEqual(multiplierColorSpec(50, false, opencode), { kind: "color", value: "#e8663d" });
  const mid = multiplierColorSpec(5, false, opencode);
  assert.equal(mid.kind, "color");
  assert.match(mid.value, /^#[0-9a-f]{6}$/);
});

test("finalizeViews and buildSections attach palette colorSpec", () => {
  const cfg = baseConfig({ baseline: "deepseek-v4.1-flash", colors: { palette: "ocean" } });
  const metrics = computeMetrics(models(), cfg);
  const views = Object.fromEntries(finalizeViews(metrics, cfg, { now: NOW }).map((v) => [v.id, v]));
  assert.equal(views["deepseek-v4.1-flash"].colorSpec.kind, "color");
  assert.equal(views["beam-contributor"].colorSpec.value, "#38bdf8");

  const state = applyFetch({ state: initialState(), models: models(), config: cfg, now: NOW }).state;
  const built = buildSections({
    state,
    config: cfg,
    activeModel: { providerID: "opencode-go", modelID: "deepseek-v4.1-flash" },
    now: NOW,
  });
  const noLimit = built.sections.find((s) => s.list === "no-limit");
  assert.equal(noLimit.rows[0].colorSpec.value, "#38bdf8");
  const newSection = built.sections.find((s) => s.list === "new");
  assert.ok(newSection.rows.every((r) => r.colorSpec && r.colorSpec.kind === "color"));
});

test("config edits preserve comments and reset removes overrides", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "go-models-config-"));
  try {
    const file = path.join(dir, "go-models.jsonc");
    fs.writeFileSync(
      file,
      `// my personal config\n{\n  // palette choice\n  "plan": "go",\n  "colors": {\n    "palette": "ocean",\n  },\n  "sections": [\n    { "list": "all", "title": "All" },\n    { "list": "new", "title": "New" },\n  ],\n}\n`
    );

    let loaded = setConfigValue(file, ["colors", "palette"], "rainbow");
    assert.equal(loaded.warnings.length, 0);
    assert.equal(loaded.config.colors.palette, "rainbow");
    let text = fs.readFileSync(file, "utf8");
    assert.ok(text.includes("// my personal config"));
    assert.ok(text.includes("// palette choice"));
    assert.ok(text.includes('"rainbow"'));

    loaded = setConfigValue(file, ["lists", "ulubione"], ["glm-5.3", "deepseek-v4.1-flash"]);
    assert.deepEqual(loaded.config.lists, { ulubione: ["glm-5.3", "deepseek-v4.1-flash"] });
    assert.deepEqual(loadConfig(file).config.lists.ulubione, ["glm-5.3", "deepseek-v4.1-flash"]);

    loaded = setConfigValue(file, ["sections", 0, "title"], "Moje modele");
    assert.equal(loaded.config.sections[0].title, "Moje modele");

    loaded = deleteConfigValue(file, ["sections", 0]);
    assert.equal(loaded.config.sections.length, 1);
    text = fs.readFileSync(file, "utf8");
    assert.ok(text.includes("// my personal config"));

    // Missing config file is created on demand.
    const fresh = path.join(dir, "fresh", "go-models.jsonc");
    loaded = setConfigValue(fresh, ["plan"], "go-plus");
    assert.equal(loaded.config.plan, "go-plus");
    assert.equal(loadConfig(fresh).config.plan, "go-plus");

    // Invalid JSONC is rejected without clobbering the file.
    const broken = path.join(dir, "broken.jsonc");
    fs.writeFileSync(broken, "{ nope");
    assert.throws(() => setConfigValue(broken, ["plan"], "go"), /not valid JSONC/);
    assert.equal(fs.readFileSync(broken, "utf8"), "{ nope");

    // Reset removes all overrides but keeps comments.
    const reset = resetConfigFile(file);
    assert.equal(reset.config.colors.palette, "traffic");
    assert.deepEqual(reset.config.lists, {});
    text = fs.readFileSync(file, "utf8");
    assert.ok(text.includes("// my personal config"));
    assert.equal(parseJsonc(text).plan, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("favoritesList config and toggleModelInList", () => {
  assert.equal(normalizeConfig({}).config.favoritesList, "favorites");
  const custom = normalizeConfig({ favoritesList: "ulubione" });
  assert.deepEqual(custom.warnings, []);
  assert.equal(custom.config.favoritesList, "ulubione");
  const builtin = normalizeConfig({ favoritesList: "all" });
  assert.equal(builtin.config.favoritesList, "favorites");
  assert.ok(builtin.warnings.some((w) => w.includes("built-in list")));
  const invalid = normalizeConfig({ favoritesList: 42 });
  assert.equal(invalid.config.favoritesList, "favorites");
  assert.ok(invalid.warnings.some((w) => w.includes("favoritesList")));

  assert.deepEqual(toggleModelInList(undefined, "glm-5.3"), ["glm-5.3"]);
  assert.deepEqual(toggleModelInList([], "glm-5.3"), ["glm-5.3"]);
  assert.deepEqual(toggleModelInList(["glm-5.3"], "glm-5.3"), []);
  assert.deepEqual(toggleModelInList(["glm-5.3", "gpt-6-luna"], "hy4-flash"), ["glm-5.3", "gpt-6-luna", "hy4-flash"]);
  assert.deepEqual(toggleModelInList(["glm-5.3", "gpt-6-luna"], "glm-5.3"), ["gpt-6-luna"]);
});

test("buildInsights formats changes, new models, summary and details", () => {
  const cfg = baseConfig({ baseline: "deepseek-v4.1-flash" });
  const first = applyFetch({ state: initialState(), models: models(), config: cfg, now: NOW });
  const raw2 = JSON.parse(JSON.stringify(RAW_MODELS));
  raw2.find((m) => m.id === "glm-5.3").go.monthly_usage.go = 15;
  raw2.find((m) => m.id === "gpt-6-luna").cost.text.input.price = 0.2;
  raw2.push(rawModel({ id: "fresh-model", name: "Fresh Model" }));
  const second = applyFetch({
    state: first.state,
    models: normalizeApiModels({ data: raw2.filter((m) => m.id !== "beam-contributor") }),
    config: cfg,
    now: NOW + 60000,
  });
  assert.ok(second.entries.length >= 4);

  const insights = buildInsights({
    state: second.state,
    config: cfg,
    activeModel: { providerID: "opencode-go", modelID: "deepseek-v4.1-flash" },
    now: NOW + 120000,
    rangeDays: 7,
  });

  assert.equal(insights.changes.length, second.entries.length);
  const limit = insights.changes.find((c) => c.kind === "limit" && c.id === "glm-5.3");
  assert.equal(limit.kindLabel, "LIMIT");
  assert.equal(limit.detail, "go: $200 → $15");
  assert.equal(limit.arrow, "↓");
  assert.equal(limit.tone, "bad");
  assert.equal(limit.modelName, "GLM-5.3");

  const price = insights.changes.find((c) => c.kind === "price" && c.id === "gpt-6-luna");
  assert.equal(price.kindLabel, "PRICE");
  assert.equal(price.detail, "input: $0.1 → $0.2");
  assert.equal(price.arrow, "↑");
  assert.equal(price.tone, "bad");

  const added = insights.changes.find((c) => c.kind === "added");
  assert.equal(added.kindLabel, "NEW");
  assert.equal(added.arrow, "✦");
  assert.equal(added.tone, "good");
  const removed = insights.changes.find((c) => c.kind === "removed");
  assert.equal(removed.kindLabel, "REMOVED");
  assert.equal(removed.arrow, "×");

  assert.deepEqual(
    insights.newModels.map((m) => m.id).sort(),
    ["deepseek-v4.1-flash", "subq-savant-1.4", "subq-savant-1.5"]
  );
  const deepseekNew = insights.newModels.find((m) => m.id === "deepseek-v4.1-flash");
  assert.equal(deepseekNew.firstSeen, new Date(NOW).toISOString());
  assert.equal(deepseekNew.limitText, "$100");

  const s = insights.summary;
  assert.equal(s.plan, "go");
  assert.equal(s.baseline, "deepseek-v4.1-flash");
  assert.equal(s.baselineId, "deepseek-v4.1-flash");
  assert.equal(s.visibleCount, 7);
  assert.equal(s.noLimitCount, 0);
  assert.equal(s.newCount, 3);
  assert.equal(s.catalogCount, 8);
  assert.equal(s.typeCounts.chat, 7);
  assert.equal(s.typeCounts.embedding, 1);
  assert.equal(s.cheapest.id, "hy4-flash");
  assert.equal(s.mostExpensive.id, "glm-5.3");
  assert.equal(s.changesInRange, second.entries.length);
  assert.equal(s.changesTotal, second.entries.length);
  assert.ok(s.historyStart);
  assert.ok(s.historyEnd);

  assert.equal(insights.details.length, 7);
  assert.equal(insights.details[0].id, "hy4-flash");
  const glmDetail = insights.details.find((d) => d.id === "glm-5.3");
  assert.equal(glmDetail.limitText, "$15");
  assert.equal(glmDetail.input, 1.4);
  assert.equal(glmDetail.output, 4.4);
  assert.equal(glmDetail.burn > 0, true);
  assert.equal(glmDetail.history.length, 1);
  assert.equal(glmDetail.history[0].detail, "go: $200 → $15");
  const dsDetail = insights.details.find((d) => d.id === "deepseek-v4.1-flash");
  assert.equal(dsDetail.active, true);
  assert.equal(dsDetail.multText, "1.0x");

  const later = NOW + 100 * 86400000;
  const emptyRange = buildInsights({ state: second.state, config: cfg, now: later, rangeDays: 30 });
  assert.equal(emptyRange.changes.length, 0);
  assert.equal(emptyRange.summary.changesTotal, second.entries.length);
  assert.equal(emptyRange.newModels.length, 0);
  const allRange = buildInsights({ state: second.state, config: cfg, now: later, rangeDays: 0 });
  assert.equal(allRange.changes.length, second.entries.length);
});

test("pricing config supports legacy outputWeight and validates pricing fields", () => {
  const legacy = normalizeConfig({ outputWeight: 0.5 });
  assert.deepEqual(legacy.warnings, []);
  assert.equal(legacy.config.outputWeight, undefined);
  assert.equal(legacy.config.pricing.outputWeight, 0.5);

  const both = normalizeConfig({ outputWeight: 0.5, pricing: { outputWeight: 0.7 } });
  assert.equal(both.config.pricing.outputWeight, 0.7);

  const priced = normalizeConfig({
    pricing: {
      inputWeight: 2,
      outputWeight: 0.6,
      cacheReadWeight: 5,
      cacheWriteWeight: 1,
      cacheWriteTtl: "30m",
      peak: "average",
      contextTokens: 300000,
    },
  });
  assert.deepEqual(priced.warnings, []);
  assert.deepEqual(priced.config.pricing, {
    inputWeight: 2,
    outputWeight: 0.6,
    cacheReadWeight: 5,
    cacheWriteWeight: 1,
    cacheWriteTtl: "30m",
    peak: "average",
    contextTokens: 300000,
  });
});

test("peak multipliers support current and weekly average modes", () => {
  const peakRule = {
    when: {
      utc_days: { in: ["mon", "tue", "wed", "thu", "fri"] },
      any: [
        { all: [{ utc_hours: { gte: "01:00" } }, { utc_hours: { lt: "04:00" } }] },
        { all: [{ utc_hours: { gte: "06:00" } }, { utc_hours: { lt: "10:00" } }] },
      ],
    },
    factor: 2,
  };
  const peakRaw = rawModel({ id: "peak-model", input: 0.15, output: 0.6, limit: 100 });
  peakRaw.cost.multipliers = [peakRule];
  const flatRaw = rawModel({ id: "flat-model", input: 0.15, output: 0.6, limit: 100 });
  const list = normalizeApiModels({ data: [peakRaw, flatRaw] });

  const mondayPeak = Date.parse("2026-12-28T02:00:00Z");
  const mondayOff = Date.parse("2026-12-28T05:00:00Z");
  const mondaySecondPeak = Date.parse("2026-12-28T07:00:00Z");
  const sunday = Date.parse("2026-12-27T02:00:00Z");

  const currentCfg = baseConfig({ baseline: "peak-model", pricing: { peak: "current" } });
  const atPeak = Object.fromEntries(
    finalizeViews(computeMetrics(list, currentCfg, mondayPeak), currentCfg, { now: mondayPeak }).map((v) => [v.id, v])
  );
  assert.equal(atPeak["peak-model"].pricingInfo.peakFactor, 2);
  assert.equal(atPeak["peak-model"].peakActive, true);
  assert.equal(atPeak["peak-model"].multText, "1.0x");
  assert.equal(atPeak["flat-model"].multText, "0.5x");
  assert.ok(Math.abs(atPeak["peak-model"].blended - 0.66) < 1e-9);

  const atOffPeak = Object.fromEntries(
    finalizeViews(computeMetrics(list, currentCfg, mondayOff), currentCfg, { now: mondayOff }).map((v) => [v.id, v])
  );
  assert.equal(atOffPeak["peak-model"].pricingInfo.peakFactor, 1);
  assert.equal(atOffPeak["peak-model"].peakActive, false);
  assert.equal(atOffPeak["flat-model"].multText, "1.0x");

  const secondPeak = computeMetrics(list, currentCfg, mondaySecondPeak).views[0];
  assert.equal(secondPeak.pricingInfo.peakFactor, 2);
  const notPeakAtTen = computeMetrics(list, currentCfg, Date.parse("2026-12-28T10:00:00Z")).views[0];
  assert.equal(notPeakAtTen.pricingInfo.peakFactor, 1);
  assert.equal(computeMetrics(list, currentCfg, sunday).views[0].pricingInfo.peakFactor, 1);

  const averageCfg = baseConfig({ baseline: "peak-model", pricing: { peak: "average" } });
  const avgView = finalizeViews(computeMetrics(list, averageCfg, mondayPeak), averageCfg, { now: mondayPeak })[0];
  assert.ok(Math.abs(avgView.pricingInfo.peakFactor - (1 + 35 / 168)) < 1e-6);
  assert.equal(avgView.peakActive, true);

  const offCfg = baseConfig({ baseline: "peak-model", pricing: { peak: "off" } });
  const offView = computeMetrics(list, offCfg, mondayPeak).views[0];
  assert.equal(offView.pricingInfo.peakFactor, 1);
  assert.equal(offView.peakActive, false);
});

test("cache weights, TTL and context tier overrides", () => {
  const raw = rawModel({ id: "tiered", input: 0.1, output: 0.5, limit: 10 });
  raw.cost.text.input.cache = { read: 0.02, write: { "30m": 0.15, "12h": 0.3 } };
  raw.cost.text.input.overrides = [
    { when: { context: { gt: 100000 } }, price: 0.2, cache: { read: 0.04, write: { "30m": 0.25, "12h": 0.4 } } },
  ];
  raw.cost.text.output.overrides = [{ when: { context: { gt: 100000 } }, price: 0.8 }];
  const list = normalizeApiModels({ data: [raw] });

  const base = baseConfig();
  const baseView = computeMetrics(list, base).views[0];
  assert.equal(baseView.blended, 0.1 + 0.3 * 0.5);
  assert.equal(baseView.pricingInfo.contextTier, null);
  assert.equal(baseView.pricingInfo.effective.cacheWrite, 0.15);

  const cacheCfg = baseConfig({
    pricing: { cacheReadWeight: 2, cacheWriteWeight: 1, cacheWriteTtl: "min" },
  });
  const cacheView = computeMetrics(list, cacheCfg).views[0];
  assert.equal(cacheView.blended, 0.1 + 0.15 + 2 * 0.02 + 0.15);
  assert.equal(cacheView.pricingInfo.effective.cacheWrite, 0.15);

  const ttlCfg = baseConfig({ pricing: { cacheReadWeight: 2, cacheWriteWeight: 1, cacheWriteTtl: "12h" } });
  assert.equal(computeMetrics(list, ttlCfg).views[0].blended, 0.1 + 0.15 + 2 * 0.02 + 0.3);

  const tierCfg = baseConfig({
    pricing: { cacheReadWeight: 2, cacheWriteWeight: 1, cacheWriteTtl: "min", contextTokens: 200000 },
  });
  const tierView = computeMetrics(list, tierCfg).views[0];
  assert.equal(tierView.pricingInfo.contextTier, "input+output");
  assert.equal(tierView.pricingInfo.effective.input, 0.2);
  assert.equal(tierView.pricingInfo.effective.output, 0.8);
  assert.equal(tierView.pricingInfo.effective.cacheRead, 0.04);
  assert.equal(tierView.pricingInfo.effective.cacheWrite, 0.25);
  assert.equal(tierView.blended, 0.2 + 0.3 * 0.8 + 2 * 0.04 + 1 * 0.25);

  const belowTier = baseConfig({ pricing: { contextTokens: 50000 } });
  const belowView = computeMetrics(list, belowTier).views[0];
  assert.equal(belowView.pricingInfo.contextTier, null);
  assert.equal(belowView.blended, 0.1 + 0.3 * 0.5);

  const missingCacheRaw = rawModel({ id: "no-cache", input: 0.1, output: 0.5, limit: 10 });
  delete missingCacheRaw.cost.text.input.cache;
  const missingList = normalizeApiModels({ data: [missingCacheRaw] });
  const fallbackCfg = baseConfig({ pricing: { cacheReadWeight: 2, cacheWriteWeight: 1 } });
  const fallbackView = computeMetrics(missingList, fallbackCfg).views[0];
  assert.equal(fallbackView.pricingInfo.cacheReadFallback, true);
  assert.equal(fallbackView.pricingInfo.cacheWriteFallback, true);
  assert.equal(fallbackView.blended, 0.1 + 0.15 + 2 * 0.1 + 1 * 0.1);
});

test("peak icon replaces active marker at peak and respects activePeak modes", () => {
  const peakRaw = rawModel({ id: "peak-model", input: 0.15, output: 0.6, limit: 100 });
  peakRaw.cost.multipliers = [
    {
      when: { utc_days: { in: ["mon"] }, utc_hours: { gte: "01:00", lt: "04:00" } },
      factor: 2,
    },
  ];
  const flatRaw = rawModel({ id: "flat-model", input: 0.15, output: 0.6, limit: 100 });
  const modelsList = normalizeApiModels({ data: [peakRaw, flatRaw] });
  const state = applyFetch({ state: initialState(), models: modelsList, config: baseConfig(), now: NOW }).state;
  const peakTime = Date.parse("2026-12-28T02:00:00Z");
  const offPeak = Date.parse("2026-12-28T05:00:00Z");

  const makeCfg = (icons = {}, pricing = {}) =>
    baseConfig({
      showTypes: ["chat"],
      new: { withinDays: 0 },
      baseline: "peak-model",
      sections: [{ list: "all", title: "All" }],
      pricing: { peak: "current", ...pricing },
      icons,
    });

  const replaceCfg = makeCfg();
  let built = buildSections({ state, config: replaceCfg, activeModel: { providerID: "opencode-go", modelID: "peak-model" }, now: peakTime });
  let peakRow = built.sections[0].rows.find((r) => r.id === "peak-model");
  let flatRow = built.sections[0].rows.find((r) => r.id === "flat-model");
  assert.deepEqual(peakRow.icons.map((i) => [i.key, i.glyph]), [["peak", "↯"]]);
  assert.equal(peakRow.icons[0].colorKey, "warn");
  assert.deepEqual(flatRow.icons, []);
  assert.equal(peakRow.peakActive, true);

  built = buildSections({ state, config: replaceCfg, activeModel: { providerID: "opencode-go", modelID: "peak-model" }, now: offPeak });
  peakRow = built.sections[0].rows.find((r) => r.id === "peak-model");
  assert.deepEqual(peakRow.icons.map((i) => [i.key, i.glyph]), [["active", "●"]]);
  assert.equal(peakRow.peakActive, false);

  // Non-active peak model gets the peak glyph through normal priority.
  built = buildSections({ state, config: replaceCfg, activeModel: { providerID: "opencode-go", modelID: "flat-model" }, now: peakTime });
  peakRow = built.sections[0].rows.find((r) => r.id === "peak-model");
  assert.deepEqual(peakRow.icons.map((i) => [i.key, i.glyph]), [["peak", "↯"]]);

  const extraCfg = makeCfg({ activePeak: "extra", glyphs: { peak: "⚡" } });
  built = buildSections({ state, config: extraCfg, activeModel: { providerID: "opencode-go", modelID: "peak-model" }, now: peakTime });
  peakRow = built.sections[0].rows.find((r) => r.id === "peak-model");
  assert.deepEqual(peakRow.icons.map((i) => [i.key, i.glyph]), [
    ["active", "●"],
    ["peak", "⚡"],
  ]);
  assert.equal(built.sections[0].iconSlots, 2);

  const offCfg = makeCfg({ activePeak: "off" });
  built = buildSections({ state, config: offCfg, activeModel: { providerID: "opencode-go", modelID: "peak-model" }, now: peakTime });
  peakRow = built.sections[0].rows.find((r) => r.id === "peak-model");
  // With activePeak off, normal priority still has peak after active: active wins in single mode.
  assert.deepEqual(peakRow.icons.map((i) => [i.key, i.glyph]), [["active", "●"]]);
});

test("changed sections keep change direction on active peak rows", () => {
  const peakRaw = rawModel({ id: "peak-model", limit: 100 });
  peakRaw.cost.multipliers = [
    { when: { utc_days: { in: ["mon"] }, utc_hours: { gte: "01:00", lt: "04:00" } }, factor: 2 },
  ];
  const modelsList = normalizeApiModels({ data: [peakRaw] });
  const cfg = baseConfig({
    baseline: "peak-model",
    new: { withinDays: 0 },
    pricing: { peak: "current" },
    sections: [
      { list: "active", title: "Active" },
      { list: "changed-limit", title: "Limit changed" },
    ],
  });
  const first = applyFetch({ state: initialState(), models: modelsList, config: cfg, now: NOW });
  const changed = JSON.parse(JSON.stringify(peakRaw));
  changed.go.monthly_usage.go = 50;
  const second = applyFetch({
    state: first.state,
    models: normalizeApiModels({ data: [changed] }),
    config: cfg,
    now: NOW + 60000,
  });
  const peakTime = Date.parse("2026-12-28T02:00:00Z");
  const activeModel = { providerID: "opencode-go", modelID: "peak-model" };
  const built = buildSections({ state: second.state, config: cfg, activeModel, now: peakTime });
  const activeSection = built.sections.find((s) => s.list === "active");
  const limitSection = built.sections.find((s) => s.list === "changed-limit");
  // The Active section still highlights the active model in peak.
  assert.deepEqual(activeSection.rows[0].icons.map((i) => [i.key, i.glyph]), [["peak", "↯"]]);
  // The changed section shows the direction even when the active row is in peak.
  assert.deepEqual(limitSection.rows[0].icons.map((i) => [i.key, i.glyph]), [["changed", "↓"]]);
  assert.equal(limitSection.rows[0].limitChangeText, "$100 » $50");
  assert.equal(activeSection.rows[0].limitChangeText, null);
});

test("burn sorting puts free models first and unknown prices last", () => {
  const cfg = baseConfig({
    baseline: "deepseek-v4.1-flash",
    sections: [{ list: "all", title: "All" }],
  });
  const list = models();
  const unknown = normalizeModel(rawModel({ id: "zz-unknown-price", input: 0.1, output: 0.2, limit: 50, extra: { cost: {} } }));
  const state = applyFetch({ state: initialState(), models: [...list, unknown], config: cfg, now: NOW }).state;
  const built = buildSections({ state, config: cfg, now: NOW });
  const rows = built.sections[0].rows;
  assert.equal(rows[0].id, "beam-contributor");
  assert.equal(rows[0].multText, "0.0x");
  assert.equal(rows[rows.length - 1].id, "zz-unknown-price");
  assert.equal(rows[rows.length - 1].multText, "?");

  const insights = buildInsights({ state, config: cfg, now: NOW });
  assert.equal(insights.details[0].id, "beam-contributor");
  assert.equal(insights.details[insights.details.length - 1].id, "zz-unknown-price");
});

test("section keys stay stable when sections are reordered", () => {
  const firstCfg = baseConfig({
    sections: [
      { list: "new", title: "New" },
      { list: "all", title: "All" },
    ],
  });
  const secondCfg = baseConfig({
    sections: [
      { list: "all", title: "All" },
      { list: "new", title: "New" },
    ],
  });
  const state = applyFetch({ state: initialState(), models: models(), config: firstCfg, now: NOW }).state;
  const first = buildSections({ state, config: firstCfg, now: NOW });
  const second = buildSections({ state, config: secondCfg, now: NOW });
  const keyByList = (built) => Object.fromEntries(built.sections.map((section) => [section.list, section.key]));
  assert.deepEqual(keyByList(first), keyByList(second));
  assert.equal(first.sections[0].key, "new::New");
});

test("small prices keep precision and invalid colors are rejected", () => {
  assert.equal(formatPriceValue(0.0001), "$0.0001");
  assert.equal(formatPriceValue(0.000001), "$0.000001");
  assert.equal(formatPriceValue(0.003), "$0.003");
  assert.equal(formatPriceValue(1.5), "$1.5");
  assert.equal(isValidColorString("#abc"), true);
  assert.equal(isValidColorString("#a1b2c3"), true);
  assert.equal(isValidColorString("accent"), true);
  assert.equal(isValidColorString("nope"), false);
  assert.equal(isValidColorString("#abcd"), false);

  const bad = normalizeConfig({
    colors: { good: "nope", paletteStops: ["#fff", "notacolor"] },
  });
  assert.equal(bad.config.colors.good, "success");
  assert.deepEqual(bad.config.colors.paletteStops, []);
  assert.ok(bad.warnings.some((w) => w.includes("colors.good")));
  assert.ok(bad.warnings.some((w) => w.includes("paletteStops entry")));
});

test("loadConfig warns when the root is not an object", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "go-models-root-"));
  try {
    const file = path.join(dir, "go-models.jsonc");
    fs.writeFileSync(file, "[1, 2, 3]\n");
    const loaded = loadConfig(file);
    assert.equal(loaded.config.plan, "go");
    assert.ok(loaded.warnings.some((w) => w.includes("root must be a JSON object")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("DEFAULT_CONFIG is stable for fresh installs", () => {
  assert.equal(DEFAULT_CONFIG.baseline, "min");
  assert.equal(DEFAULT_CONFIG.plan, "go");
  assert.equal(DEFAULT_CONFIG.favoritesList, "favorites");
  assert.deepEqual(DEFAULT_CONFIG.columns, ["mult", "name", "limit"]);
  assert.deepEqual(DEFAULT_CONFIG.name, { maxChars: 24, truncate: "smart", activeBold: true });
  assert.equal(DEFAULT_CONFIG.icons.mode, "single");
  assert.equal(DEFAULT_CONFIG.icons.activePeak, "replace");
  assert.deepEqual(DEFAULT_CONFIG.icons.priority, ["missing", "active", "new", "changed", "peak", "no-limit"]);
  assert.equal(DEFAULT_CONFIG.icons.glyphs.active, "●");
  assert.equal(DEFAULT_CONFIG.icons.glyphs.peak, "↯");
  assert.deepEqual(DEFAULT_CONFIG.pricing, {
    inputWeight: 1,
    outputWeight: 0.3,
    cacheReadWeight: 0,
    cacheWriteWeight: 0,
    cacheWriteTtl: "min",
    peak: "off",
    contextTokens: null,
  });
  assert.equal(DEFAULT_CONFIG.colors.heading, "muted");
  assert.equal(DEFAULT_CONFIG.colors.name, "text");
  assert.equal(DEFAULT_CONFIG.colors.active, "accent");
  assert.equal(DEFAULT_CONFIG.colors.detail, "muted");
  assert.equal(DEFAULT_CONFIG.colors.palette, "traffic");
  assert.equal(DEFAULT_CONFIG.colors.paletteScale, "log");
  assert.equal(DEFAULT_CONFIG.colors.paletteMin, 0.5);
  assert.equal(DEFAULT_CONFIG.colors.paletteMax, 50);
  assert.deepEqual(DEFAULT_CONFIG.colors.paletteStops, []);
});
