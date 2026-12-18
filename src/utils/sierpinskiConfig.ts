import { parse } from "yaml";
import { isSystem, type SystemId } from "./galaxyPlaces";
import { HexagonConfig, HexSection, HEX_SECTION_ORDER, minConfig } from "../components/SierpinskiHexagon";
import { getSierpinskiYamlSource } from "../config/sierpinski/registry.generated";
import { performTransitionAndRedirect } from "./sierpinskiTransition";
import { parentPath } from "./parentPath";

type HexView = "app" | "page";

type SectionValueMap<T> = Partial<Record<HexSection, T>> & Partial<Record<`${1 | 2 | 3 | 4 | 5 | 6}`, T>>;

interface ActionSpec {
  type: "navigate" | "transition" | "external" | "reload" | "alert" | "noop";
  to?: string;
  url?: string;
  message?: string;
  newTab?: boolean;
}

interface ConfigRef {
  pageId: string;
  view?: HexView;
  overrides?: HexConfigInput;
}

interface PageRefEntry {
  file: string;
}

type PageTree = {
  [key: string]: PageTree | PageEntry | PageRefEntry;
};

interface HexConfigInput extends Partial<Omit<HexagonConfig, "targetLevels" | "text" | "config" | "actions" | "backButton" | "confusedButton">> {
  extends?: string[];
  targetLevels?: SectionValueMap<number>;
  text?: SectionValueMap<string>;
  backButton?: Partial<HexagonConfig["backButton"]>;
  confusedButton?: Partial<NonNullable<HexagonConfig["confusedButton"]>>;
  actions?: Partial<Record<HexSection | "default", ActionSpec>>;
  configRefs?: Partial<Record<HexSection, ConfigRef>>;
}

interface PageEntry extends HexConfigInput {
  shared?: HexConfigInput;
  app?: HexConfigInput;
  page?: HexConfigInput;
}

interface HomeRoot {
  presetsFile?: string;
  presets?: Record<string, HexConfigInput>;
  pages: PageTree;
}

let homeConfig: HomeRoot | undefined;
let pageEntries: ReturnType<typeof flattenPageTree>;
const yamlDocumentCache = new Map<string, unknown>();

function normalizeSectionKey(sectionKey: string): HexSection | null {
  if ((HEX_SECTION_ORDER as string[]).includes(sectionKey)) {
    return sectionKey as HexSection;
  }

  const numericSection = Number(sectionKey);
  if (Number.isInteger(numericSection) && numericSection >= 1 && numericSection <= 6) {
    return HEX_SECTION_ORDER[numericSection - 1];
  }

  return null;
}

function normalizeTargetLevels(targetLevels?: SectionValueMap<number>): Record<HexSection, number> {
  const normalizedLevels = { ...minConfig.targetLevels };
  if (!targetLevels) {
    return normalizedLevels;
  }

  Object.entries(targetLevels).forEach(([sectionKey, level]) => {
    const section = normalizeSectionKey(sectionKey);
    if (section !== null && typeof level === "number") {
      normalizedLevels[section] = level;
    }
  });

  return normalizedLevels;
}

function normalizeText(text?: SectionValueMap<string>): HexagonConfig["text"] {
  const normalizedText: HexagonConfig["text"] = {};
  if (!text) {
    return normalizedText;
  }

  Object.entries(text).forEach(([sectionKey, value]) => {
    const section = normalizeSectionKey(sectionKey);
    if (section !== null && typeof value === "string") {
      normalizedText[section] = value;
    }
  });

  return normalizedText;
}

