import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MapNavigate } from "./RouteOrigin";
import { changingControls, fadeGalaxy, motionEnabled, prepareControls } from "../utils/sierpinskiTransition";
import { flightLabels, titleHalo } from "../utils/mapLabels";
import { cachedCover, coverImage, coverPattern, loadCover } from "../utils/mapCovers";
import { HEX_SECTION_ORDER, HexagonConfig } from "./SierpinskiHexagon";
import { loadSierpinskiPageConfig } from "../utils/sierpinskiConfig";
import "./HomeGalaxy.css";
import { systemIds, type SystemId, type GalaxyLayout } from "../utils/galaxyPlaces";
import { COLORS } from "../Constants";
import { missingHexes } from "../utils/sparseHexes";
import { hexPaint } from "../utils/hexPaint";

const hex = "M1 0 .5 .866H-.5L-1 0l.5-.866h1Z";

function GalaxyTitle({ title }: { title: string }) {
  const ref = useRef<SVGTextElement>(null);
  React.useLayoutEffect(() => {
    const text = ref.current!;
    titleHalo(text);
    const observer = new ResizeObserver(() => titleHalo(text));
    observer.observe(text.ownerSVGElement!);
    return () => observer.disconnect();
  }, []);
  return <svg className="system-label" width={`${title.length}ch`} height="1.3em" aria-hidden="true">
    <text ref={ref} className="map-title" x="50%" y="50%" textAnchor="middle" dominantBaseline="middle" fill={COLORS.MARKDOWN_TEXT}>{title}</text>
  </svg>;
}

function Cover({ path, brightness, fallback }: { path: string; brightness?: number; fallback: string }) {
  const id = `preview-cover-${React.useId().replace(/:/g, "")}`;
  const [, refresh] = useState(0);
  const url = cachedCover(path);
  useEffect(() => {
    if (url) return;
    let active = true;
    loadCover(path).then(value => { if (active && value) refresh(n => n + 1); });
    return () => { active = false; };
  }, [path, url]);
  if (!url) return <path d={hex} fill={fallback} />;
  return <><defs><pattern id={id} {...coverPattern}>
    <image {...coverImage} xlinkHref={url} style={brightness === undefined ? undefined : { filter: `brightness(${brightness})` }} />
  </pattern></defs><path d={hex} fill={`url(#${id}) ${fallback}`} /></>;
}

// Render the same six-way subdivisions and covers as the destination map, at unit radius.
function preview(config: HexagonConfig): React.ReactNode {
  return HEX_SECTION_ORDER.map((section, i) => {
    const level = config.targetLevels[section];
    const nested = config.config?.[section];
    if (!level && !nested) return null;
    const offset = (index: number) => `rotate(${index * 60}) translate(.666667 0) rotate(${-index * 60}) scale(.333333)`;
    const radius = Math.min(window.innerWidth, window.innerHeight) * .45;
    const style = hexPaint(config, section, 3 ** (4 - level) / radius);
    function tiles(depth: number, clusterIndex = -1): React.ReactNode {
      if (depth > level) return HEX_SECTION_ORDER.map((key, j) =>
        config.sparseSection === section && depth === 2 && missingHexes[clusterIndex]?.has(j)
          ? null : <g key={key} transform={offset(j)}>{tiles(depth - 1, j)}</g>);
      return <g opacity={style.opacity} style={{ filter: style.filter }}>
        {config.images[section]
          ? <Cover path={config.images[section]} brightness={config.imageBrightness?.[section]} fallback={style.fill} />
          : <path d={hex} fill={style.fill} />}
        <path d={hex} fill="none" stroke="black" strokeWidth={style.strokeWidth} />
      </g>;
    }
    return <g key={section} transform={offset(i)}>
      {level > 0 && tiles(3)}{nested && preview(nested)}
    </g>;
  });
}

// Positions in viewport-sized world units. Only the camera changes position.
function camera(x: number, y: number) {
  return `translate(${-100 * x}vw, ${-100 * y}vh)`;
}

