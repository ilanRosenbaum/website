import { getFastMode } from "../components/FastModeToggle";
import { flightLabels } from "./mapLabels";
import type { HexagonConfig, HexSection } from "../components/SierpinskiHexagon";

export const HEX_ZOOM = 3;
export type SkyFlight = { animation: Animation; timing: KeyframeAnimationOptions; pullbackCenter?: { x: number; y: number } };
const TRANSITION_DURATION_MS = 2200;

export const motionEnabled = () => !getFastMode() && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function changingControls(scene: Element, other?: HexagonConfig) {
  return Array.from(scene.closest(".hex-viewport")?.querySelectorAll<HTMLElement>("[data-map-control]") || [])
    .filter(el => el.dataset.mapControl === "back" ? !other?.backButton.exists :
      !other?.confusedButton || el.dataset.controlSlot !== (other.backButton.exists ? "2" : "1"));
}

const outgoing = [{ opacity: 1 }, { opacity: 0, offset: .35 }, { opacity: 0 }];
export const arriving = [{ opacity: 0 }, { opacity: 0, offset: .35 }, { opacity: 1, offset: .85 }, { opacity: 1 }];

export type ControlFlight = SkyFlight & { config: HexagonConfig };
export function prepareControls(scene: Element, config: HexagonConfig, animation: Animation, timing: KeyframeAnimationOptions) {
  scene.closest(".hex-viewport")?.dispatchEvent(new CustomEvent<ControlFlight>("map-controls-flight", { detail: { config, animation, timing } }));
}

export function fadeGalaxy(source: Element[], incoming: SVGGElement, timing: KeyframeAnimationOptions) {
  return [...source.map(el => el.animate(outgoing, timing)), incoming.animate(arriving, timing)];
}

function fadeHex(source: SVGTextElement[], incoming: SVGGElement, timing: KeyframeAnimationOptions, controls: HTMLElement[], destinationHasBack: boolean) {
  const remaining = new Set(source);
  const animations: Animation[] = [];
  for (const text of Array.from(incoming.querySelectorAll("text"))) {
    const old = source.find(el => remaining.has(el) && el.dataset.hexPath === text.dataset.hexPath && el.textContent === text.textContent);
    if (!old) {
      animations.push(text.animate(arriving, timing));
      continue;
    }
    remaining.delete(old);
    // Interpolate the width *on screen*. A linear scale on the text multiplied
    // by the camera's linear 1→3 scale would swell mid-flight, then shrink.
    const finalWidth = text.getComputedTextLength();
    const ratio = finalWidth > 0 ? old.getComputedTextLength() / finalWidth : 1;
    const sizes = Array.from({ length: 33 }, (_, i) => {
      const t = i / 32, camera = 1 + (HEX_ZOOM - 1) * t;
      const scale = HEX_ZOOM * (ratio + (1 - ratio) * t) / camera;
      return { offset: t, transform: `scale(${scale})` };
    });
    // Scale around the SVG text anchor, not the font's asymmetric ink box.
    text.style.transformBox = "view-box";
    text.style.transformOrigin = `${text.x.baseVal[0].value}px ${text.y.baseVal[0].value}px`;
    animations.push(old.animate([{ opacity: 0 }, { opacity: 0 }], { ...timing, fill: "both" }),
      text.animate(sizes, timing));
  }
  for (const el of Array.from(remaining)) animations.push(el.animate(outgoing, timing));
  for (const el of controls) {
    const replacedByBack = destinationHasBack && el.dataset.controlSlot === "1" && el.dataset.mapControl === "help";
    animations.push(el.animate(replacedByBack ? arriving.map(k => ({ ...k, opacity: 1 - k.opacity })) : outgoing, timing));
  }
  return animations;
}

export const performTransitionAndRedirect = (hexagonId: number, url: string, navigate?: (url: string) => void, destination?: () => HexagonConfig) => {
  const arrive = () => navigate ? navigate(url) : window.location.assign(url);

  const hexagon = document.querySelector<SVGPolygonElement>(`#hexagon-${hexagonId}`);
  if (hexagon?.ownerSVGElement?.dataset.navTransition === "running") return;
  if (!animateHexZoom(hexagon, false, arrive, destination)) arrive();
};