function mergeHexConfigInput(base: HexConfigInput, override: HexConfigInput): HexConfigInput {
  return {
    ...base,
    ...override,
    targetLevels: {
      ...(base.targetLevels || {}),
      ...(override.targetLevels || {})
    },
    text: {
      ...(base.text || {}),
      ...(override.text || {})
    },
    styles: {
      ...(base.styles || {}),
      ...(override.styles || {})
    },
    images: {
      ...(base.images || {}),
      ...(override.images || {})
    },
    backButton: {
      ...(base.backButton || {}),
      ...(override.backButton || {})
    },
    confusedButton: {
      ...(base.confusedButton || {}),
      ...(override.confusedButton || {})
    },
    actions: {
      ...(base.actions || {}),
      ...(override.actions || {})
    },
    configRefs: {
      ...(base.configRefs || {}),
      ...(override.configRefs || {})
    }
  };
}

function loadHomeConfig(): HomeRoot {
  if (homeConfig) return homeConfig;
  const root = loadYamlDocument("home.yml") as HomeRoot;
  if (root.presetsFile) {
    const doc = loadYamlDocument(root.presetsFile) as Pick<HomeRoot, "presets">;
    root.presets = { ...doc.presets, ...root.presets };
  }
  pageEntries = flattenPageTree(root.pages);
  return homeConfig = root;
}

function loadYamlDocument(relativePath: string): unknown {
  const normalizedPath = relativePath.replace(/^\/+/, "");
  if (yamlDocumentCache.has(normalizedPath)) {
    return yamlDocumentCache.get(normalizedPath)!;
  }

  const parsed = parse(getSierpinskiYamlSource(normalizedPath));
  yamlDocumentCache.set(normalizedPath, parsed);
  return parsed;
}

function isPageRefEntry(entry: PageEntry | PageRefEntry): entry is PageRefEntry {
  return typeof (entry as PageRefEntry).file === "string";
}

function isPageEntry(entry: unknown): entry is PageEntry {
  if (!entry || typeof entry !== "object") {
    return false;
  }

  const candidate = entry as Record<string, unknown>;
  return (
    Object.prototype.hasOwnProperty.call(candidate, "shared") ||
    Object.prototype.hasOwnProperty.call(candidate, "app") ||
    Object.prototype.hasOwnProperty.call(candidate, "page") ||
    Object.prototype.hasOwnProperty.call(candidate, "extends") ||
    Object.prototype.hasOwnProperty.call(candidate, "targetLevels") ||
    Object.prototype.hasOwnProperty.call(candidate, "text") ||
    Object.prototype.hasOwnProperty.call(candidate, "configRefs") ||
    Object.prototype.hasOwnProperty.call(candidate, "actions")
  );
}

function flattenPageTree(
  node: PageTree,
  prefix: string = "",
  out: Record<string, PageEntry | PageRefEntry> = {}
): Record<string, PageEntry | PageRefEntry> {
  Object.entries(node || {}).forEach(([key, value]) => {
    if (!value || typeof value !== "object") {
      return;
    }

    const pageId = prefix ? `${prefix}/${key}` : key;

    if (isPageRefEntry(value as PageEntry | PageRefEntry) || isPageEntry(value)) {
      out[pageId] = value as PageEntry | PageRefEntry;
    }

    const childTree: PageTree = {};
    Object.entries(value as Record<string, unknown>).forEach(([childKey, childValue]) => {
      if (["file", "shared", "app", "page", "extends", "targetLevels", "text", "configRefs", "actions", "styles", "images", "backButton", "confusedButton"].includes(childKey)) {
        return;
      }

      if (childValue && typeof childValue === "object") {
        childTree[childKey] = childValue as PageTree;
      }
    });

    if (Object.keys(childTree).length > 0) {
      flattenPageTree(childTree, pageId, out);
    }
  });

  return out;
}

function getBasePageInput(entry: PageEntry): HexConfigInput {
  const { shared: _shared, app: _app, page: _page, ...base } = entry;
  return base;
}

function loadPageEntry(pageId: string): PageEntry {
  const rawEntry = pageEntries[pageId];
  if (!rawEntry) {
    throw new Error(`Unknown Sierpinski page id: ${pageId}`);
  }

  if (isPageRefEntry(rawEntry)) {
    const parsed = loadYamlDocument(rawEntry.file) as PageEntry;
    return parsed || {};
  }

  return rawEntry;
}