export default function HomeGalaxy({ activeSystem, places, children }: { activeSystem: SystemId; places: GalaxyLayout; children: React.ReactNode }) {
  const here = places[activeSystem];
  const scene = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const flight = useRef<Animation[]>([]);
  const navigate = React.useContext(MapNavigate);
  const route = useNavigate();
  useEffect(() => () => { flight.current.forEach(animation => animation.cancel()); }, []);

  function visit(event: React.MouseEvent<HTMLAnchorElement>, id: SystemId) {
    const there = places[id], to = there.route;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    const sky = scene.current;
    if (!sky || !world.current || flight.current.length || sky.querySelector('[data-nav-transition="running"]')) return;
    if (!motionEnabled() || !sky.animate) {
      navigate(to);
      return;
    }

    const marker = event.currentTarget.querySelector<SVGSVGElement>(".system-core")!;
    const core = marker.getBoundingClientRect();
    const bounds = sky.getBoundingClientRect();
    const zoom = Math.min(bounds.width, bounds.height) * 0.9 / core.width;
    event.currentTarget.classList.add("flight-target");
    sky.classList.add("in-flight");
    function move(element: Element, transforms: string[]) {
      const animation = element.animate(transforms.map(transform => ({ transform })),
        { duration: 1650, easing: "cubic-bezier(.4,.02,.22,1)", fill: "forwards" });
      flight.current.push(animation);
      return animation;
    }
    // Returning scenery fades in at its world coordinates; only the camera pans.
    const crossing = move(world.current, [camera(here.x, here.y), camera(there.x, there.y)]);
    const backdrop = sky.closest("[data-hex-scene]")?.parentElement?.querySelector(".galaxy-sky");
    if (backdrop) move(backdrop, [camera(0, 0), camera(there.x - here.x, there.y - here.y)]);
    // Both systems stay anchored while their apparent sizes change with distance.
    move(sky.querySelector(".galaxy-map")!, ["scale(1)", `scale(${here.size / there.size / zoom})`]);
    move(marker, ["scale(1)", `scale(${zoom})`]);
    const destination = loadSierpinskiPageConfig(id, navigate);
    const labels = flightLabels(marker, destination, 0, 0, 2 / (Math.min(window.innerWidth, window.innerHeight) * .9), "", true);
    const source = [...Array.from(sky.querySelectorAll(".galaxy-map text")), ...changingControls(sky, destination)];
    const timing: KeyframeAnimationOptions = { duration: 1650, easing: "cubic-bezier(.4,.02,.22,1)", fill: "forwards" };
    flight.current.push(...fadeGalaxy(source, labels, timing));
    prepareControls(sky, destination, crossing, timing);
    crossing.onfinish = () => route(to, { state: { galaxyArrivalFrom: activeSystem } });
  }

  return (
    <div className="home-galaxy" data-system={activeSystem} ref={scene}>
      <div className="galaxy-world" ref={world} style={{ transform: camera(here.x, here.y) }}>
      <div className="galaxy-map" style={{ left: `${here.x * 100}%`, top: `${here.y * 100}%` }}>{children}</div>
      {systemIds.filter(id => id !== activeSystem).map(id => {
        const scenery = activeSystem !== "home" && id !== "home";
        const there = places[id], away = id === "home", system = loadSierpinskiPageConfig(id, navigate);
        const className = `galaxy-system ${there.marker}`;
        const cameraX = scenery ? places.home.x : here.x;
        const style = { left: `${50 + there.x * 100}%`, top: `${50 + there.y * 100}%`, color: COLORS.BACK_BUTTON_PURPLE, "--marker-scale": there.size, "--marker-right-space": `${50 - (there.x - cameraX) * 100}vw` } as React.CSSProperties;
        const core = <svg className="system-core" viewBox="-1 -1 2 2" aria-hidden="true">
          {system && preview(system)}
        </svg>;
        const contents = <>
        {core}
        <span className="system-callout">
          <svg className="system-arrow" viewBox={away ? "0 0 70 28" : "0 0 48 28"} aria-hidden="true">
            <path d={`M${away ? 68 : 46} 7H33.5L2 25m5-8-5 8 9-.5`} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <GalaxyTitle title={there.title} />
        </span>
        </>;
        // Fade a viewport-sized layer, not just an offscreen SVG. The layer
        // stays in the camera world, so the marker never slides relative to stars.
        if (scenery && id === "links") {
          return <div key={id} className="otherworldia-reveal" aria-hidden="true">
            <div className={className} style={style}>{contents}</div>
          </div>;
        }
        return scenery
          ? <div key={id} className={`${className} returning-scenery`} style={style} aria-hidden="true">{contents}</div>
          : <Link key={id} to={there.route} aria-label={there.title} className={className} style={style} onClick={event => visit(event, id)}>{contents}</Link>;
      })}
      </div>
    </div>
  );
}