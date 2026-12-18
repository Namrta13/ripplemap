// Word lists for the made-up workspace. Every package name is built from these, so no
// name belongs to a real package. Library names are scoped; app names are not.

export const SCOPE = "@quillmoor";

/** Base libraries everything else leans on. */
export const CORE_NAMES = [
  "tokens", "utils", "dates", "money", "http", "events", "store", "logger", "flags", "theme",
  "i18n", "forms-core", "validators", "router-core", "storage", "units", "colors", "text", "ids",
  "cache",
] as const;

/** Shared UI pieces. Also the second half of wrapper names. */
export const UI_NAMES = [
  "button", "card", "table", "grid", "modal", "drawer", "tabs", "menu", "tooltip", "badge",
  "avatar", "toast", "select", "combobox", "datepicker", "slider", "toggle", "checkbox", "radio",
  "stepper", "pager", "breadcrumb", "banner", "chip", "list", "tree", "panel", "splitter",
  "upload", "search-box", "rating", "progress", "skeleton", "timeline", "calendar", "chart-frame",
  "map-frame", "layout", "header", "footer",
] as const;

/** Made-up business areas, used for wrappers and apps. */
export const AREAS = [
  "orders", "rentals", "harbor", "orchard", "bakery", "ferry", "studio", "garden", "library",
  "kiosk", "workshop", "market", "depot", "cinema", "gallery", "festival", "hostel", "bikes",
  "pantry", "tailor", "pottery", "florist", "aquarium", "choir", "laundry",
] as const;

/** The second half of app names. */
export const APP_PAGES = [
  "admin", "portal", "desk", "board", "planner", "checkout", "catalog", "tracker", "inbox",
  "console",
] as const;

/** Packages from outside the workspace that some manifests name. They are never generated. */
export const EXTERNALS = {
  "react": "^19.0.0",
  "rxjs": "^7.8.0",
} as const;

export const FUNCTION_VERBS = ["format", "parse", "create", "read", "merge", "check", "build", "describe"] as const;
export const INTERFACE_SUFFIXES = ["Options", "Props", "State", "Config"] as const;
export const CONST_SUFFIXES = ["DEFAULTS", "LIMIT", "KIND", "LABEL"] as const;
export const OPTIONAL_FIELDS = ["size", "tone", "hint", "order", "group", "note"] as const;

export function pascal(name: string): string {
  return name
    .replace(/^@[^/]+\//, "")
    .split(/[-_/]/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join("");
}

export function upperSnake(name: string): string {
  return name
    .replace(/^@[^/]+\//, "")
    .split(/[-_/]/)
    .filter(Boolean)
    .map((w) => w.toUpperCase())
    .join("_");
}