function buildViewInput(entry: PageEntry, view: HexView): HexConfigInput {
  const base = getBasePageInput(entry);
  const shared = entry.shared || {};
  const specific = entry[view] || {};

  let merged = mergeHexConfigInput(base, shared);
  merged = mergeHexConfigInput(merged, specific);
  return merged;
}

function resolveWithExtends(root: HomeRoot, input?: HexConfigInput): HexConfigInput {
  const source = input || {};
  const extendsList = source.extends || [];
  let merged: HexConfigInput = {};

  extendsList.forEach((presetName) => {
    const preset = root.presets?.[presetName] || {};
    const presetResolved = resolveWithExtends(root, preset);
    merged = mergeHexConfigInput(merged, presetResolved);
  });

  const withoutExtends: HexConfigInput = { ...source };
  delete withoutExtends.extends;
  return mergeHexConfigInput(merged, withoutExtends);
}

function buildAction(actionSpec: ActionSpec, navigate: (url: string) => void): (hexagonId: number) => void {
  switch (actionSpec.type) {
    case "reload": // Legacy name for internal links in the map YAML.
    case "navigate":
      return () => {
        if (actionSpec.to) navigate(actionSpec.to);
      };
    case "transition":
      return (hexagonId: number) => {
        if (actionSpec.to) {
          const to = actionSpec.to;
          performTransitionAndRedirect(hexagonId, to, navigate, () => loadSierpinskiPageConfig(to.slice(1) || "home", navigate));
        }
      };
    case "external":
      return () => {
        if (!actionSpec.url) {
          return;
        }
        if (actionSpec.newTab === false) {
          window.location.href = actionSpec.url;
          return;
        }
        window.open(actionSpec.url, "_blank", "noopener,noreferrer");
      };
    case "alert":
      return (hexagonId: number) => {
        alert(actionSpec.message || `Hexagon ${hexagonId} clicked!`);
      };
    default:
      return () => {};
  }
}

function resolveConfig(
  root: HomeRoot,
  pageId: string,
  view: HexView,
  navigate: (url: string) => void,
  visited: Set<string> = new Set()
): HexagonConfig {
  const visitKey = `${pageId}:${view}`;
  if (visited.has(visitKey)) {
    throw new Error(`Circular Sierpinski config reference detected: ${visitKey}`);
  }

  const page = loadPageEntry(pageId);

  const viewInput = resolveWithExtends(root, buildViewInput(page, view));
  const nextVisited = new Set(visited);
  nextVisited.add(visitKey);

  const actions: HexagonConfig["actions"] = {};
  Object.entries(viewInput.actions || {}).forEach(([sectionKey, spec]) => {
    if (!spec) {
      return;
    }
    actions[sectionKey] = buildAction(spec, navigate);
  });

  const normalizedConfusedButton = viewInput.confusedButton?.link ? { link: viewInput.confusedButton.link } : undefined;

  const config: HexagonConfig = {
    ...structuredClone(minConfig),
    ...viewInput,
    targetLevels: normalizeTargetLevels(viewInput.targetLevels),
    zoomDestinations: Object.fromEntries(Object.entries(viewInput.actions || {})
      .filter(([, action]) => action?.type === "transition" && action.to)
      .map(([section, action]) => [section, action!.to!])),
    text: normalizeText(viewInput.text),
    styles: {
      ...structuredClone(minConfig.styles),
      ...(viewInput.styles || {})
    },
    images: {
      ...(viewInput.images || {})
    },
    actions,
    backButton: {
      ...structuredClone(minConfig.backButton),
      ...(viewInput.backButton || {})
    },
    confusedButton: normalizedConfusedButton
  };

  if (viewInput.configRefs) {
    const nested: Record<string, HexagonConfig> = {};
    Object.entries(viewInput.configRefs).forEach(([section, ref]) => {
      if (!ref?.pageId) {
        return;
      }

      const nestedView = ref.view || "app";
      const nestedConfig = resolveConfig(root, ref.pageId, nestedView, navigate, nextVisited);
      nested[section] = nestedConfig;
      const overrides = ref.overrides;
      if (!overrides) return;
      // Each slot has a fresh child config; the page cache holds only finished maps.
      for (const key of ["title", "titleSize", "imageId", "textColor", "dropShadow"] as const) {
        if (overrides[key] !== undefined) nestedConfig[key] = overrides[key];
      }
      if (overrides.targetLevels && Object.keys(overrides.targetLevels).length) {
        nestedConfig.targetLevels = normalizeTargetLevels(overrides.targetLevels);
      }
      if (overrides.text && Object.keys(overrides.text).length) nestedConfig.text = normalizeText(overrides.text);
      Object.assign(nestedConfig.images, overrides.images);
      Object.assign(nestedConfig.styles, overrides.styles);
      Object.entries(overrides.actions || {}).forEach(([key, spec]) => {
        if (spec) nestedConfig.actions[key] = buildAction(spec, navigate);
      });
    });

    if (Object.keys(nested).length > 0) {
      config.config = nested;
    }
  }

  return config;
}

