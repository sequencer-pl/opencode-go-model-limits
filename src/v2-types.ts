// Local, type-only mirror of the OpenCode V2 TUI plugin context fields we use.
// Kept independent of the beta @opencode/plugin types so the build stays simple;
// only `import type` is used, so this file is erased at build time.

export type TuiStore<T> = readonly [T | (() => T), (mutation: (draft: T) => void) => Promise<void> | void];

export type TuiToastVariant = "info" | "success" | "warning" | "error";

export type TuiPanelInput = {
  readonly name: string;
  readonly sessionID: string;
  readonly width: number;
  readonly presentation: "panel" | "fullscreen";
  readonly focused: boolean;
  readonly focus: () => void;
  readonly close: () => void;
  readonly toggleFullscreen: () => void;
};

export type TuiSlotClaim =
  | { append: "sidebar.content"; render: (input: { sessionID: string }) => unknown }
  | { append: "session.panel"; render: (input: TuiPanelInput) => unknown };

export type TuiV2Context = {
  theme: Record<string, any>;
  keymap: {
    layer: (factory: () => unknown) => unknown;
  };
  ui: {
    slot: (claim: TuiSlotClaim) => () => void;
    toast: {
      show: (options: {
        title?: string;
        message: string;
        variant?: TuiToastVariant;
        duration?: number;
      }) => void;
    };
    model: {
      current: () => { providerID?: string; modelID?: string; variant?: string } | undefined;
    };
    dialog?: {
      select: <T>(options: {
        title: string;
        placeholder?: string;
        current?: T;
        options: readonly { title: string; value: T; description?: string; footer?: string }[];
        search?: (
          query: string,
          options: readonly { title: string; value: T; description?: string; footer?: string }[]
        ) => readonly { title: string; value: T; description?: string; footer?: string }[];
      }) => Promise<T | undefined>;
      prompt: (options: {
        title: string;
        description?: string;
        placeholder?: string;
        value?: string;
      }) => Promise<string | undefined>;
      confirm: (options: {
        title: string;
        message: string;
        label?: { confirm?: string; cancel?: string };
      }) => Promise<boolean | undefined>;
      alert: (options: { title: string; message: string }) => Promise<void>;
    };
    panel: {
      open: (name: string, options?: { presentation?: "panel" | "fullscreen" }) => boolean;
      close: () => void;
      current: () => { name: string; sessionID: string } | undefined;
    };
  };
  storage: {
    store: <T extends object>(key: string, options: { initial: T }) => TuiStore<T>;
    memory: <T extends object>(key: string, options: { initial: T }) => TuiStore<T>;
  };
};
