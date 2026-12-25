/** @jsxImportSource @opentui/solid */
import type { RGBA } from "@opentui/core";
import { Show, createMemo, createSignal } from "solid-js";
import {
  buildSections,
  clipText,
  fetchGoModels,
  applyFetch,
  formatChangeValue,
  formatClock,
  loadConfig,
  loadState,
  parseCommandInput,
  readStoreValue,
  resolveConfigPath,
  resolveStatePath,
  saveState,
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
    if (col === "limit") values.push(row.limitText);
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
  const nameColor = row.active ? palette.active : row.missing ? palette.warn : palette.name;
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
          when={row.active && iconOptions.activeBold}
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
  const sections = createMemo(() =>
    buildSections({
      state: props.state(),
      config: props.config(),
      activeModel: props.context.ui.model.current(),
      now: Date.now(),
    })
  );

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

  const USAGE = "/go-models [status | refresh | toggle | help]";

  const showHelp = () => {
    const lines = [
      "/go-models (no arguments) — open the action menu",
      "/go-models status — model counts, last refresh, config warnings",
      "/go-models refresh — reload config and fetch the catalog now",
      "/go-models toggle — show or hide the sidebar panel",
      "/go-models help — this help",
      `Config: ${resolveConfigPath()}`,
    ];
    showToast(lines.join("\n"), "info", "Go Models help");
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
    else if (choice === "status") showToast(statusMessage(), "info");
    else if (choice === "help") showHelp();
  };

  const runSlash = async (input?: string) => {
    const arg = parseCommandInput(input);
    if (arg === "" || arg === "menu") {
      await openMenu();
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
        description: "Open menu; arguments: status | refresh | toggle | help",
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
