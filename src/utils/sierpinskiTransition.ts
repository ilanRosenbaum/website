import { getFastMode } from "../components/FastModeToggle";

export const HEX_ZOOM = 3;
export type SkyFlight = { animation: Animation; timing: KeyframeAnimationOptions };
const TRANSITION_DURATION_MS = 2200;

export const performTransitionAndRedirect = (hexagonId: number, url: string, navigate?: (url: string) => void) => {
  const arrive = () => navigate ? navigate(url) : window.location.assign(url);

  const hexagon = document.querySelector<SVGPolygonElement>(`#hexagon-${hexagonId}`);
  if (hexagon?.ownerSVGElement?.dataset.navTransition === "running") return;
  if (!animateHexZoom(hexagon, false, arrive)) arrive();
};

// Play exactly the same camera and star-band keyframes in either direction.
export function animateHexZoom(hexagon: SVGPolygonElement | null, reverse: boolean, onFinish?: () => void) {
  const svg = hexagon?.ownerSVGElement;

  const scene = svg?.closest<HTMLElement>("[data-hex-scene]");
  if (!scene || !svg || !hexagon || !scene.animate || getFastMode() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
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
  scene.dispatchEvent(new CustomEvent<SkyFlight>("sky-flight", { detail: { animation: flight, timing } }));
  flight.onfinish = () => {
    delete svg.dataset.navTransition;
    if (scene.isConnected) onFinish?.();
  };
  return flight;
}