// Play exactly the same camera and star-band keyframes in either direction.
export function animateHexZoom(hexagon: SVGPolygonElement | null, reverse: boolean, onFinish?: () => void, destination?: () => HexagonConfig) {
  const svg = hexagon?.ownerSVGElement;

  const scene = svg?.closest<HTMLElement>("[data-hex-scene]");
  if (!scene || !svg || !hexagon || !scene.animate || !motionEnabled()) {
    return null;
  }
  svg.dataset.navTransition = "running";

  const frame = scene.getBoundingClientRect();
  // The SVG viewBox uses innerHeight, while the scene can be 100vh tall.
  // Project through the root SVG (not the hover-scaled tile group) to include
  // mobile letterboxing and the system camera's position in screen pixels.
  const target = hexagon.getBBox();
  const matrix = svg.getScreenCTM();
  if (!matrix) {
    delete svg.dataset.navTransition;
    return null;
  }
  const center = new DOMPoint(target.x + target.width / 2, target.y + target.height / 2).matrixTransform(matrix);
  const dx = frame.left + frame.width / 2 - center.x;
  const dy = frame.top + frame.height / 2 - center.y;
  // One camera for the hexes and both star layers; controls stay outside it.
  const timing: KeyframeAnimationOptions = { duration: TRANSITION_DURATION_MS, easing: "ease-in-out",
    direction: reverse ? "reverse" : "normal", fill: reverse ? "backwards" : "forwards" };
  const flight = scene.animate([
    { transform: "translate(0, 0) scale(1)" },
    { transform: `translate(${dx * HEX_ZOOM}px, ${dy * HEX_ZOOM}px) scale(${HEX_ZOOM})` }
  ], timing);
  const config = destination?.();
  const selected = hexagon.closest<SVGGElement>("[data-map-branch]");
  const source = Array.from(svg.querySelectorAll("text")).filter(text => {
    const branch = text.closest("[data-map-branch]");
    return !selected || !branch || branch === selected;
  });
  const layer = config && flightLabels(svg, config, target.x + target.width / 2,
    target.y + target.height / 2, 1 / HEX_ZOOM, hexagon.dataset.hexPath);
  const fades = layer && config ? fadeHex(source, layer, timing, changingControls(scene, config), config.backButton.exists) : [];
  // Remote systems sit outside the map SVG. Fade the entire marker (tiles,
  // arrow and title) on the same timeline; hidden scenery stays untouched.
  scene.querySelectorAll("a.galaxy-system").forEach(marker => {
    fades.push(marker.animate(outgoing, timing));
  });
  if (config) {
    if (selected) svg.querySelectorAll("[data-map-branch]").forEach(branch => {
      if (branch !== selected) fades.push(branch.animate(outgoing, timing));
    });
    (selected || svg).querySelectorAll<SVGPolygonElement>("[data-painted-section]").forEach(tile => {
      const [branch, ...path] = tile.dataset.paintedSection!.split("-");
      const section = path.pop() as HexSection | undefined;
      const node = path.reduce<HexagonConfig | undefined>((parent, key) => parent?.config?.[key], config);
      if (branch === hexagon.dataset.hexPath && section && node?.targetLevels[section] === Number(tile.dataset.paintedLevel)) return;
      fades.push(tile.animate(outgoing.map(frame => ({ ...frame, opacity: frame.opacity * Number(tile.getAttribute("opacity")) })), timing));
    });
  }
  if (config) prepareControls(scene, config, flight, timing);
  const clean = () => {
    fades.forEach(fade => fade.cancel());
    layer?.remove();
  };
  flight.oncancel = clean;
  scene.dispatchEvent(new CustomEvent<SkyFlight>("sky-flight", { detail: { animation: flight, timing,
    pullbackCenter: reverse ? { x: center.x - frame.left, y: center.y - frame.top } : undefined } }));
  flight.onfinish = () => {
    if (reverse) clean();
    delete svg.dataset.navTransition;
    if (scene.isConnected) onFinish?.();
  };
  return flight;
}
