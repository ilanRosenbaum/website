import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getFastMode } from "./FastModeToggle";
import { imageCache } from "./ImageCache";
import { HEX_SECTION_ORDER, HexagonConfig } from "./SierpinskiHexagon";
import { loadSierpinskiPageConfig } from "../utils/sierpinskiConfig";
import "./HomeGalaxy.css";
import { systemIds, type SystemId, type GalaxyLayout } from "../utils/galaxyPlaces";
import { COLORS } from "../Constants";
import { missingHexes } from "../utils/sparseHexes";

const hex = "M1 0 .5 .866H-.5L-1 0l.5-.866h1Z";

function Cover({ path, brightness }: { path: string; brightness?: number }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    imageCache.getImage(path).then(value => { if (active) setUrl(value); });
    return () => { active = false; };
  }, [path]);
  return url ? <image href={url} x="-1" y="-.866" width="2" height="1.732"
    style={brightness === undefined ? undefined : { filter: `brightness(${brightness})` }}
    preserveAspectRatio="xMidYMid slice" clipPath="url(#system-hex-clip)" /> : null;
}

// Render the same six-way subdivisions and covers as the destination map, at unit radius.
function preview(config: HexagonConfig): React.ReactNode {
  return HEX_SECTION_ORDER.map((section, i) => {
    const level = config.targetLevels[section];
    const nested = config.config?.[section];
    if (!level && !nested) return null;
    const offset = (index: number) => `rotate(${index * 60}) translate(.666667 0) rotate(${-index * 60}) scale(.333333)`;
    const style = config.styles[section] || config.styles.default;
    function tiles(depth: number, clusterIndex = -1): React.ReactNode {
      if (depth > level) return HEX_SECTION_ORDER.map((key, j) =>
        config.sparseSection === section && depth === 2 && missingHexes[clusterIndex]?.has(j)
          ? null : <g key={key} transform={offset(j)}>{tiles(depth - 1, j)}</g>);
      return <g opacity={style.opacity}>
        <path d={hex} fill={style.fill} />
        {config.images[section] && <Cover path={config.images[section]} brightness={config.imageBrightness?.[section]} />}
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
  const navigate = useNavigate();
  const [systems, setSystems] = useState<Partial<Record<SystemId, HexagonConfig>>>({});
  useEffect(() => {
    let active = true;
    // Prepare the third system as well, so the return flight can reveal it immediately.
    systemIds.filter(id => id !== activeSystem).forEach(id => {
      loadSierpinskiPageConfig(id, navigate).then(config => {
        if (active) setSystems(previous => ({ ...previous, [id]: config }));
      }).catch(console.error);
    });
    return () => { active = false; };
  }, [activeSystem, navigate]);
  useEffect(() => () => { flight.current.forEach(animation => animation.cancel()); }, []);

  function visit(event: React.MouseEvent<HTMLAnchorElement>, id: SystemId) {
    const there = places[id], to = there.route;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    const sky = scene.current;
    if (!sky || !world.current || flight.current.length || sky.querySelector('[data-nav-transition="running"]')) return;
    if (getFastMode() || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !sky.animate) {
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
    if (id === "home" && activeSystem === "richAndFrank") {
      const neighbor = sky.querySelector<HTMLElement>(".returning-scenery");
      if (neighbor) {
        // On narrow screens the world-space starting position is beyond the
        // right edge. Bring the preview inside for the fade, then let that
        // offset reach zero with the camera so the home handoff stays exact.
        const right = Math.max(...[neighbor, ...Array.from(neighbor.querySelectorAll(".system-arrow, .system-label"))]
          .map(element => element.getBoundingClientRect().right));
        const shift = Math.min(0, bounds.right - 8 - right);
        if (shift) move(neighbor, [`translate(-50%, -50%) translateX(${shift}px)`, "translate(-50%, -50%)"]);
      }
    }
    const crossing = move(world.current, [camera(here.x, here.y), camera(there.x, there.y)]);
    const backdrop = sky.closest("[data-hex-scene]")?.parentElement?.querySelector(".galaxy-sky");
    if (backdrop) move(backdrop, [camera(0, 0), camera(there.x - here.x, there.y - here.y)]);
    // Both systems stay anchored while their apparent sizes change with distance.
    move(sky.querySelector(".galaxy-map")!, ["scale(1)", `scale(${here.size / there.size / zoom})`]);
    move(marker, ["scale(1)", `scale(${zoom})`]);
    crossing.onfinish = () => navigate(to);
  }

  return (
    <div className="home-galaxy" data-system={activeSystem} ref={scene}>
      <div className="galaxy-world" ref={world} style={{ transform: camera(here.x, here.y) }}>
      <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
        <defs><clipPath id="system-hex-clip"><path d={hex} /></clipPath></defs>
      </svg>
      <div className="galaxy-map" style={{ left: `${here.x * 100}%`, top: `${here.y * 100}%` }}>{children}</div>
      {systemIds.filter(id => id !== activeSystem).map(id => {
        const scenery = activeSystem !== "home" && id !== "home";
        const there = places[id], away = id === "home", system = systems[id];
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
          <span className="system-label" style={{ color: COLORS.MARKDOWN_TEXT }}>{there.title}</span>
        </span>
        </>;
        return scenery
          ? <div key={id} className={`${className} returning-scenery`} style={style} aria-hidden="true">{contents}</div>
          : <Link key={id} to={there.route} className={className} style={style} onClick={event => visit(event, id)}>{contents}</Link>;
      })}
      </div>
    </div>
  );
}