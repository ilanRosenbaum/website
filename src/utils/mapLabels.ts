import { COLORS } from "../Constants";
import { HEX_SECTION_ORDER, type HexagonConfig } from "../components/SierpinskiHexagon";

const ns = "http://www.w3.org/2000/svg";
let haloId = 0;
// One font-relative halo for every map title, including the galaxy callouts.
const haloScale = .25;
const haloOpacity = .5;
const haloLayers = [
  { radius: .14, rgb: "88,45,112", alpha: 1 },
  { radius: .18, rgb: "88,45,112", alpha: 1 },
  { radius: .22, rgb: "88,45,112", alpha: 1 },
  { radius: .4, rgb: "88,45,112", alpha: .95 },
  { radius: .62, rgb: "67,35,82", alpha: .8 }
];

// SVG filter primitives work on SVG text in older WebKit where CSS text-shadow
// can disappear during a transform. Share a filter across equal-size labels.
export function titleHalo(text: SVGTextElement) {
  const svg = text.ownerSVGElement!;
  const em = parseFloat(getComputedStyle(text).fontSize);
  let defs = svg.querySelector<SVGDefsElement>("defs[data-title-halos]");
  if (!defs) {
    defs = document.createElementNS(ns, "defs");
    defs.setAttribute("data-title-halos", "");
    svg.insertBefore(defs, svg.firstChild);
  }
  let filter = defs.querySelector<SVGFilterElement>(`filter[data-em="${em}"]`);
  if (!filter) {
    filter = document.createElementNS(ns, "filter");
    filter.id = `map-halo-${++haloId}`;
    filter.dataset.em = String(em);
    // The widest blur has σ < .08em. Leave generous ink padding without
    // requesting a six-by-six-label filter surface as the camera scales up.
    filter.setAttribute("x", "-50%"); filter.setAttribute("width", "200%");
    filter.setAttribute("y", "-50%"); filter.setAttribute("height", "200%");
    filter.setAttribute("color-interpolation-filters", "sRGB");
    filter.innerHTML = haloLayers.map(({ radius, rgb, alpha }, i) =>
      `<feGaussianBlur in="SourceAlpha" stdDeviation="${em * radius * haloScale / 2}" result="blur"/><feFlood flood-color="rgb(${rgb})" flood-opacity="${alpha}"/><feComposite in2="blur" operator="in" result="halo${i}"/>`
    ).join("") + '<feMerge>' + haloLayers.map((_, i) => `<feMergeNode in="halo${i}"/>`).reverse().join("") + '</feMerge>'
      + `<feComponentTransfer result="glow"><feFuncA type="linear" slope="${haloOpacity}"/></feComponentTransfer>`
      + '<feMerge><feMergeNode in="glow"/><feMergeNode in="SourceGraphic"/></feMerge>';
    defs.appendChild(filter);
  }
  text.setAttribute("filter", `url(#${filter.id})`);
}

export function mapLabel(parent: SVGElement, x: number, y: number, caption: string | undefined,
  size: string, color: string, kind: "section" | "title" | "primary" | "system", path: string) {
  if (!caption) return;
  const text = document.createElementNS(ns, "text");
  text.textContent = caption;
  text.dataset.hexPath = path;
  text.setAttribute("x", String(x));
  text.setAttribute("y", String(y));
  text.setAttribute("text-anchor", "middle");
  text.setAttribute("dominant-baseline", "middle");
  text.setAttribute("fill", color);
  text.style.fontSize = size;
  text.setAttribute("class", kind === "section" ? "map-caption" :
    `map-title${kind !== "title" ? " map-title-primary" : ""}${kind === "system" ? " map-title-system" : ""}`);
  parent.appendChild(text);
  titleHalo(text);
}

export const defaultTitleSize = "max(1.8vw, 1.8vh)";

// Render only the destination's text, in settled-map units. Its parent scales
// with the camera: at the handoff one label unit is one destination SVG unit.
export function flightLabels(svg: SVGSVGElement, config: HexagonConfig, x: number, y: number, scale: number, path = "", system = false) {
  const layer = document.createElementNS(ns, "g");
  layer.setAttribute("transform", `translate(${x} ${y}) scale(${scale})`);
  layer.setAttribute("aria-hidden", "true");
  layer.style.pointerEvents = "none";
  function draw(node: HexagonConfig, cx: number, cy: number, radius: number, root: boolean, tile: string) {
    HEX_SECTION_ORDER.forEach((section, i) => {
      const angle = i * Math.PI / 3;
      const sx = cx + Math.cos(angle) * radius * 2 / 3, sy = cy + Math.sin(angle) * radius * 2 / 3;
      const child = node.config?.[section];
      const childPath = tile ? `${tile}-${section}` : section;
      if (child) draw(child, sx, sy, radius / 3, false, childPath);
      if (root) mapLabel(layer, sx, sy, node.text[section] || node.text[i + 1], node.textSize || "1.5vw",
        node.textColor || COLORS.BACK_BUTTON_TEXT, "section", childPath);
    });
    mapLabel(layer, cx, cy, node.title, node.titleSize || config.titleSize || defaultTitleSize,
      COLORS.MARKDOWN_TEXT, root ? (system ? "system" : "primary") : "title", tile);
  }
  svg.appendChild(layer);
  draw(config, 0, 0, Math.min(window.innerWidth, window.innerHeight) * .45, true, path);
  return layer;
}