const mapsByNavigator = new WeakMap<(url: string) => void, Map<string, HexagonConfig>>();
export function cachedPageConfig(pageId: string, navigate: (url: string) => void) {
  return mapsByNavigator.get(navigate)?.get(pageId);
}
export function loadSierpinskiPageConfig(pageId: string, navigate: (url: string) => void): HexagonConfig {
  let maps = mapsByNavigator.get(navigate);
  if (!maps) mapsByNavigator.set(navigate, maps = new Map());
  const cached = maps.get(pageId);
  if (cached) return cached;
  const config = resolveConfig(loadHomeConfig(), pageId, "page", navigate);
  maps.set(pageId, config);
  return config;
}

export type SkyView = { system: SystemId; x: number; y: number; zoom: number };

// Reconstruct the camera from the actual hex entrances, even for direct visits.
const skyViews = new Map<string, SkyView>();
export function loadSkyView(pageId: string): SkyView {
  const cached = skyViews.get(pageId);
  if (cached) return cached;
  loadHomeConfig();
  const entries = pageEntries;
  const path: number[] = [];
  const seen = new Set<string>();
  let id = pageId;
  while (!isSystem(id) && !seen.has(id)) {
    seen.add(id);
    const page = buildViewInput(loadPageEntry(id), "page");
    const childRoute = `/${id}`;
    const entrance = [page.backButton?.to, parentPath(childRoute)]
      .flatMap(to => {
        if (!to?.startsWith("/")) return [];
        const parent = to.slice(1) || "home";
        if (!Object.prototype.hasOwnProperty.call(entries, parent)) return [];
        const menu = buildViewInput(loadPageEntry(parent), "page");
        const slot = HEX_SECTION_ORDER.findIndex(section => menu.actions?.[section]?.to === childRoute);
        return slot < 0 ? [] : [{ parent, slot }];
      })[0];
    if (!entrance) break;
    path.unshift(entrance.slot);
    id = entrance.parent;
  }
  const view: SkyView = { system: isSystem(id) ? id : "home", x: 0, y: 0, zoom: 1 };
  for (const slot of path) {
    const angle = slot * Math.PI / 3;
    view.x += 0.3 * Math.cos(angle) / view.zoom;
    view.y += 0.3 * Math.sin(angle) / view.zoom;
    view.zoom *= 3;
  }
  skyViews.set(pageId, view);
  return view;
}

export async function loadSierpinskiAppConfig(pageId: string, navigate: (url: string) => void): Promise<HexagonConfig> {
  return resolveConfig(loadHomeConfig(), pageId, "app", navigate);
}
