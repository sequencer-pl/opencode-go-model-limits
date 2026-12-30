/** @jsxImportSource @opentui/solid */
import type { RGBA } from "@opentui/core";
import { Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import {
  buildInsights,
  buildSections,
  BUILTIN_LISTS,
  BUILTIN_TITLES,
  clipText,
  deleteConfigValue,
  fetchGoModels,
  applyFetch,
  formatChangeValue,
  formatClock,
  formatDateTime,
  formatLimit,
  formatPriceValue,
  isValidColorString,
  loadConfig,
  loadState,
  parseCommandInput,
  readStoreValue,
  resetConfigFile,
  resolveConfigPath,
  resolveStatePath,
  saveState,
  setConfigValue,
  toggleModelInList,
  VALID_COLUMNS,
  VALID_ACTIVE_PEAK_MODES,
  VALID_ICON_MODES,
  ICON_KEYS,
  VALID_NAME_TRUNCATE,
  VALID_PALETTE_SCALES,
  VALID_PALETTES,
  VALID_PEAK_MODES,
  VALID_PLANS,
  VALID_SORTS,
} from "./core.js";
import type { TuiV2Context } from "./v2-types.js";

type ColorInput = string | RGBA;

type Palette = {
  text: ColorInput;
  muted: ColorInput;
  faint: ColorInput;
  accent: ColorInput;
  heading: ColorInput;
  name: ColorInput;
  active: ColorInput;
  detail: ColorInput;
  good: ColorInput;
  warn: ColorInput;
  bad: ColorInput;
};

type UiStore = {
  visible: boolean;
  panelCollapsed: boolean;
  collapsed: Record<string, boolean>;
};

const DEFAULT_UI_STORE: UiStore = { visible: true, panelCollapsed: false, collapsed: {} };

function isRgba(value: unknown): value is RGBA {
  if (!value || typeof value !== "object") return false;
  const v = value as any;
  if (typeof v.toInts === "function") return true;
  return ArrayBuffer.isView(v.buffer) && typeof v.buffer[0] === "number";
}

function resolveColor(value: unknown): ColorInput {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  if (isRgba(value)) return value;
  const v = value as any;
  if (Object.prototype.hasOwnProperty.call(v, "base")) {
    const base = resolveColor(v.base);
    if (base) return base;
  }
  for (const key of Object.keys(v)) {
    const resolved = resolveColor(v[key]);
    if (resolved) return resolved;
  }
  return "";
}

function namedColor(name: string, theme: Record<string, any>, fallback: ColorInput): ColorInput {
  const text = theme?.text ?? {};
  const feedback = text?.feedback ?? {};
  const base = resolveColor(text?.base);
  const muted = resolveColor(text?.muted);
  const accent = resolveColor(theme?.action?.primary) || base;
  const success = resolveColor(feedback?.success);
  const warning = resolveColor(feedback?.warning);
  const error = resolveColor(feedback?.error);
  const map: Record<string, ColorInput> = {
    text: base || "",
    muted: muted || "",
    faint: resolveColor(text?.faint) || "",
    accent: accent || "",
    success: success || "",
    warning: warning || "",
    error: error || "",
    good: success || "",
    bad: error || "",
  };
  if (name.startsWith("#")) return name;
  return map[name] ?? fallback;
}

function makePalette(
  theme: Record<string, any>,
  colors: {
    heading?: string;
    name?: string;
    active?: string;
    detail?: string;
    faint?: string;
    good: string;
    warning: string;
    bad: string;
  }
): Palette {
  const text = theme?.text ?? {};
  const feedback = text?.feedback ?? {};
  const baseText = resolveColor(text?.base);
  const muted = resolveColor(text?.muted);
  const faint = resolveColor(text?.faint);
  const accent = resolveColor(theme?.action?.primary) || baseText;
  const success = resolveColor(feedback?.success);
  const warning = resolveColor(feedback?.warning);
  const error = resolveColor(feedback?.error);
  return {
    text: baseText || "",
    muted: muted || "",
    faint: faint || "",
    accent: accent || "",
    heading: namedColor(colors?.heading ?? "muted", theme, muted || ""),
    name: namedColor(colors?.name ?? "text", theme, baseText || ""),
    active: namedColor(colors?.active ?? "accent", theme, accent || ""),
    detail: namedColor(colors?.detail ?? "muted", theme, muted || ""),
    good: namedColor(colors?.good ?? "success", theme, success || ""),
    warn: namedColor(colors?.warning ?? "warning", theme, warning || ""),
    bad: namedColor(colors?.bad ?? "error", theme, error || ""),
  };
}

function classColor(palette: Palette, colorClass: string): ColorInput {
  if (colorClass === "good") return palette.good;
  if (colorClass === "warning") return palette.warn;
  if (colorClass === "bad") return palette.bad;
  return palette.muted;
}

function specColor(palette: Palette, spec: any): ColorInput {
  if (!spec || typeof spec !== "object") return palette.muted;
  if (spec.kind === "role") return classColor(palette, spec.value);
  const value = String(spec.value ?? "");
  if (value.startsWith("#")) return value;
  const map: Record<string, ColorInput> = {
    text: palette.text,
    muted: palette.muted,
    faint: palette.faint,
    accent: palette.accent,
    success: palette.good,
    warning: palette.warn,
    error: palette.bad,
    good: palette.good,
    bad: palette.bad,
  };
  return map[value.toLowerCase()] ?? value;
}

function iconColor(palette: Palette, colorKey: string): ColorInput {
  if (colorKey === "active") return palette.active;
  if (colorKey === "accent") return palette.accent;
  if (colorKey === "good") return palette.good;
  if (colorKey === "bad") return palette.bad;
  if (colorKey === "warn") return palette.warn;
  if (colorKey === "faint") return palette.faint;
  return palette.muted;
}

function rightColumns(row: any, columns: string[]): string {
  const values: string[] = [];
  for (const col of columns) {
    if (col === "limit") values.push(row.limitChangeText ?? row.limitText);
    else if (col === "price") values.push(row.priceText);
    else if (col === "context") values.push(row.contextText);
  }
  return values.join(" · ");
}

function renderRow(
  row: any,
  columns: string[],
  palette: Palette,
  iconSlots: number,
  iconOptions: { slotWidth: number; gap: string; activeBold: boolean }
) {
  const showMult = columns.includes("mult");
  const multColor = specColor(palette, row.colorSpec);
  const activeHighlight = row.highlightActive ?? row.active;
  const nameColor = activeHighlight ? palette.active : row.missing ? palette.warn : palette.name;
  const right = rightColumns(row, columns);
  const slots = [...Array(Math.max(1, iconSlots)).keys()];

  return (
    <box flexDirection="row" justifyContent="space-between">
      <box flexDirection="row">
        {slots.map((slot) => {
          const icon = row.icons?.[slot];
          if (!icon) {
            return (
              <text fg={palette.faint} wrapMode="none">
                {" ".repeat(iconOptions.slotWidth)}
              </text>
            );
          }
          return (
            <text fg={iconColor(palette, icon.colorKey)} wrapMode="none">
              {`${icon.glyph}${iconOptions.gap}`.padEnd(iconOptions.slotWidth, " ")}
            </text>
          );
        })}
        <Show when={showMult}>
          <text fg={multColor} wrapMode="none">
            {`${row.multText} `.padEnd(5, " ")}
          </text>
        </Show>
        <Show
          when={activeHighlight && iconOptions.activeBold}
          fallback={
            <text fg={nameColor} wrapMode="none">
              {row.name}
            </text>
          }
        >
          <text fg={nameColor} wrapMode="none">
            <b>{row.name}</b>
          </text>
        </Show>
      </box>
      <Show when={right.length > 0}>
        <text fg={row.colorClass === "muted" ? palette.faint : palette.detail} wrapMode="none">
          {` ${right}`}
        </text>
      </Show>
    </box>
  );
}

function changeArrow(direction: string, glyphs?: Record<string, string>): string {
  const symbols = {
    up: glyphs?.up ?? "↑",
    down: glyphs?.down ?? "↓",
    changed: glyphs?.changed ?? "~",
  };
  if (direction === "up") return symbols.up;
  if (direction === "down") return symbols.down;
  return symbols.changed;
}

function changeLine(entry: any, glyphs?: Record<string, string>): string {
  const arrow = changeArrow(entry.direction, glyphs);
  if (entry.kind === "limit") {
    return `${entry.id} · ${entry.field} ${formatChangeValue(entry.field, entry.old)} → ${formatChangeValue(
      entry.field,
      entry.new
    )} ${arrow}`;
  }
  if (entry.field === "cacheWrite" || entry.field === "inputOverrides" || entry.field === "outputOverrides" || entry.field === "multipliers") {
    return `${entry.id} · ${entry.field} changed ${arrow}`;
  }
  return `${entry.id} · ${entry.field} ${formatChangeValue(entry.field, entry.old)} → ${formatChangeValue(
    entry.field,
    entry.new
  )} ${arrow}`;
}

function Sidebar(props: {
  context: TuiV2Context;
  config: () => any;
  state: () => any;
  loading: () => boolean;
  error: () => string | null;
  warnings: () => string[];
  store: () => UiStore;
  update: (mutation: (draft: UiStore) => void) => unknown;
  expanded: () => Record<string, boolean>;
  updateExpanded: (mutation: (draft: Record<string, boolean>) => void) => unknown;
}) {
  const palette = () => makePalette(props.context.theme, props.config().colors);
  const iconGap = () => props.config().icons?.gap ?? " ";
  const maxGlyphChars = () =>
    Math.max(1, ...Object.values(props.config().icons?.glyphs ?? {}).map((g: any) => Array.from(String(g)).length));
  const iconOptions = () => ({
    gap: iconGap(),
    slotWidth: maxGlyphChars() + iconGap().length,
    activeBold: props.config().name?.activeBold !== false,
  });
  const [clockTick, setClockTick] = createSignal(0);
  const clockTimer = setInterval(() => setClockTick((value) => value + 1), 60000);
  onCleanup(() => clearInterval(clockTimer));
  const sections = createMemo(() => {
    clockTick();
    return buildSections({
      state: props.state(),
      config: props.config(),
      activeModel: props.context.ui.model.current(),
      now: Date.now(),
    });
  });

  const panelCollapsed = () => props.store().panelCollapsed === true;

  const togglePanel = () => {
    const next = !panelCollapsed();
    props.update((draft) => {
      draft.panelCollapsed = next;
    });
  };

  const isSectionCollapsed = (section: any) => {
    const stored = props.store().collapsed?.[section.key];
    return stored === undefined ? section.collapsed === true : stored === true;
  };

  const toggleSection = (section: any) => {
    const next = !isSectionCollapsed(section);
    props.update((draft) => {
      draft.collapsed = { ...(draft.collapsed ?? {}), [section.key]: next };
    });
  };

  const isSectionExpanded = (section: any) => {
    if (!section.expandable || section.hiddenCount <= 0) return false;
    return props.expanded()[section.key] === true;
  };

  const toggleExpanded = (section: any) => {
    const next = !isSectionExpanded(section);
    props.updateExpanded((draft) => {
      draft[section.key] = next;
    });
  };

  const displayRows = (section: any) => {
    if (!isSectionExpanded(section)) return section.rows;
    return [...section.rows, ...(section.hiddenRows ?? [])];
  };

  const statusLabel = () => {
    const config = props.config();
    const state = props.state();
    const updated = state.lastSuccessAt ? formatClock(state.lastSuccessAt) : null;
    const suffix = props.error() ? " · !" : props.loading() ? " · …" : updated ? ` · ${updated}` : "";
    return `${config.plan}${suffix}`;
  };

  const hasModels = () => Object.keys(props.state().models ?? {}).length > 0;
  const showWarning = () => {
    if (props.error()) return props.error();
    const warnings = props.warnings();
    return warnings.length > 0 ? warnings[0] : null;
  };

  return (
    <box gap={0}>
      <box flexDirection="row" justifyContent="space-between" onMouseDown={togglePanel}>
        <text fg={palette().text} wrapMode="none">
          <b>
            {panelCollapsed() ? "▶" : "▼"} Go Models
          </b>
        </text>
        <text fg={props.error() ? palette().warn : palette().faint} wrapMode="none">
          {` ${statusLabel()}`}
        </text>
      </box>

      <Show when={showWarning() && !panelCollapsed()}>
        <text fg={palette().warn} wrapMode="none">
          {`⚠ ${clipText(showWarning(), 44)}`}
        </text>
      </Show>

      <Show when={!panelCollapsed()}>
        <Show
          when={hasModels()}
          fallback={
            <text fg={palette().detail} wrapMode="none">
              {props.loading() ? "  Loading models…" : "  No model data yet"}
            </text>
          }
        >
          <Show
            when={sections().sections.length > 0}
            fallback={
              <text fg={palette().detail} wrapMode="none">
                {props.config().sections.length === 0 ? "  No sections configured" : "  No models in current sections"}
              </text>
            }
          >
            {sections().sections.map((section, index) => (
              <box flexDirection="column" marginTop={index > 0 ? 1 : 0}>
                <box flexDirection="row" justifyContent="space-between" onMouseDown={() => toggleSection(section)}>
                  <text fg={palette().heading} wrapMode="none">
                    <b>
                      {isSectionCollapsed(section) ? "▶" : "▼"} {section.title}
                    </b>
                  </text>
                  <text fg={palette().faint} wrapMode="none">
                    {` ${section.rows.length + section.hiddenCount}`}
                  </text>
                </box>
                <Show when={!isSectionCollapsed(section)}>
                  {displayRows(section).map((row) => renderRow(row, props.config().columns, palette(), section.iconSlots, iconOptions()))}
                  <Show when={section.rows.length === 0}>
                    <text fg={palette().faint} wrapMode="none">
                      {"   (empty)"}
                    </text>
                  </Show>
                  <Show when={section.hiddenCount > 0}>
                    <Show
                      when={section.expandable}
                      fallback={
                        <text fg={palette().faint} wrapMode="none">
                          {`   … +${section.hiddenCount} more`}
                        </text>
                      }
                    >
                      <box flexDirection="row" onMouseDown={() => toggleExpanded(section)}>
                        <text fg={palette().detail} wrapMode="none">
                          {isSectionExpanded(section)
                            ? "   ▾ show fewer"
                            : `   ▸ +${section.hiddenCount} more`}
                        </text>
                      </box>
                    </Show>
                  </Show>
                </Show>
              </box>
            ))}
          </Show>
        </Show>
      </Show>
    </box>
  );
}

const INSIGHTS_PANEL_NAME = "go-model-limits.insights";

const INSIGHTS_TABS = [
  { id: "changes", label: "Changes" },
  { id: "new", label: "New" },
  { id: "summary", label: "Summary" },
  { id: "details", label: "Details" },
];

const INSIGHTS_RANGES = [
  { label: "7d", days: 7 },
  { label: "14d", days: 14 },
  { label: "30d", days: 30 },
  { label: "all", days: 0 },
];

function toneColor(palette: Palette, tone: string): ColorInput {
  if (tone === "good") return palette.good;
  if (tone === "bad") return palette.bad;
  if (tone === "warn" || tone === "warning") return palette.warn;
  if (tone === "accent") return palette.accent;
  return palette.detail;
}

function InsightsPanel(props: {
  context: TuiV2Context;
  panel: any;
  config: () => any;
  state: () => any;
  error: () => string | null;
  warnings: () => string[];
  onRefresh: () => void;
}) {
  const palette = () => makePalette(props.context.theme, props.config().colors);
  const width = () => Math.max(40, Number(props.panel?.width) || 80);
  const separator = () => "─".repeat(Math.max(10, Math.min(width() - 4, 120)));

  const [tab, setTab] = createSignal("changes");
  const [rangeIndex, setRangeIndex] = createSignal(1);
  const [detailCursor, setDetailCursor] = createSignal(0);
  const [selectedDetailId, setSelectedDetailId] = createSignal<string | null>(null);

  const range = () => INSIGHTS_RANGES[rangeIndex()] ?? INSIGHTS_RANGES[1];
  const [clockTick, setClockTick] = createSignal(0);
  const clockTimer = setInterval(() => setClockTick((value) => value + 1), 60000);
  onCleanup(() => clearInterval(clockTimer));
  const data = createMemo(() => {
    clockTick();
    return buildInsights({
      state: props.state(),
      config: props.config(),
      activeModel: props.context.ui.model.current(),
      now: Date.now(),
      rangeDays: range().days,
    });
  });
  const details = () => data().details;
  const cursorIndex = () => {
    const list = details();
    if (list.length === 0) return 0;
    return Math.min(Math.max(detailCursor(), 0), list.length - 1);
  };
  const selectedDetail = () => details().find((entry: any) => entry.id === selectedDetailId()) ?? null;
  const selectedBackground = () => props.context.theme?.background?.raised?.high;

  let scroller: any;
  const scrollId = () => {
    if (tab() !== "details") return "insights-top";
    if (selectedDetailId()) return "insights-detail-top";
    return `insights-model-${cursorIndex()}`;
  };
  createEffect(() => {
    const id = scrollId();
    scroller?.scrollChildIntoView?.(id);
  });

  const switchTab = (id: string) => {
    setTab(id);
    setSelectedDetailId(null);
  };

  const nextTab = (delta: number) => {
    const index = INSIGHTS_TABS.findIndex((item) => item.id === tab());
    const next = INSIGHTS_TABS[(index + delta + INSIGHTS_TABS.length) % INSIGHTS_TABS.length];
    switchTab(next.id);
  };

  const moveDetail = (delta: number) => {
    const list = details();
    if (list.length === 0) return;
    setDetailCursor(Math.min(list.length - 1, Math.max(0, cursorIndex() + delta)));
  };

  const moveDetailEdge = (toEnd: boolean) => {
    const list = details();
    if (list.length === 0) return;
    setDetailCursor(toEnd ? list.length - 1 : 0);
  };

  const openDetail = () => {
    if (tab() !== "details" || selectedDetailId()) return;
    const entry = details()[cursorIndex()];
    if (entry) setSelectedDetailId(entry.id);
  };

  const backDetail = () => {
    if (tab() === "details" && selectedDetailId()) setSelectedDetailId(null);
  };

  const cycleRange = () => setRangeIndex((current) => (current + 1) % INSIGHTS_RANGES.length);

  props.context.keymap.layer(() => ({
    commands: [
      { id: "go-model-limits.insights.close", title: "Close insights", bind: "escape", run: () => props.panel.close() },
      { id: "go-model-limits.insights.fullscreen", title: "Toggle fullscreen", bind: "f", run: () => props.panel.toggleFullscreen?.() },
      { id: "go-model-limits.insights.refresh", title: "Refresh catalog", bind: "r", run: () => props.onRefresh() },
      { id: "go-model-limits.insights.nextTab", title: "Next tab", bind: "tab", run: () => nextTab(1) },
      { id: "go-model-limits.insights.prevTab", title: "Previous tab", bind: "shift+tab", run: () => nextTab(-1) },
      { id: "go-model-limits.insights.nextTab.alt", title: "Next tab", bind: "]", run: () => nextTab(1) },
      { id: "go-model-limits.insights.prevTab.alt", title: "Previous tab", bind: "[", run: () => nextTab(-1) },
      ...INSIGHTS_TABS.map((item, index) => ({
        id: `go-model-limits.insights.tab.${item.id}`,
        title: `Tab ${item.label}`,
        bind: String(index + 1),
        run: () => switchTab(item.id),
      })),
      { id: "go-model-limits.insights.range", title: "Cycle changes range", bind: "t", run: cycleRange },
      { id: "go-model-limits.insights.up", title: "Previous model", bind: "up", run: () => moveDetail(-1) },
      { id: "go-model-limits.insights.up.k", title: "Previous model", bind: "k", run: () => moveDetail(-1) },
      { id: "go-model-limits.insights.down", title: "Next model", bind: "down", run: () => moveDetail(1) },
      { id: "go-model-limits.insights.down.j", title: "Next model", bind: "j", run: () => moveDetail(1) },
      { id: "go-model-limits.insights.pageup", title: "Page up", bind: "pageup", run: () => moveDetail(-10) },
      { id: "go-model-limits.insights.pagedown", title: "Page down", bind: "pagedown", run: () => moveDetail(10) },
      { id: "go-model-limits.insights.home", title: "First model", bind: "home", run: () => moveDetailEdge(false) },
      { id: "go-model-limits.insights.end", title: "Last model", bind: "end", run: () => moveDetailEdge(true) },
      { id: "go-model-limits.insights.detail.open", title: "Open model details", bind: "return", run: openDetail },
      { id: "go-model-limits.insights.detail.back", title: "Back to models", bind: "backspace", run: backDetail },
      { id: "go-model-limits.insights.detail.back.left", title: "Back to models", bind: "left", run: backDetail },
    ],
  }));

  const kv = (label: string, value: string, color?: ColorInput) => (
    <box flexDirection="row">
      <text fg={palette().detail} wrapMode="none">
        {`  ${label.padEnd(18)}`}
      </text>
      <text fg={color ?? palette().name} wrapMode="none">
        {clipText(value, Math.max(20, width() - 25))}
      </text>
    </box>
  );

  const monthlyLimitsText = (usage: any) => {
    if (!usage) return "no allowance";
    const parts: string[] = [];
    if (usage["go"] !== null && usage["go"] !== undefined) parts.push(`go ${formatLimit(usage["go"])}`);
    if (usage["go-plus"] !== null && usage["go-plus"] !== undefined) parts.push(`go-plus ${formatLimit(usage["go-plus"])}`);
    if (usage["go-teams"] !== null && usage["go-teams"] !== undefined) parts.push(`go-teams ${formatLimit(usage["go-teams"])}`);
    return parts.join(" · ") || "no allowance";
  };

  const formulaText = (weights: any) => {
    if (!weights) return "—";
    const parts = [`in×${weights.input}`, `out×${weights.output}`];
    if (weights.cacheRead) parts.push(`cacheR×${weights.cacheRead}`);
    if (weights.cacheWrite) parts.push(`cacheW×${weights.cacheWrite}`);
    return parts.join(" + ");
  };

  const effectiveBlendedText = (detail: any) => {
    const info = detail.pricing;
    if (!info) return formatPriceValue(detail.blended);
    const weights = info.weights;
    const prices = info.effective;
    const parts = [`${weights.input}×${formatPriceValue(prices.input)}`, `${weights.output}×${formatPriceValue(prices.output)}`];
    if (weights.cacheRead > 0) {
      parts.push(`${weights.cacheRead}×${formatPriceValue(prices.cacheRead ?? prices.input)}${info.cacheReadFallback ? "*" : ""}`);
    }
    if (weights.cacheWrite > 0) {
      parts.push(`${weights.cacheWrite}×${formatPriceValue(prices.cacheWrite ?? prices.input)}${info.cacheWriteFallback ? "*" : ""}`);
    }
    return `${parts.join(" + ")} = ${formatPriceValue(detail.blended)} / 1M`;
  };

  const footerKeys = () => {
    const base = "1-4 / Tab switch tabs · r refresh · f fullscreen · Esc close";
    if (tab() === "changes") return `t range · ${base}`;
    if (tab() === "details") {
      if (selectedDetail()) return `Backspace / ← back · ${base}`;
      return `↑↓ / j k select · Enter details · ${base}`;
    }
    return base;
  };

  const changeRow = (entry: any, key?: string) => (
    <box flexDirection="row">
      <text fg={palette().faint} wrapMode="none">
        {` ${entry.when}  `}
      </text>
      <text fg={toneColor(palette(), entry.tone)} wrapMode="none">
        {`${entry.arrow} `}
      </text>
      <text fg={palette().name} wrapMode="none">
        {clipText(`${entry.id}  ${entry.kindLabel}  ${entry.detail}`, Math.max(20, width() - 24))}
      </text>
    </box>
  );

  return (
    <box flexDirection="column" paddingLeft={1} paddingRight={1}>
      <scrollbox
        flexGrow={1}
        scrollY={true}
        ref={(target: any) => {
          scroller = target;
          if (target && typeof target === "object") target.focusable = false;
        }}
        verticalScrollbarOptions={{ visible: true }}
      >
        <box flexDirection="row" justifyContent="space-between">
          <text id="insights-top" fg={palette().text} wrapMode="none">
            <b>Go Models — Insights</b>
          </text>
          <text fg={palette().faint} wrapMode="none">
            {` ${props.config().plan} · baseline ${props.config().baseline}`}
          </text>
        </box>

        <box flexDirection="row">
          {INSIGHTS_TABS.map((item, index) => (
            <text
              fg={tab() === item.id ? palette().active : palette().muted}
              wrapMode="none"
              onMouseDown={() => switchTab(item.id)}
            >
              {`${tab() === item.id ? "●" : " "} ${index + 1} ${item.label}   `}
            </text>
          ))}
        </box>

        <Show when={props.error()}>
          <text fg={palette().warn} wrapMode="none">
            {`⚠ ${clipText(props.error(), Math.max(20, width() - 4))}`}
          </text>
        </Show>
        <Show when={!props.error() && props.warnings().length > 0}>
          <text fg={palette().warn} wrapMode="none">
            {`⚠ ${clipText(props.warnings()[0], Math.max(20, width() - 4))}`}
          </text>
        </Show>

        <text fg={palette().faint} wrapMode="none">
          {separator()}
        </text>

        <Show when={tab() === "changes"}>
          <box flexDirection="row">
            {INSIGHTS_RANGES.map((item, index) => (
              <text
                fg={rangeIndex() === index ? palette().active : palette().detail}
                wrapMode="none"
                onMouseDown={() => setRangeIndex(index)}
              >
                {`${rangeIndex() === index ? "●" : " "} ${item.label}  `}
              </text>
            ))}
            <text fg={palette().faint} wrapMode="none">
              {`  ${data().changes.length} shown · ${data().summary.changesTotal} total`}
            </text>
          </box>
          <Show
            when={data().changes.length > 0}
            fallback={
              <box flexDirection="column">
                <text fg={palette().detail} wrapMode="none">
                  {`  No changes recorded in range "${range().label}".`}
                </text>
                <text fg={palette().faint} wrapMode="none">
                  {`  History starts after the first snapshot${
                    data().summary.historyStart ? ` (${formatDateTime(data().summary.historyStart)})` : ""
                  }.`}
                </text>
              </box>
            }
          >
            {data().changes.map((entry: any) => changeRow(entry))}
          </Show>
        </Show>

        <Show when={tab() === "new"}>
          <text fg={palette().detail} wrapMode="none">
            {`  New models: release_date within ${props.config().new.withinDays} days (${data().newModels.length})`}
          </text>
          <Show
            when={data().newModels.length > 0}
            fallback={
              <text fg={palette().detail} wrapMode="none">
                {"  No new models in the configured window."}
              </text>
            }
          >
            {data().newModels.map((model: any, index: number) => (
              <box flexDirection="column" marginTop={index > 0 ? 1 : 0}>
                <box flexDirection="row">
                  <text fg={model.active ? palette().active : palette().accent} wrapMode="none">
                    {`  ${model.active ? "●" : "✦"} `}
                  </text>
                  <text fg={model.active ? palette().active : palette().name} wrapMode="none">
                    {clipText(model.name, Math.max(16, width() - 34))}
                  </text>
                  <text fg={palette().faint} wrapMode="none">
                    {`  ${model.id}`}
                  </text>
                </box>
                <text fg={palette().detail} wrapMode="none">
                  {clipText(
                    `    released ${model.releaseDate ?? "?"} · first seen ${
                      model.firstSeen ? formatDateTime(model.firstSeen).slice(0, 10) : "—"
                    } · ${model.multText} · ${model.limitText}`,
                    Math.max(20, width() - 4)
                  )}
                </text>
              </box>
            ))}
          </Show>
        </Show>

        <Show when={tab() === "summary"}>
          <text fg={palette().heading} wrapMode="none">
            <b>{"Configuration"}</b>
          </text>
          {kv("plan", data().summary.plan)}
          {kv("baseline", data().summary.baseline)}
          {kv("resolved baseline", `${data().summary.baselineId ?? "—"}${data().summary.baselineBurn ? ` (burn ${Number(data().summary.baselineBurn).toFixed(6)})` : ""}`)}
          {kv("blended formula", formulaText(data().summary.pricing))}
          {kv("peak mode", `${data().summary.pricing.peak}${data().summary.pricing.peak === "off" ? " (base prices)" : ""}`)}
          {kv(
            "context tokens",
            data().summary.pricing.contextTokens === null
              ? "off (base tier)"
              : `${data().summary.pricing.contextTokens} (apply tier overrides)`
          )}
          {kv("show types", data().summary.showTypes.join(", "))}
          <text fg={palette().heading} wrapMode="none">
            <b>{"Catalog"}</b>
          </text>
          {kv("models (visible)", `${data().summary.visibleCount} of ${data().summary.catalogCount} in catalog`)}
          {kv("paid models", String(data().summary.paidCount))}
          {kv("no limit", String(data().summary.noLimitCount))}
          {kv("new models", String(data().summary.newCount))}
          {kv(
            "all types",
            Object.entries(data().summary.typeCounts)
              .map(([type, count]) => `${type} ${count}`)
              .join(" · ") || "—"
          )}
          <text fg={palette().heading} wrapMode="none">
            <b>{"Extremes"}</b>
          </text>
          {kv(
            "cheapest",
            data().summary.cheapest
              ? `${data().summary.cheapest.name} · ${data().summary.cheapest.multText} · ${data().summary.cheapest.limitText}`
              : "—",
            data().summary.cheapest ? specColor(palette(), data().summary.cheapest.colorSpec) : undefined
          )}
          {kv(
            "most expensive",
            data().summary.mostExpensive
              ? `${data().summary.mostExpensive.name} · ${data().summary.mostExpensive.multText} · ${data().summary.mostExpensive.limitText}`
              : "—",
            data().summary.mostExpensive ? specColor(palette(), data().summary.mostExpensive.colorSpec) : undefined
          )}
          <text fg={palette().heading} wrapMode="none">
            <b>{"History"}</b>
          </text>
          {kv("changes in range", `${data().summary.changesInRange} of ${data().summary.changesTotal} total`)}
          {kv("history since", data().summary.historyStart ? formatDateTime(data().summary.historyStart) : "—")}
          {kv("first snapshot", data().summary.firstSnapshotAt ? formatDateTime(data().summary.firstSnapshotAt) : "—")}
          {kv("last refresh", data().summary.lastSuccessAt ? formatDateTime(data().summary.lastSuccessAt) : "—")}
        </Show>

        <Show when={tab() === "details"}>
          <Show
            when={selectedDetail()}
            fallback={
              <box flexDirection="column">
                <text fg={palette().detail} wrapMode="none">
                  {`  Select a model (${details().length})`}
                </text>
                <Show
                  when={details().length > 0}
                  fallback={
                    <text fg={palette().detail} wrapMode="none">
                      {"  No models match showTypes in the loaded catalog."}
                    </text>
                  }
                >
                  {details().map((model: any, index: number) => {
                    const activeCursor = index === cursorIndex();
                    const mark = model.active ? "●" : model.isNew ? "✦" : " ";
                    return (
                      <text
                        id={`insights-model-${index}`}
                        fg={activeCursor ? palette().active : palette().name}
                        bg={activeCursor ? selectedBackground() : undefined}
                        wrapMode="none"
                        onMouseDown={() => {
                          setDetailCursor(index);
                          setSelectedDetailId(model.id);
                        }}
                      >
                        {`${activeCursor ? "›" : " "} ${mark} ${model.multText.padEnd(5)} ${clipText(
                          model.name,
                          Math.max(12, width() - 34)
                        )} ${model.limitText}`}
                      </text>
                    );
                  })}
                </Show>
              </box>
            }
          >
            {(detail: () => any) => (
              <box flexDirection="column">
                <box flexDirection="row">
                  <text id="insights-detail-top" fg={detail().active ? palette().active : palette().name} wrapMode="none">
                    <b>{detail().name}</b>
                  </text>
                  <text fg={palette().faint} wrapMode="none">
                    {`  ${detail().id}${detail().active ? " · active" : ""}${detail().isNew ? " · new" : ""}`}
                  </text>
                </box>
                <text fg={palette().faint} wrapMode="none">
                  {separator()}
                </text>
                <text fg={palette().heading} wrapMode="none">
                  <b>{"Formula"}</b>
                </text>
                {kv("weights", formulaText(detail().pricing?.weights))}
                {kv(
                  "context tier",
                  detail().pricing?.contextTier
                    ? `applied (${detail().pricing.contextTier}) at ${detail().pricing.contextTokens} tokens`
                    : `base (contextTokens ${detail().pricing?.contextTokens === null ? "off" : String(detail().pricing?.contextTokens)})`
                )}
                {kv(
                  "peak factor",
                  `${detail().pricing?.peakMode ?? "off"} · ×${Number(detail().pricing?.peakFactor ?? 1).toFixed(4)}${
                    detail().peakActive ? " · active" : ""
                  }${detail().pricing?.hasPeakRules ? "" : " (no peak rules)"}`
                )}
                {kv("blended /1M", effectiveBlendedText(detail()))}
                {kv("monthly limit", detail().limitText)}
                {kv(
                  "burn",
                  detail().burn !== null && detail().burn !== undefined
                    ? `${Number(detail().burn).toFixed(6)} per 1M / $`
                    : "?"
                )}
                {kv(
                  "baseline",
                  `${detail().baselineId ?? "—"}${
                    detail().baselineBurn ? ` (${Number(detail().baselineBurn).toFixed(6)})` : ""
                  }`
                )}
                {kv(
                  "multiplier",
                  `${detail().multText}${detail().noLimit ? " · no allowance consumed" : ""}`,
                  specColor(palette(), detail().colorSpec)
                )}
                <text fg={palette().heading} wrapMode="none">
                  <b>{"Prices & limits"}</b>
                </text>
                {kv(
                  "base in / out",
                  `${formatPriceValue(detail().pricing?.base?.input)} / ${formatPriceValue(detail().pricing?.base?.output)} per 1M`
                )}
                {kv(
                  "effective in/out",
                  `${formatPriceValue(detail().pricing?.effective?.input)} / ${formatPriceValue(detail().pricing?.effective?.output)} per 1M`
                )}
                {kv(
                  "cache",
                  `read ${
                    detail().pricing?.base?.cacheRead !== null && detail().pricing?.base?.cacheRead !== undefined
                      ? formatPriceValue(detail().pricing.base.cacheRead)
                      : "—"
                  } · write ${
                    detail().pricing?.base?.cacheWrite !== null && detail().pricing?.base?.cacheWrite !== undefined
                      ? formatPriceValue(detail().pricing.base.cacheWrite)
                      : "—"
                  }`
                )}
                {kv("monthly limits", monthlyLimitsText(detail().monthlyUsage))}
                {kv(
                  "price rules",
                  `${detail().pricing?.hasPeakRules ? "peak rules configured" : "no peak rules"} · ${
                    detail().inputOverrides || detail().outputOverrides ? "context tiers configured" : "no tiers"
                  }`
                )}
                <text fg={palette().heading} wrapMode="none">
                  <b>{"Model"}</b>
                </text>
                {kv("type", detail().type)}
                {kv("context", detail().context !== null && detail().context !== undefined ? String(detail().context) : "—")}
                {kv("released", detail().releaseDate ?? "—")}
                {kv("first seen", detail().firstSeen ? formatDateTime(detail().firstSeen) : "—")}
                {kv(
                  "flags",
                  [
                    detail().featured ? "featured" : "",
                    detail().zdr === true ? "zdr" : "",
                    detail().training === true ? "trains on data" : "",
                    detail().limitedRegions ? "limited regions" : "",
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—"
                )}
                <text fg={palette().heading} wrapMode="none">
                  <b>{`History (${detail().history.length})`}</b>
                </text>
                <Show
                  when={detail().history.length > 0}
                  fallback={
                    <text fg={palette().detail} wrapMode="none">
                      {"  No recorded changes for this model yet."}
                    </text>
                  }
                >
                  {detail().history.map((entry: any) => changeRow(entry))}
                </Show>
              </box>
            )}
          </Show>
        </Show>

        <text fg={palette().faint} wrapMode="none">
          {""}
        </text>
        <text fg={palette().detail} wrapMode="none">
          {clipText(` ${footerKeys()}`, Math.max(20, width() - 2))}
        </text>
      </scrollbox>
    </box>
  );
}

const setup = async (context: TuiV2Context) => {
  const initialConfig = loadConfig();
  const initialStorage = loadState();

  const [config, setConfig] = createSignal(initialConfig.config);
  const [warnings, setWarnings] = createSignal(initialConfig.warnings);
  const [state, setState] = createSignal(initialStorage.state);
  const [error, setError] = createSignal(initialStorage.error ? `State load failed: ${initialStorage.error}` : null);
  const [loading, setLoading] = createSignal(false);

  const [storeValue, update] = context.storage.store<UiStore>("go-model-limits", {
    initial: DEFAULT_UI_STORE,
  });
  const store = (): UiStore => {
    const value: any = readStoreValue(storeValue) ?? {};
    return {
      get visible() {
        return value.visible !== false;
      },
      get panelCollapsed() {
        return value.panelCollapsed === true;
      },
      get collapsed() {
        return value.collapsed ?? {};
      },
    };
  };

  // Expanded sections are ephemeral on purpose: they survive plugin reloads
  // but reset to the configured row limit when the TUI exits.
  const [expandedValue, updateExpanded] = context.storage.memory<Record<string, boolean>>(
    "go-model-limits-expanded",
    { initial: {} }
  );
  const expanded = (): Record<string, boolean> => {
    const value: any = readStoreValue(expandedValue) ?? {};
    return value;
  };

  let disposed = false;
  let refreshing = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const showToast = (message: string, variant: "info" | "success" | "warning" | "error" = "info", title = "Go Models") => {
    if (disposed) return;
    try {
      context.ui.toast.show({ title, message, variant });
    } catch {
      // Toasts are best effort.
    }
  };

  const refresh = async ({ announce = false }: { announce?: boolean } = {}) => {
    if (refreshing) return { ok: false, busy: true };
    refreshing = true;
    if (!disposed) setLoading(true);

    const loaded = loadConfig();
    if (!disposed) {
      setConfig(loaded.config);
      setWarnings(loaded.warnings);
    }
    const cfg = loaded.config;

    try {
      const models = await fetchGoModels();
      if (disposed) return { ok: false, disposed: true };
      const now = Date.now();
      const result = applyFetch({ state: state(), models, config: cfg, now });

      let saveError: string | null = null;
      try {
        saveState(resolveStatePath(), result.state);
      } catch (err: any) {
        saveError = `State save failed: ${err?.message ?? String(err)}`;
      }

      if (disposed) return { ok: false, disposed: true };
      setState(result.state);
      setError(saveError);

      const modelCount = Object.keys(result.state.models).length;
      const alertEntries = result.alerts ?? [];
      if (!result.isInitial && alertEntries.length > 0) {
        const lines = alertEntries.slice(0, 5).map((entry: any) => changeLine(entry, cfg.icons?.glyphs));
        if (alertEntries.length > 5) lines.push(`… +${alertEntries.length - 5} more`);
        const bad = alertEntries.some(
          (entry: any) =>
            (entry.kind === "limit" && entry.direction === "down") ||
            (entry.kind === "price" && entry.direction === "up")
        );
        showToast(lines.join("\n"), bad ? "warning" : "info", "Go model limits changed");
      } else if (announce) {
        if (result.isInitial) showToast(`Loaded ${modelCount} Go models`, "success");
        else showToast(`Updated ${modelCount} Go models — no changes`, "success");
      }
      if (announce && loaded.warnings.length > 0) {
        showToast(clipText(loaded.warnings[0], 120), "warning", "Go Models config");
      }
      return { ok: true, result };
    } catch (err: any) {
      if (disposed) return { ok: false, disposed: true };
      const message = `Fetch failed: ${err?.message ?? String(err)}`;
      setError(message);
      if (announce) showToast(clipText(message, 120), "error");
      return { ok: false, error: message };
    } finally {
      refreshing = false;
      if (!disposed) setLoading(false);
    }
  };

  const intervalMs = () => Math.max(1, Number(config().refreshMinutes) || 30) * 60000;

  const scheduleNext = () => {
    if (disposed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      await refresh({ announce: false });
      scheduleNext();
    }, intervalMs());
  };

  const manualRefresh = async () => {
    const result = await refresh({ announce: true });
    scheduleNext();
    return result;
  };

  const toggleVisible = () => {
    const next = store().visible === false;
    update((draft) => {
      draft.visible = next;
    });
    showToast(next ? "Sidebar panel shown" : "Sidebar panel hidden");
  };

  const statusMessage = () => {
    const st = state();
    const count = Object.keys(st.models ?? {}).length;
    const updated = st.lastSuccessAt ? formatClock(st.lastSuccessAt) : "never";
    const built = buildSections({
      state: st,
      config: config(),
      activeModel: context.ui.model.current(),
      now: Date.now(),
    });
    const parts = [`${count} models`, `updated ${updated}`, `${built.counts.new} new`, `${built.counts.noLimit} no-limit`];
    if (warnings().length > 0) parts.push(`${warnings().length} config warning(s)`);
    return parts.join(" · ");
  };

  const USAGE = "/go-models [status | refresh | toggle | favorite [id] | insights | settings | help]";

  const showHelp = () => {
    const lines = [
      "/go-models (no arguments) — open the action menu",
      "/go-models status — model counts, last refresh, config warnings",
      "/go-models refresh — reload config and fetch the catalog now",
      "/go-models toggle — show or hide the sidebar panel",
      "/go-models favorite [model-id] — open the favorites picker or toggle one model",
      "/go-models insights — open the Insights panel (Changes / New / Summary / Details)",
      "/go-models settings — open the settings wizard",
      "/go-models help — this help",
      `Config: ${resolveConfigPath()}`,
    ];
    showToast(lines.join("\n"), "info", "Go Models help");
  };

  // -------------------------------------------------------------------------
  // Settings wizard (native select/prompt/confirm dialogs, saves to JSONC)
  // -------------------------------------------------------------------------

  const GLYPH_KEYS = ["active", "new", "up", "down", "changed", "peak", "no-limit", "missing"];
  const COLOR_ROLE_KEYS = ["heading", "name", "active", "detail", "faint", "good", "warning", "bad"];

  const getDialog = () => context.ui.dialog;

  const reloadConfigSignals = (loaded: any) => {
    setConfig(loaded.config);
    setWarnings(loaded.warnings);
  };

  const saveConfigPath = (keyPath: (string | number)[], value: any, label: string) => {
    try {
      const loaded = setConfigValue(resolveConfigPath(), keyPath, value);
      reloadConfigSignals(loaded);
      scheduleNext();
      showToast(`${label} saved`, "success");
      return true;
    } catch (err: any) {
      showToast(`Config save failed: ${err?.message ?? String(err)}`, "error");
      return false;
    }
  };

  const removeConfigPath = (keyPath: (string | number)[], label: string) => {
    try {
      const loaded = deleteConfigValue(resolveConfigPath(), keyPath);
      reloadConfigSignals(loaded);
      scheduleNext();
      showToast(`${label} cleared`, "success");
      return true;
    } catch (err: any) {
      showToast(`Config save failed: ${err?.message ?? String(err)}`, "error");
      return false;
    }
  };

  const chooseValue = async (title: string, options: { title: string; value: any; description?: string }[], current?: any) => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return undefined;
    return d.select({ title, current, options });
  };

  const chooseBool = async (title: string, current: boolean, description?: string) => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return undefined;
    return d.select<boolean>({
      title,
      current,
      options: [
        { title: `On${current ? " (current)" : ""}`, value: true, description: description ?? "Enabled" },
        { title: `Off${!current ? " (current)" : ""}`, value: false, description: "Disabled" },
      ],
    });
  };

  const promptNumber = async (opts: {
    title: string;
    description?: string;
    current?: number | null;
    min: number;
    max: number;
    integer?: boolean;
    allowEmpty?: boolean;
    error?: string;
  }) => {
    const d = getDialog();
    if (!d || typeof d.prompt !== "function") return undefined;
    const placeholder = `${opts.min}–${opts.max}${opts.allowEmpty ? " (empty to clear)" : ""}`;
    while (true) {
      const raw = await d.prompt({
        title: opts.title,
        description: opts.description,
        placeholder,
        value: opts.current === undefined || opts.current === null ? "" : String(opts.current),
      });
      if (raw === undefined) return undefined;
      const text = raw.trim();
      if (text === "") {
        if (opts.allowEmpty) return null;
        showToast("A value is required", "warning");
        continue;
      }
      const n = Number(text.replace(",", "."));
      if (Number.isFinite(n) && n >= opts.min && n <= opts.max && (!opts.integer || Number.isInteger(n))) {
        return n;
      }
      showToast(opts.error ?? `Enter ${opts.integer ? "an integer" : "a number"} between ${opts.min} and ${opts.max}`, "warning");
    }
  };

  const promptText = async (opts: {
    title: string;
    description?: string;
    current?: string;
    placeholder?: string;
    allowEmpty?: boolean;
    preserveWhitespace?: boolean;
    validate?: (value: string) => boolean | string;
    error?: string;
  }) => {
    const d = getDialog();
    if (!d || typeof d.prompt !== "function") return undefined;
    while (true) {
      const raw = await d.prompt({
        title: opts.title,
        description: opts.description,
        placeholder: opts.placeholder,
        value: opts.current ?? "",
      });
      if (raw === undefined) return undefined;
      const text = opts.preserveWhitespace ? raw : raw.trim();
      if (text === "" && !opts.allowEmpty) {
        showToast("A value is required", "warning");
        continue;
      }
      if (opts.validate) {
        const verdict = opts.validate(text);
        if (verdict !== true) {
          showToast(typeof verdict === "string" ? verdict : opts.error ?? "Invalid value", "warning");
          continue;
        }
      }
      return text;
    }
  };

  const splitList = (text: string) =>
    String(text ?? "")
      .split(/[,\s]+/)
      .map((part) => part.trim())
      .filter(Boolean);

  const favoritesListName = () => config().favoritesList || "favorites";

  const toggleListModel = (listName: string, modelId: string, announce = true) => {
    const current = config().lists?.[listName] ?? [];
    const nextIds = toggleModelInList(current, modelId);
    try {
      const loaded = setConfigValue(resolveConfigPath(), ["lists", listName], nextIds);
      reloadConfigSignals(loaded);
      if (announce) {
        const added = nextIds.includes(modelId);
        showToast(`${added ? "Added" : "Removed"} ${modelId} ${added ? "to" : "from"} ${listName}`, "success");
      }
      return nextIds.includes(modelId);
    } catch (err: any) {
      showToast(`Config save failed: ${err?.message ?? String(err)}`, "error");
      return undefined;
    }
  };

  const openListPicker = async (listName: string) => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") {
      showToast("Model picker is not available in this host", "warning");
      return;
    }
    let current: string | undefined;
    while (true) {
      const selected = new Set(config().lists?.[listName] ?? []);
      const models = Object.values(state().models ?? {}).sort((a: any, b: any) =>
        String(a.name ?? a.id).localeCompare(String(b.name ?? b.id))
      );
      if (models.length === 0) {
        showToast("No model catalog loaded yet; run /go-models refresh", "warning");
        return;
      }
      const options = models.map((m: any) => ({
        title: `${selected.has(m.id) ? "✓" : " "} ${m.id}`,
        value: m.id,
        description: `${m.name}${m.type && m.type !== "chat" ? ` · ${m.type}` : ""}`,
      }));
      const choice = await d.select<string>({
        title: `${listName} — ${selected.size} selected`,
        placeholder: "Search models… (Esc to close)",
        current,
        options,
        search: (query: string, opts: any[]) => {
          const q = String(query ?? "").trim().toLowerCase();
          if (!q) return opts;
          return opts.filter(
            (o) =>
              String(o.title).toLowerCase().includes(q) ||
              String(o.value).toLowerCase().includes(q) ||
              String(o.description ?? "").toLowerCase().includes(q)
          );
        },
      });
      if (choice === undefined) return;
      toggleListModel(listName, choice, false);
      // Keep the reopened picker focused on the row that was just toggled
      // instead of jumping back to the top of the list.
      current = choice;
    }
  };

  const menuPlan = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const c = config();
      const choice = await d.select({
        title: "Settings — Plan & limits",
        options: [
          { title: `Plan: ${c.plan}`, value: "plan", description: "Go plan used for the monthly allowance" },
          { title: `Baseline: ${c.baseline}`, value: "baseline", description: "Model shown as 1.0x, or \"min\" for the cheapest paid model" },
          { title: `Refresh interval: ${c.refreshMinutes} min`, value: "refresh", description: "How often the catalog is fetched (1–1440)" },
          { title: `New window: ${c.new.withinDays} days`, value: "new", description: "release_date window for the New list" },
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "plan") {
        const v = await chooseValue("Plan", VALID_PLANS.map((value) => ({ title: value, value })), c.plan);
        if (v) saveConfigPath(["plan"], v, "Plan");
      } else if (choice === "baseline") {
        const models = Object.values(state().models ?? {}).sort((a: any, b: any) =>
          String(a.name ?? a.id).localeCompare(String(b.name ?? b.id))
        );
        const options: { title: string; value: string; description?: string }[] = [
          { title: "min", value: "min", description: "Cheapest paid model in showTypes = 1.0x" },
          ...models.map((m: any) => ({ title: m.id, value: m.id, description: m.name })),
        ];
        if (c.baseline !== "min" && !options.some((o) => o.value === c.baseline)) {
          options.push({ title: c.baseline, value: c.baseline, description: "Current baseline (not in catalog)" });
        }
        const v = await chooseValue("Baseline model", options, c.baseline);
        if (v) saveConfigPath(["baseline"], v, "Baseline");
      } else if (choice === "refresh") {
        const v = await promptNumber({ title: "Refresh interval (minutes)", current: c.refreshMinutes, min: 1, max: 1440, integer: true });
        if (v !== undefined) saveConfigPath(["refreshMinutes"], v, "Refresh interval");
      } else if (choice === "new") {
        const v = await promptNumber({ title: "New models window (days)", current: c.new.withinDays, min: 0, max: 3650, integer: true });
        if (v !== undefined) saveConfigPath(["new", "withinDays"], v, "New window");
      }
    }
  };

  const menuPricing = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const p = config().pricing;
      const choice = await d.select({
        title: "Settings — Pricing",
        options: [
          { title: `Input weight: ${p.inputWeight}`, value: "inputWeight", description: "Relative weight of input tokens in the blended price" },
          { title: `Output weight: ${p.outputWeight}`, value: "outputWeight", description: "Relative weight of output tokens in the blended price" },
          { title: `Cache read weight: ${p.cacheReadWeight}`, value: "cacheReadWeight", description: "Relative weight of cache-read tokens (0 = ignore cache prices)" },
          { title: `Cache write weight: ${p.cacheWriteWeight}`, value: "cacheWriteWeight", description: "Relative weight of cache-write tokens (0 = ignore cache prices)" },
          { title: `Cache write TTL: ${p.cacheWriteTtl}`, value: "cacheWriteTtl", description: '"min" or a TTL key such as 30m / 1h / 12h' },
          { title: `Peak mode: ${p.peak}`, value: "peak", description: "off (base prices) | current (active peak factor) | average (weekly average factor)" },
          {
            title: `Context tokens: ${p.contextTokens === null ? "off" : p.contextTokens}`,
            value: "contextTokens",
            description: "Assumed context size used to select context-tier overrides; empty = off",
          },
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "inputWeight" || choice === "outputWeight" || choice === "cacheReadWeight" || choice === "cacheWriteWeight") {
        const labels: Record<string, string> = {
          inputWeight: "Input weight",
          outputWeight: "Output weight",
          cacheReadWeight: "Cache read weight",
          cacheWriteWeight: "Cache write weight",
        };
        const v = await promptNumber({ title: labels[choice], description: "0–1000", current: p[choice], min: 0, max: 1000 });
        if (v !== undefined) saveConfigPath(["pricing", choice], v, labels[choice]);
      } else if (choice === "cacheWriteTtl") {
        const v = await promptText({
          title: "Cache write TTL",
          description: 'Use "min" for the cheapest TTL price, or a TTL key such as 30m, 1h, 12h',
          current: p.cacheWriteTtl,
          validate: (text) => (text === "min" || /^[A-Za-z0-9]+$/.test(text) ? true : "Use min or a TTL key like 30m / 1h / 12h"),
        });
        if (v !== undefined) saveConfigPath(["pricing", "cacheWriteTtl"], v, "Cache write TTL");
      } else if (choice === "peak") {
        const v = await chooseValue("Peak mode", VALID_PEAK_MODES.map((value) => ({ title: value, value })), p.peak);
        if (v) saveConfigPath(["pricing", "peak"], v, "Peak mode");
      } else if (choice === "contextTokens") {
        const v = await promptNumber({
          title: "Context tokens",
          description: "Assumed context size; empty disables context-tier overrides",
          current: p.contextTokens,
          min: 1,
          max: 10000000,
          integer: true,
          allowEmpty: true,
        });
        if (v === undefined) continue;
        if (v === null) removeConfigPath(["pricing", "contextTokens"], "Context tokens");
        else saveConfigPath(["pricing", "contextTokens"], v, "Context tokens");
      }
    }
  };

  const menuDisplay = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const c = config();
      const choice = await d.select({
        title: "Settings — Display",
        options: [
          { title: `Name max chars: ${c.name.maxChars}`, value: "maxChars", description: "Maximum model name width (4–80)" },
          { title: `Truncate mode: ${c.name.truncate}`, value: "truncate", description: "smart keeps trailing words; middle is balanced; end cuts the tail" },
          { title: `Active bold: ${c.name.activeBold ? "on" : "off"}`, value: "bold", description: "Bold the selected model's name" },
          { title: `Columns: ${c.columns.join(", ")}`, value: "columns", description: "Comma-separated: mult, name, limit, price, context" },
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "maxChars") {
        const v = await promptNumber({ title: "Name max chars", current: c.name.maxChars, min: 4, max: 80, integer: true });
        if (v !== undefined) saveConfigPath(["name", "maxChars"], v, "Name max chars");
      } else if (choice === "truncate") {
        const v = await chooseValue("Truncate mode", VALID_NAME_TRUNCATE.map((value) => ({ title: value, value })), c.name.truncate);
        if (v) saveConfigPath(["name", "truncate"], v, "Truncate mode");
      } else if (choice === "bold") {
        const v = await chooseBool("Active model bold name", c.name.activeBold, "Render the selected model's name in bold");
        if (v !== undefined) saveConfigPath(["name", "activeBold"], v, "Active bold");
      } else if (choice === "columns") {
        const v = await promptText({
          title: "Columns",
          description: `Comma or space separated. Allowed: ${VALID_COLUMNS.join(", ")}. "name" is always included.`,
          current: c.columns.join(", "),
          validate: (text) => {
            const list = splitList(text);
            if (list.length === 0) return "At least one column is required";
            const bad = list.find((col) => !VALID_COLUMNS.includes(col));
            return bad ? `Unknown column "${bad}"` : true;
          },
        });
        if (v !== undefined) saveConfigPath(["columns"], splitList(v), "Columns");
      }
    }
  };

  const menuGlyphs = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const glyphs = config().icons.glyphs;
      const choice = await d.select({
        title: "Settings — Icon glyphs",
        options: [
          ...GLYPH_KEYS.map((key) => ({ title: `${key}: ${glyphs[key] ?? ""}`, value: key, description: "Prompt for a 1–4 character glyph" })),
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      const v = await promptText({
        title: `Glyph for "${choice}"`,
        current: glyphs[choice] ?? "",
        validate: (text) => {
          const chars = Array.from(text).length;
          return chars >= 1 && chars <= 4 ? true : "Glyph must be 1–4 characters";
        },
      });
      if (v !== undefined) saveConfigPath(["icons", "glyphs", choice], v, `Glyph ${choice}`);
    }
  };

  const menuIcons = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const c = config();
      const choice = await d.select({
        title: "Settings — Icons",
        options: [
          { title: `Mode: ${c.icons.mode}`, value: "mode", description: "single shows one priority icon; multiple shows every applicable icon" },
          { title: `Active peak: ${c.icons.activePeak}`, value: "activePeak", description: "Highlight the active model while its peak factor is active: replace | extra | off" },
          { title: `Priority: ${c.icons.priority.join(" > ") || "(none)"}`, value: "priority", description: "Comma or space separated icon keys, highest priority first" },
          { title: `Gap: ${JSON.stringify(c.icons.gap)}`, value: "gap", description: "Separator after/between icons (at most 4 characters)" },
          { title: "Edit glyphs…", value: "glyphs", description: `${GLYPH_KEYS.length} icons` },
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "mode") {
        const v = await chooseValue("Icon mode", VALID_ICON_MODES.map((value) => ({ title: value, value })), c.icons.mode);
        if (v) saveConfigPath(["icons", "mode"], v, "Icon mode");
      } else if (choice === "activePeak") {
        const options = [
          { title: "replace", value: "replace", description: "Peak glyph replaces ● on the active row in single mode" },
          { title: "extra", value: "extra", description: "Show ● and the peak glyph on the active row" },
          { title: "off", value: "off", description: "No special active-row peak highlight" },
        ];
        const v = await chooseValue("Active peak highlight", options, c.icons.activePeak);
        if (v) saveConfigPath(["icons", "activePeak"], v, "Active peak highlight");
      } else if (choice === "priority") {
        const v = await promptText({
          title: "Icon priority",
          description: `Allowed keys: ${ICON_KEYS.join(", ")}. First matching key wins in single mode.`,
          current: c.icons.priority.join(", "),
          validate: (text) => {
            const list = splitList(text);
            if (list.length === 0) return "At least one icon key is required";
            const bad = list.find((key) => !ICON_KEYS.includes(key));
            return bad ? `Unknown icon key "${bad}"` : true;
          },
        });
        if (v !== undefined) {
          const list = [...new Set(splitList(v))];
          saveConfigPath(["icons", "priority"], list, "Icon priority");
        }
      } else if (choice === "gap") {
        const v = await promptText({
          title: "Icon gap",
          description: "Separator after each icon (empty allowed; max 4 characters)",
          current: c.icons.gap,
          allowEmpty: true,
          preserveWhitespace: true,
          validate: (text) => (Array.from(text).length <= 4 ? true : "Gap must be at most 4 characters"),
        });
        if (v !== undefined) saveConfigPath(["icons", "gap"], v, "Icon gap");
      } else if (choice === "glyphs") {
        await menuGlyphs();
      }
    }
  };

  const menuColors = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const c = config();
      const choice = await d.select({
        title: "Settings — Colors & palettes",
        options: [
          { title: `Palette: ${c.colors.palette}`, value: "palette", description: VALID_PALETTES.join(" | ") },
          { title: `Palette scale: ${c.colors.paletteScale}`, value: "scale", description: "log or linear interpolation for gradient palettes" },
          { title: `Palette range: ${c.colors.paletteMin}..${c.colors.paletteMax}`, value: "bounds", description: "Multiplier range mapped to the first/last gradient stop" },
          { title: `Custom stops: ${c.colors.paletteStops.length ? c.colors.paletteStops.join(", ") : "(preset)"}`, value: "stops", description: "Comma-separated #hex or theme names; empty removes override" },
          { title: `Traffic thresholds: good ≤ ${c.colors.goodUpTo}, warning ≤ ${c.colors.warnUpTo}`, value: "thresholds", description: "Used by the traffic palette" },
          { title: "Role colors…", value: "roles", description: "heading, name, active, detail, faint, good, warning, bad" },
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "palette") {
        const v = await chooseValue("Multiplier palette", VALID_PALETTES.map((value) => ({ title: value, value })), c.colors.palette);
        if (v) saveConfigPath(["colors", "palette"], v, "Palette");
      } else if (choice === "scale") {
        const v = await chooseValue("Palette scale", VALID_PALETTE_SCALES.map((value) => ({ title: value, value })), c.colors.paletteScale);
        if (v) saveConfigPath(["colors", "paletteScale"], v, "Palette scale");
      } else if (choice === "bounds") {
        const min = await promptNumber({ title: "Palette minimum multiplier", current: c.colors.paletteMin, min: 0.0001, max: 1000000, error: "Enter a positive multiplier" });
        if (min === undefined) continue;
        const max = await promptNumber({ title: "Palette maximum multiplier", current: c.colors.paletteMax, min: 0.0001, max: 1000000, error: "Enter a positive multiplier greater than the minimum" });
        if (max === undefined) continue;
        if (max <= min) {
          showToast("Maximum must be greater than minimum", "warning");
          continue;
        }
        saveConfigPath(["colors", "paletteMin"], min, "Palette minimum");
        saveConfigPath(["colors", "paletteMax"], max, "Palette maximum");
      } else if (choice === "stops") {
        const v = await promptText({
          title: "Custom palette stops",
          description: "Comma separated colors (#rgb/#rrggbb or theme names), at least 2; empty removes the override",
          current: c.colors.paletteStops.join(", "),
          allowEmpty: true,
          validate: (text) => {
            const list = text.split(",").map((part) => part.trim()).filter(Boolean);
            if (list.length < 2) return "Provide at least two colors separated by commas";
            const invalid = list.find((color) => !isValidColorString(color));
            return invalid
              ? `Invalid color "${invalid}": use #rgb/#rrggbb or a theme name (text, muted, faint, accent, success, warning, error, good, bad)`
              : true;
          },
        });
        if (v === undefined) continue;
        if (v === "") removeConfigPath(["colors", "paletteStops"], "Custom stops");
        else saveConfigPath(["colors", "paletteStops"], v.split(",").map((part) => part.trim()).filter(Boolean), "Custom stops");
      } else if (choice === "thresholds") {
        const good = await promptNumber({ title: "Good up to multiplier", current: c.colors.goodUpTo, min: 0, max: 1000000 });
        if (good === undefined) continue;
        const warn = await promptNumber({ title: "Warning up to multiplier", current: c.colors.warnUpTo, min: 0, max: 1000000 });
        if (warn === undefined) continue;
        if (warn < good) {
          showToast("Warning threshold must be at least the good threshold", "warning");
          continue;
        }
        saveConfigPath(["colors", "goodUpTo"], good, "Good threshold");
        saveConfigPath(["colors", "warnUpTo"], warn, "Warning threshold");
      } else if (choice === "roles") {
        while (true) {
          const role = await d.select({
            title: "Settings — Role colors",
            options: [
              ...COLOR_ROLE_KEYS.map((key) => ({ title: `${key}: ${config().colors[key]}`, value: key, description: "Theme role name or #rrggbb" })),
              { title: "← Back", value: "__back" },
            ],
          });
          if (!role || role === "__back") break;
          const v = await promptText({
            title: `Color for ${role}`,
            current: config().colors[role],
            description: "Theme color name (text, muted, faint, accent, success, warning, error, good, bad) or #rgb/#rrggbb",
            validate: (text) =>
              isValidColorString(text)
                ? true
                : `Invalid color "${text}": use #rgb/#rrggbb or a theme color name`,
          });
          if (v !== undefined) saveConfigPath(["colors", role], v, `Color ${role}`);
        }
      }
    }
  };

  const menuHistory = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const c = config();
      const choice = await d.select({
        title: "Settings — History & alerts",
        options: [
          { title: `Changed window: ${c.history.changedWithinDays} days`, value: "changed", description: "Window for changed-* lists and row markers" },
          { title: `Retention: ${c.history.retentionDays} days`, value: "retention", description: "Drop history entries older than this" },
          { title: `Max entries: ${c.history.maxEntries}`, value: "maxEntries", description: "Maximum history entries kept" },
          { title: `Toast on limit change: ${c.alerts.toastOnLimitChange ? "on" : "off"}`, value: "limitAlert", description: "Show a toast when a monthly allowance changes" },
          { title: `Toast on price change: ${c.alerts.toastOnPriceChange ? "on" : "off"}`, value: "priceAlert", description: "Show a toast when a price changes" },
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "changed") {
        const v = await promptNumber({ title: "Changed window (days)", current: c.history.changedWithinDays, min: 0, max: 3650, integer: true });
        if (v !== undefined) saveConfigPath(["history", "changedWithinDays"], v, "Changed window");
      } else if (choice === "retention") {
        const v = await promptNumber({ title: "History retention (days)", current: c.history.retentionDays, min: 1, max: 3650, integer: true });
        if (v !== undefined) saveConfigPath(["history", "retentionDays"], v, "Retention");
      } else if (choice === "maxEntries") {
        const v = await promptNumber({ title: "Max history entries", current: c.history.maxEntries, min: 1, max: 100000, integer: true });
        if (v !== undefined) saveConfigPath(["history", "maxEntries"], v, "Max entries");
      } else if (choice === "limitAlert") {
        const v = await chooseBool("Toast on limit change", c.alerts.toastOnLimitChange, "Notify when a monthly allowance changes");
        if (v !== undefined) saveConfigPath(["alerts", "toastOnLimitChange"], v, "Limit change toast");
      } else if (choice === "priceAlert") {
        const v = await chooseBool("Toast on price change", c.alerts.toastOnPriceChange, "Notify when a model price changes");
        if (v !== undefined) saveConfigPath(["alerts", "toastOnPriceChange"], v, "Price change toast");
      }
    }
  };

  const openCustomListEditor = async (initialName: string) => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    let name = initialName;
    while (true) {
      const lists = config().lists;
      if (!Object.prototype.hasOwnProperty.call(lists, name)) return;
      const ids = lists[name];
      const choice = await d.select({
        title: `Custom list: ${name}`,
        options: [
          { title: `Models: ${ids.length}`, value: "picker", description: "Toggle models in a searchable picker" },
          { title: "Edit ids as text…", value: "text", description: ids.join(", ") || "(empty)" },
          { title: "Rename list", value: "rename", description: "Change the list name" },
          { title: "Delete list", value: "delete", description: "Remove this custom list" },
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "picker") {
        await openListPicker(name);
      } else if (choice === "text") {
        const v = await promptText({
          title: `Models in "${name}"`,
          description: "Comma or space separated OpenCode Go model ids (empty allowed)",
          current: ids.join(", "),
          allowEmpty: true,
        });
        if (v !== undefined) saveConfigPath(["lists", name], splitList(v), "List models");
      } else if (choice === "rename") {
        const v = await promptText({
          title: "New list name",
          current: name,
          validate: (text) => {
            if (BUILTIN_LISTS.includes(text)) return `"${text}" is a built-in list name`;
            if (text !== name && Object.prototype.hasOwnProperty.call(lists, text)) return `List "${text}" already exists`;
            return true;
          },
        });
        if (v === undefined || v === name) continue;
        const nextLists: Record<string, string[]> = {};
        for (const [key, value] of Object.entries(lists)) {
          if (key === name) nextLists[v] = value as string[];
          else nextLists[key] = value as string[];
        }
        const currentSections = config().sections;
        const hasSectionRefs = currentSections.some((section: any) => section.list === name);
        const nextSections = currentSections.map((section: any) =>
          section.list === name ? { ...section, list: v } : { ...section }
        );
        const wasFavorites = config().favoritesList === name;
        if (saveConfigPath(["lists"], nextLists, "List rename")) {
          name = v;
          if (hasSectionRefs) saveConfigPath(["sections"], nextSections, "Section references");
          if (wasFavorites) saveConfigPath(["favoritesList"], v, "Favorites list");
        }
      } else if (choice === "delete") {
        const currentSections = config().sections;
        const affectedSections = currentSections.filter((section: any) => section.list === name);
        const wasFavorites = config().favoritesList === name;
        const extras: string[] = [];
        if (affectedSections.length > 0) extras.push(`remove ${affectedSections.length} section(s) using it`);
        if (wasFavorites && name !== "favorites") extras.push('reset the favorites list to "favorites"');
        const ok = await d.confirm({
          title: `Delete list "${name}"?`,
          message: extras.length > 0 ? `This will also ${extras.join(" and ")}.` : "This custom list will be removed.",
          label: { confirm: "Delete", cancel: "Cancel" },
        });
        if (!ok) continue;
        const nextLists: Record<string, string[]> = {};
        for (const [key, value] of Object.entries(lists)) {
          if (key !== name) nextLists[key] = value as string[];
        }
        if (saveConfigPath(["lists"], nextLists, "List delete")) {
          if (affectedSections.length > 0) {
            const remaining = currentSections
              .filter((section: any) => section.list !== name)
              .map((section: any) => ({ ...section }));
            saveConfigPath(["sections"], remaining, "Section cleanup");
          }
          if (wasFavorites && name !== "favorites") {
            removeConfigPath(["favoritesList"], "Favorites list");
          }
        }
        return;
      }
    }
  };

  const menuLists = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const lists = config().lists;
      const names = Object.keys(lists);
      const choice = await d.select({
        title: "Settings — Custom lists",
        options: [
          ...names.map((name) => ({ title: `${name} (${lists[name].length})`, value: `edit:${name}`, description: "Edit models, rename or delete" })),
          { title: "+ New list", value: "__new", description: "Create a new custom model list" },
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "__new") {
        const name = await promptText({
          title: "New list name",
          validate: (text) => {
            if (BUILTIN_LISTS.includes(text)) return `"${text}" is a built-in list name`;
            if (Object.prototype.hasOwnProperty.call(lists, text)) return `List "${text}" already exists`;
            return true;
          },
        });
        if (name === undefined) continue;
        const models = await promptText({
          title: `Models in "${name}"`,
          description: "Comma or space separated OpenCode Go model ids (empty allowed)",
          allowEmpty: true,
        });
        if (models === undefined) continue;
        saveConfigPath(["lists"], { ...lists, [name]: splitList(models) }, "New list");
        await openCustomListEditor(name);
      } else {
        await openCustomListEditor(choice.slice("edit:".length));
      }
    }
  };

  const openSectionEditor = async (index: number) => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const sections = config().sections;
      const s = sections[index];
      if (!s) return;
      const choice = await d.select({
        title: `Section: ${s.title}`,
        options: [
          { title: `Title: ${s.title}`, value: "title", description: "Header text in the sidebar" },
          { title: `List: ${s.list}`, value: "list", description: "Built-in or custom list shown by this section" },
          { title: `Collapsed: ${s.collapsed === true ? "yes" : "no"}`, value: "collapsed", description: "Start folded on next TUI start" },
          { title: `Expandable: ${s.expandable === false ? "no" : "yes"}`, value: "expandable", description: "Allow clicking +N more to expand" },
          { title: `Row limit: ${s.limit ?? "none"}`, value: "limit", description: "Initial rows shown; empty means no limit" },
          { title: `Sort: ${s.sort ?? "default"}`, value: "sort", description: "default uses the list's natural order" },
          { title: `Changed within: ${s.withinDays ?? "global"}${s.withinDays !== undefined ? " days" : ""}`, value: "within", description: "Override the changed window for this section" },
          { title: `Icon priority: ${s.iconPriority ? s.iconPriority.join(" > ") : "default"}`, value: "iconPriority", description: "Override icon priority for this section (empty uses section default)" },
          { title: `Highlight active: ${s.highlightActive === false ? "no" : "yes"}`, value: "highlightActive", description: "Show the active icon and bold/accent name in this section" },
          { title: `Show empty: ${s.showEmpty === true ? "yes" : "no"}`, value: "showEmpty", description: "Keep the section visible with no rows" },
          { title: "Move up", value: "up", description: "Move this section earlier" },
          { title: "Move down", value: "down", description: "Move this section later" },
          { title: "Move to position…", value: "position", description: "Move this section to a chosen position (1 = top)" },
          { title: "Delete section", value: "delete", description: "Remove this section" },
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "title") {
        const v = await promptText({ title: "Section title", current: s.title, allowEmpty: false });
        if (v !== undefined) saveConfigPath(["sections", index, "title"], v, "Section title");
      } else if (choice === "list") {
        const listOptions = [...BUILTIN_LISTS, ...Object.keys(config().lists)].filter(
          (value, idx, arr) => arr.indexOf(value) === idx
        );
        const options = listOptions.map((value) => ({ title: value, value }));
        if (!listOptions.includes(s.list)) options.push({ title: s.list, value: s.list, description: "Current (missing list)" });
        const v = await chooseValue("Section list", options, s.list);
        if (v) saveConfigPath(["sections", index, "list"], v, "Section list");
      } else if (choice === "collapsed") {
        const v = await chooseBool("Start collapsed", s.collapsed === true);
        if (v !== undefined) saveConfigPath(["sections", index, "collapsed"], v, "Collapsed");
      } else if (choice === "expandable") {
        const v = await chooseBool("Clickable +N more", s.expandable !== false, "Allow expanding hidden rows by clicking");
        if (v !== undefined) saveConfigPath(["sections", index, "expandable"], v, "Expandable");
      } else if (choice === "limit") {
        const v = await promptNumber({ title: "Row limit", description: "Empty removes the limit", current: s.limit ?? null, min: 1, max: 10000, integer: true, allowEmpty: true });
        if (v === undefined) continue;
        if (v === null) removeConfigPath(["sections", index, "limit"], "Row limit");
        else saveConfigPath(["sections", index, "limit"], v, "Row limit");
      } else if (choice === "sort") {
        const options = [{ title: "default", value: "" }, ...VALID_SORTS.map((value) => ({ title: value, value }))];
        const current = s.sort ?? "";
        const v = await d.select({ title: "Section sort", current, options });
        if (v === undefined) continue;
        if (v === "") removeConfigPath(["sections", index, "sort"], "Sort");
        else saveConfigPath(["sections", index, "sort"], v, "Sort");
      } else if (choice === "within") {
        const v = await promptNumber({ title: "Changed window override (days)", description: "Empty uses history.changedWithinDays", current: s.withinDays ?? null, min: 0, max: 3650, integer: true, allowEmpty: true });
        if (v === undefined) continue;
        if (v === null) removeConfigPath(["sections", index, "withinDays"], "Changed window override");
        else saveConfigPath(["sections", index, "withinDays"], v, "Changed window override");
      } else if (choice === "iconPriority") {
        const v = await promptText({
          title: "Section icon priority",
          description: `Allowed keys: ${ICON_KEYS.join(", ")}. Empty uses the section default (changed-first for changed-* lists).`,
          current: s.iconPriority ? s.iconPriority.join(", ") : "",
          allowEmpty: true,
          validate: (text) => {
            if (text.trim() === "") return true;
            const list = [...new Set(splitList(text))];
            const bad = list.find((key) => !ICON_KEYS.includes(key));
            return bad ? `Unknown icon key "${bad}"` : true;
          },
        });
        if (v === undefined) continue;
        const list = [...new Set(splitList(v))];
        if (list.length === 0) removeConfigPath(["sections", index, "iconPriority"], "Section icon priority");
        else saveConfigPath(["sections", index, "iconPriority"], list, "Section icon priority");
      } else if (choice === "highlightActive") {
        const v = await chooseBool(
          "Highlight active model",
          s.highlightActive !== false,
          "Show the active icon and bold/accent name in this section"
        );
        if (v !== undefined) saveConfigPath(["sections", index, "highlightActive"], v, "Highlight active");
      } else if (choice === "showEmpty") {
        const v = await chooseBool("Show empty section", s.showEmpty === true);
        if (v !== undefined) saveConfigPath(["sections", index, "showEmpty"], v, "Show empty");
      } else if (choice === "up" || choice === "down") {
        const target = choice === "up" ? index - 1 : index + 1;
        if (target < 0 || target >= sections.length) {
          showToast(choice === "up" ? "Already first" : "Already last", "info");
          continue;
        }
        const next = sections.map((item: any) => ({ ...item }));
        const tmp = next[index];
        next[index] = next[target];
        next[target] = tmp;
        if (saveConfigPath(["sections"], next, "Section order")) return;
      } else if (choice === "position") {
        const v = await promptNumber({
          title: "Section position",
          description: `1 = top, ${sections.length} = bottom`,
          current: index + 1,
          min: 1,
          max: sections.length,
          integer: true,
        });
        if (v === undefined) continue;
        const target = v - 1;
        if (target === index) {
          showToast(`Already at position ${v}`, "info");
          continue;
        }
        const next = sections.map((item: any) => ({ ...item }));
        const [moved] = next.splice(index, 1);
        next.splice(target, 0, moved);
        if (saveConfigPath(["sections"], next, "Section order")) return;
      } else if (choice === "delete") {
        const ok = await d.confirm({
          title: `Delete section "${s.title}"?`,
          message: "This removes the section from your config; the underlying list is not deleted.",
          label: { confirm: "Delete", cancel: "Cancel" },
        });
        if (!ok) continue;
        const next = sections.filter((_: any, idx: number) => idx !== index).map((item: any) => ({ ...item }));
        saveConfigPath(["sections"], next, "Section delete");
        return;
      }
    }
  };

  const menuSections = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") return;
    while (true) {
      const c = config();
      const choice = await d.select({
        title: "Settings — Lists & sections",
        options: [
          { title: `Favorites list: ${c.favoritesList}`, value: "__favorites", description: "Custom list managed by /go-models favorite" },
          { title: `Custom lists (${Object.keys(c.lists).length})`, value: "__lists", description: "Create, edit, rename or delete custom model lists" },
          { title: "+ Add section…", value: "__addSection", description: "Append a built-in or custom list section" },
          ...c.sections.map((s: any, index: number) => ({
            title: `${index + 1}. ${s.title}`,
            value: `section:${index}`,
            description: `list ${s.list}${s.limit ? ` · limit ${s.limit}` : ""}${s.collapsed ? " · collapsed" : ""}`,
          })),
          { title: "← Back", value: "__back" },
        ],
      });
      if (!choice || choice === "__back") return;
      if (choice === "__favorites") {
        const names = Object.keys(c.lists);
        const options: { title: string; value: string; description?: string }[] = names.map((name) => ({
          title: name,
          value: name,
          description: `${c.lists[name]?.length ?? 0} models`,
        }));
        if (!names.includes(c.favoritesList)) {
          options.unshift({ title: c.favoritesList, value: c.favoritesList, description: "Current (not created yet)" });
        }
        options.push({ title: "+ New list name…", value: "__new", description: "Create a new custom list for favorites" });
        const v = await chooseValue("Favorites list", options, c.favoritesList);
        if (!v) continue;
        if (v === "__new") {
          const name = await promptText({
            title: "New favorites list name",
            validate: (text) => {
              if (BUILTIN_LISTS.includes(text)) return `"${text}" is a built-in list name`;
              if (Object.prototype.hasOwnProperty.call(c.lists, text)) return `List "${text}" already exists`;
              return true;
            },
          });
          if (name === undefined) continue;
          saveConfigPath(["lists", name], [], "New favorites list");
          saveConfigPath(["favoritesList"], name, "Favorites list");
        } else {
          saveConfigPath(["favoritesList"], v, "Favorites list");
          if (!Object.prototype.hasOwnProperty.call(c.lists, v)) {
            saveConfigPath(["lists", v], [], "Empty favorites list");
          }
        }
      } else if (choice === "__lists") await menuLists();
      else if (choice === "__addSection") {
        const listOptions = [...BUILTIN_LISTS, ...Object.keys(c.lists)].filter(
          (value, idx, arr) => arr.indexOf(value) === idx
        );
        const list = await chooseValue(
          "Section list",
          listOptions.map((value) => ({
            title: value,
            value,
            description: BUILTIN_LISTS.includes(value) ? "Built-in list" : "Custom list",
          }))
        );
        if (!list) continue;
        const defaultTitle = BUILTIN_TITLES[list] || list;
        const title = await promptText({
          title: "Section title",
          description: "Header text in the sidebar",
          current: defaultTitle,
          allowEmpty: false,
        });
        if (title === undefined) continue;
        const nextSections = [...c.sections, { list, title }];
        saveConfigPath(["sections"], nextSections, "Add section");
      } else if (String(choice).startsWith("section:")) await openSectionEditor(Number(String(choice).slice("section:".length)));
    }
  };

  const openSettings = async () => {
    const d = getDialog();
    if (!d || typeof d.select !== "function") {
      showToast("Settings dialogs are not available in this host", "warning");
      return;
    }
    while (true) {
      const c = config();
      const choice = await d.select({
        title: "Go Models — Settings",
        options: [
          { title: "Plan & limits", value: "plan", description: `plan ${c.plan} · baseline ${c.baseline} · refresh ${c.refreshMinutes}m` },
          { title: "Pricing", value: "pricing", description: `weights in×${c.pricing.inputWeight} out×${c.pricing.outputWeight} · peak ${c.pricing.peak} · context ${c.pricing.contextTokens ?? "off"}` },
          { title: "Display", value: "display", description: `names ≤${c.name.maxChars} · ${c.name.truncate} · active bold ${c.name.activeBold ? "on" : "off"}` },
          { title: "Icons", value: "icons", description: `${c.icons.mode} · priority ${c.icons.priority.join(" > ") || "(none)"}` },
          { title: "Colors & palettes", value: "colors", description: `${c.colors.palette} palette · ${c.colors.paletteScale} scale` },
          { title: "History & alerts", value: "history", description: `changes ${c.history.changedWithinDays}d · keep ${c.history.retentionDays}d` },
          { title: "Lists & sections", value: "sections", description: `${c.sections.length} sections · ${Object.keys(c.lists).length} custom lists` },
          { title: "Reset to defaults", value: "reset", description: "Remove all overrides from the config file (comments are kept)" },
          { title: "Show config path", value: "path", description: resolveConfigPath() },
          { title: "← Close", value: "__close" },
        ],
      });
      if (!choice || choice === "__close") return;
      if (choice === "plan") await menuPlan();
      else if (choice === "pricing") await menuPricing();
      else if (choice === "display") await menuDisplay();
      else if (choice === "icons") await menuIcons();
      else if (choice === "colors") await menuColors();
      else if (choice === "history") await menuHistory();
      else if (choice === "sections") await menuSections();
      else if (choice === "reset") {
        const ok = await d.confirm({
          title: "Reset Go Models config?",
          message: "Remove every override from go-models.jsonc and return to built-in defaults. Comments stay in the file.",
          label: { confirm: "Reset", cancel: "Cancel" },
        });
        if (!ok) continue;
        try {
          reloadConfigSignals(resetConfigFile(resolveConfigPath()));
          scheduleNext();
          showToast("Config reset to defaults", "success");
        } catch (err: any) {
          showToast(`Reset failed: ${err?.message ?? String(err)}`, "error");
        }
      } else if (choice === "path") {
        showToast(resolveConfigPath(), "info", "Go Models config path");
      }
    }
  };

  const openInsights = () => {
    const current = context.ui.panel.current?.();
    if (current?.name === INSIGHTS_PANEL_NAME) {
      context.ui.panel.close();
      return;
    }
    if (!context.ui.panel.open(INSIGHTS_PANEL_NAME)) {
      showToast("Open a session first, then run /go-models insights", "warning");
    }
  };

  const openMenu = async () => {
    const dialog = context.ui.dialog;
    if (!dialog || typeof dialog.select !== "function") {
      showToast(`${statusMessage()}\nUsage: ${USAGE}`, "info");
      return;
    }
    const count = Object.keys(state().models ?? {}).length;
    const choice = await dialog.select<string>({
      title: `Go Models — ${count} models`,
      options: [
        {
          title: "Refresh now",
          value: "refresh",
          description: "Reload config and fetch the Go model catalog now",
        },
        {
          title: "Toggle sidebar panel",
          value: "toggle",
          description: store().visible !== false ? "Hide the sidebar panel" : "Show the sidebar panel",
        },
        {
          title: `Manage favorites (${favoritesListName()})`,
          value: "favorite",
          description: "Toggle favorite models with a searchable picker",
        },
        {
          title: "Insights…",
          value: "insights",
          description: "Open the Insights panel: changes, new models, summary, details",
        },
        {
          title: "Settings…",
          value: "settings",
          description: "Edit plan, display, icons, colors, history, lists and sections",
        },
        {
          title: "Status",
          value: "status",
          description: "Model counts, last refresh time and config warnings",
        },
        {
          title: "Help / usage",
          value: "help",
          description: "List all /go-models commands and the config path",
        },
      ],
    });
    if (choice === "refresh") await manualRefresh();
    else if (choice === "toggle") toggleVisible();
    else if (choice === "favorite") await openListPicker(favoritesListName());
    else if (choice === "insights") openInsights();
    else if (choice === "settings") await openSettings();
    else if (choice === "status") showToast(statusMessage(), "info");
    else if (choice === "help") showHelp();
  };

  const runSlash = async (input?: string) => {
    const arg = parseCommandInput(input);
    if (arg === "" || arg === "menu") {
      await openMenu();
      return;
    }
    const parts = arg.split(/\s+/).filter(Boolean);
    const command = parts[0] ?? "";
    const target = parts.slice(1).join(" ");
    if (command === "insights" || command === "insight") {
      openInsights();
      return;
    }
    if (command === "favorite" || command === "favorites" || command === "fav") {
      const listName = favoritesListName();
      if (!target) {
        await openListPicker(listName);
        return;
      }
      const models = Object.values(state().models ?? {});
      const match = models.find((m: any) => String(m.id).toLowerCase() === target.toLowerCase());
      if (!match) {
        showToast(`Unknown model id "${target}". Try /go-models favorite for the picker.`, "warning");
        return;
      }
      toggleListModel(listName, match.id, true);
      return;
    }
    if (arg === "refresh" || arg === "reload") {
      await manualRefresh();
      return;
    }
    if (arg === "toggle") {
      toggleVisible();
      return;
    }
    if (arg === "settings" || arg === "config") {
      await openSettings();
      return;
    }
    if (arg === "status") {
      showToast(statusMessage(), "info");
      return;
    }
    if (arg === "help" || arg === "?" || arg === "-h" || arg === "--help") {
      showHelp();
      return;
    }
    showToast(`Unknown "${arg}". Usage: ${USAGE} (or /go-models for the menu)`, "warning");
  };

  context.keymap.layer(() => ({
    mode: "global",
    commands: [
      {
        id: "go-model-limits.command",
        title: "Go Models",
        description: "Open menu; arguments: status | refresh | toggle | favorite [id] | insights | settings | help",
        group: "Go Models",
        slash: { name: "go-models", arguments: true as const },
        run: runSlash,
      },
      {
        id: "go-model-limits.refresh",
        title: "Go Models: Refresh",
        group: "Go Models",
        palette: true as const,
        run: async () => {
          await manualRefresh();
        },
      },
      {
        id: "go-model-limits.toggle",
        title: "Go Models: Toggle sidebar panel",
        group: "Go Models",
        palette: true as const,
        run: () => {
          toggleVisible();
        },
      },
      {
        id: "go-model-limits.settings",
        title: "Go Models: Settings",
        group: "Go Models",
        palette: true as const,
        run: async () => {
          await openSettings();
        },
      },
      {
        id: "go-model-limits.insights",
        title: "Go Models: Insights",
        group: "Go Models",
        palette: true as const,
        run: () => {
          openInsights();
        },
      },
    ],
  }));

  context.ui.slot({
    append: "sidebar.content",
    render: () => (
      <Show when={store().visible !== false}>
        <Sidebar
          context={context}
          config={config}
          state={state}
          loading={loading}
          error={error}
          warnings={warnings}
          store={store}
          update={update}
          expanded={expanded}
          updateExpanded={updateExpanded}
        />
      </Show>
    ),
  });

  context.ui.slot({
    append: "session.panel",
    render: (panel: any) => (
      <Show when={panel.name === INSIGHTS_PANEL_NAME}>
        <InsightsPanel
          context={context}
          panel={panel}
          config={config}
          state={state}
          error={error}
          warnings={warnings}
          onRefresh={() => {
            void refresh({ announce: false });
          }}
        />
      </Show>
    ),
  });

  void refresh({ announce: false }).then(() => scheduleNext());

  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
  };
};

const plugin = {
  id: "go-model-limits",
  setup,
};

export default plugin;
