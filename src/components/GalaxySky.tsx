import React, { useLayoutEffect, useRef } from "react";
import type { SkyView } from "../utils/sierpinskiConfig";
import type { GalaxyLayout } from "../utils/galaxyPlaces";
import { HEX_ZOOM, type SkyFlight } from "../utils/sierpinskiTransition";

const colors = ["#deddf2", "#c2dfe8", "#f2dabe"];
const hex = new Path2D("M1 0 .5 .866H-.5L-1 0l.5-.866h1Z");
// The outer map is the frame, not a tile. Hawaii is layer 1, the Midwest
// photos are layer 2, and the photos inside West Coast → California are layer 3.
// The largest star in a band has diameter 2 * 3.5 / 700 at ratio 1.
const maxRatio = (0.5 * 0.9 / HEX_ZOOM ** 3) / (2 * 3.5 / 700);
function visibility(ratio: number) {
  return Math.max(0, Math.min(1, (ratio - 1 / 9) * 2.4, (maxRatio - ratio) / (maxRatio / 2)));
}

// Every cell owns one star. Hashing its address rather than advancing a global
// random sequence keeps it fixed regardless of viewport, culling or route.
function hash(x: number, y: number, salt: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

// Bake a large repeating patch per depth/detail band. During a flight the
// camera scales and shifts the patch, not thousands of individual paths.
const tileCells = 32, cellPixels = 24;
const patchCells = 8;
const patches = new Map<number, Path2D[]>();
// Reuse geometry, not pixels, for stars large enough to see their six edges.
function vectorPatch(seed: number, x: number, y: number, density: number) {
  const wrap = (v: number) => ((v % tileCells) + tileCells) % tileCells;
  const u = wrap(x), v = wrap(y), key = (seed * tileCells + u) * tileCells + v;
  const cached = patches.get(key);
  if (cached) return cached;
  const paths = colors.map(() => new Path2D());
  for (let i = 0; i < patchCells; i++) for (let j = 0; j < patchCells; j++) {
    const a = hash(u + i, v + j, seed), b = hash(u + i, v + j, seed + 1), c = hash(u + i, v + j, seed + 2);
    const r = (0.9 + c * c * 2.6) * density / 700;
    paths[Math.floor(c * colors.length)].addPath(hex, new DOMMatrix([r, 0, 0, r, i + a, j + b]));
  }
  patches.set(key, paths);
  return paths;
}
const tiles = new Map<number, HTMLCanvasElement>();
// Only bridge the unmount/mount of one navigation commit, not later visits.
let previousDetail: { view: SkyView; canvases: HTMLCanvasElement[] } | undefined;
function starTile(band: number, near: boolean) {
  const seed = (band % 4) * 11 + (near ? 101 : 2);
  const cached = tiles.get(seed);
  if (cached) return cached;
  const tile = document.createElement("canvas");
  tile.width = tile.height = tileCells * cellPixels;
  const ctx = tile.getContext("2d")!;
  // Include wrapped neighbors so stars cut by a tile edge join seamlessly.
  for (let x = -1; x <= tileCells; x++) for (let y = -1; y <= tileCells; y++) {
    const i = (x + tileCells) % tileCells, j = (y + tileCells) % tileCells;
    const a = hash(i, j, seed), b = hash(i, j, seed + 1), c = hash(i, j, seed + 2);
    const r = (0.9 + c * c * 2.6) * cellPixels * (near ? 8 : 13) / 700;
    ctx.setTransform(r, 0, 0, r, (x + a) * cellPixels, (y + b) * cellPixels);
    ctx.fillStyle = colors[Math.floor(c * colors.length)];
    ctx.globalAlpha = 0.28 + 0.55 * c;
    ctx.shadowColor = "rgba(176,150,210,.4)";
    ctx.shadowBlur = r * 0.3;
    ctx.fill(hex);
  }
  tiles.set(seed, tile);
  return tile;
}

export default function GalaxySky({ view, places }: { view: SkyView; places: GalaxyLayout }) {
  const ref = useRef<HTMLDivElement>(null);
  const place = places[view.system];
  // Prepaint the union of all reachable hub viewports, then just slide it.
  const hubs = view.zoom === 1 ? Object.values(places) : [place];
  const dx = Math.min(...hubs.map(p => p.x)) - place.x;
  const dy = Math.min(...hubs.map(p => p.y)) - place.y;
  const spanX = Math.max(...hubs.map(p => p.x)) - place.x - dx;
  const spanY = Math.max(...hubs.map(p => p.y)) - place.y - dy;
  useLayoutEffect(() => {
    const sky = ref.current!;
    const scene = sky.parentElement!;
    const base = Math.round(Math.log(view.zoom) / Math.log(HEX_ZOOM));
    const bands = Array.from({ length: 3 }, (_, i) => {
      const lod = base + i;
      const ratio = view.zoom / HEX_ZOOM ** lod;
      const canvas = document.createElement("canvas");
      canvas.style.cssText = `position:absolute;inset:0;width:100%;height:100%;opacity:${visibility(ratio)}`;
      sky.appendChild(canvas);
      return { canvas, lod, ratio };
    });
    let lastSize = "";
    function paint() {
      const w = sky.clientWidth, h = sky.clientHeight;
      const vw = scene.clientWidth, vh = scene.clientHeight;
      if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      const size = `${w}:${h}:${vw}:${vh}:${dpr}`;
      if (size === lastSize) return;
      lastSize = size;
      const unit = Math.min(vw, vh), zoom = view.zoom;
      for (const { canvas, lod } of bands) {
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (const depth of [0.25, 0.7]) {
          const cx = view.x + place.x * vw / unit;
          const cy = view.y + place.y * vh / unit;
          const cells = (depth === 0.25 ? 13 : 8) * 3 ** lod;
          const step = unit * zoom / cells;
          const ox = vw * (0.5 - Math.min(0, dx)) - cx * cells * step;
          const oy = vh * (0.5 - Math.min(0, dy)) - cy * cells * step;
          const density = depth === 0.25 ? 13 : 8;
          if (step > cellPixels && step * dpr > cellPixels) {
            const span = patchCells * step, seed = (lod % 4) * 11 + (depth === 0.7 ? 101 : 2);
            // Include a cell of padding for hexes crossing the viewport edges.
            for (let x = Math.floor((-ox - step) / span); x <= Math.floor((w - ox + step) / span); x++) {
              for (let y = Math.floor((-oy - step) / span); y <= Math.floor((h - oy + step) / span); y++) {
                const paths = vectorPatch(seed, x * patchCells, y * patchCells, density);
                ctx.setTransform(dpr * step, 0, 0, dpr * step, dpr * (ox + x * span), dpr * (oy + y * span));
                for (let k = 0; k < paths.length; k++) {
                  ctx.globalAlpha = 0.28 + 0.55 * (k + 0.5) / paths.length;
                  ctx.fillStyle = colors[k];
                  ctx.fill(paths[k]);
                }
              }
            }
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            continue;
          }
          const tile = starTile(lod, depth === 0.7);
          const pattern = ctx.createPattern(tile, "repeat")!;
          const scale = step / cellPixels, period = step * tileCells;
          pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, ox % period, oy % period]));
          ctx.globalAlpha = 1;
          ctx.fillStyle = pattern;
          ctx.fillRect(0, 0, w, h);
        }
      }
    }
    // The parent carries the camera transform. Only band opacity changes during
    // flight, with breakpoints on the same timeline as its interpolated scale.
    function fade(event: Event) {
      const { animation, timing, pullbackCenter } = (event as CustomEvent<SkyFlight>).detail;
      const detail = previousDetail;
      if (pullbackCenter && detail?.view.system === view.system && detail.view.zoom === view.zoom * HEX_ZOOM) {
        previousDetail = undefined;
        // Start with the pixels the visitor was looking at, anchored inside
        // the selected hex. The parent sky keeps its normal per-band fades.
        const layer = document.createElement("div");
        layer.setAttribute("aria-hidden", "true");
        layer.style.cssText = `position:absolute;pointer-events:none;width:100%;height:100%;left:${pullbackCenter.x}px;top:${pullbackCenter.y}px;transform:translate(-50%,-50%) scale(${1 / HEX_ZOOM})`;
        layer.append(...detail.canvases);
        sky.after(layer);
        const blend = [{ opacity: 1 }, { offset: .55, opacity: 1 }, { opacity: 0 }];
        const incoming = sky.animate(blend, timing);
        const outgoing = layer.animate(blend.map(k => ({ ...k, opacity: 1 - k.opacity })), timing);
        const release = () => { layer.remove(); incoming.cancel(); outgoing.cancel(); };
        animation.finished.then(release, release);
      }
      for (const { canvas, ratio } of bands) {
        const offsets = [0, ...[1 / 9, 1 / 9 + 1 / 2.4, maxRatio / 2, maxRatio]
          .map(r => (r / ratio - 1) / (HEX_ZOOM - 1)).filter(t => t > 0 && t < 1).sort((a, b) => a - b), 1];
        const fade = canvas.animate(offsets.map(offset => ({ offset, opacity: visibility(ratio * (1 + offset * (HEX_ZOOM - 1))) })), timing);
        if (animation.startTime !== null) fade.startTime = animation.startTime;
      }
    }
    scene.addEventListener("sky-flight", fade);
    const resize = new ResizeObserver(paint);
    resize.observe(sky);
    paint();
    return () => {
      resize.disconnect(); scene.removeEventListener("sky-flight", fade);
      if (view.zoom > 1) {
        const detail = { view, canvases: bands.map(b => b.canvas) };
        previousDetail = detail;
        queueMicrotask(() => { if (previousDetail === detail) previousDetail = undefined; });
      }
      sky.replaceChildren();
    };
  }, [view, dx, dy, place, spanX, spanY]);
  return <div ref={ref} className="galaxy-sky" aria-hidden="true" style={{
    left: `${100 * Math.min(0, dx)}%`, top: `${100 * Math.min(0, dy)}%`,
    width: `${100 * (1 + spanX)}%`, height: `${100 * (1 + spanY)}%`
  }} />;
}