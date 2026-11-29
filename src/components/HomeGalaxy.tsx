import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getFastMode } from "./FastModeToggle";
import { imageCache } from "./ImageCache";
import { HEX_SECTION_ORDER, HexagonConfig } from "./SierpinskiHexagon";
import { loadSierpinskiPageConfig } from "../utils/sierpinskiConfig";
import "./HomeGalaxy.css";

const hex = "M1 0 .5 .866H-.5L-1 0l.5-.866h1Z";

function Cover({ path }: { path: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    imageCache.getImage(path).then(value => { if (active) setUrl(value); });
    return () => { active = false; };
  }, [path]);
  return url ? <image href={url} x="-1" y="-.866" width="2" height="1.732"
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
    function tiles(depth: number): React.ReactNode {
      if (depth > level) return HEX_SECTION_ORDER.map((key, j) => <g key={key} transform={offset(j)}>{tiles(depth - 1)}</g>);
      return <g opacity={style.opacity}>
        <path d={hex} fill={style.fill} />
        {config.images[section] && <Cover path={config.images[section]} />}
      </g>;
    }
    return <g key={section} transform={offset(i)}>
      {level > 0 && tiles(3)}{nested && preview(nested)}
    </g>;
  });
}

// A repeatable sky: the stars stay in place when returning from another system.
function makeStars() {
  let seed = 173;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  return Array.from({ length: 420 }, (_, i) => {
    const size = 4 + random() ** 2 * 4;
    return <use key={i} href="#sky-star" x={`${random() * 100}%`} y={`${random() * 100}%`}
      width={size} height={size} opacity={0.22 + random() * 0.6}
      style={{ filter: `drop-shadow(0 0 ${size * 0.16}px rgba(176, 150, 210, .55))` }}
      fill={["#deddf2", "#c2dfe8", "#f2dabe"][i % 3]} />;
  });
}
const stars = makeStars();

// Positions in viewport-sized world units. Only the camera changes position.
const places = { home: { x: 0, y: 0 }, links: { x: 0.31, y: -0.31 } };
function camera(x: number, y: number, depth = 1) {
  return `translate(${-100 * x * depth}vw, ${-100 * y * depth}vh)`;
}

export function GalaxySky({ system }: { system: keyof typeof places }) {
  const { x, y } = places[system];
  return <>{[0.25, 0.7].map((depth, i) => <svg key={depth} data-depth={depth} className="galaxy-sky" aria-hidden="true"
    style={{ transform: camera(x, y, depth) }}>
    {!i && <defs><symbol id="sky-star" viewBox="-1 -1 2 2"><path d={hex} /></symbol></defs>}
    {stars.filter((_, n) => n % 3 === 0 ? i === 1 : i === 0)}
  </svg>)}</>;
}


export default function HomeGalaxy({ activeSystem, children }: { activeSystem: "home" | "links"; children: React.ReactNode }) {
  const away = activeSystem === "links";
  const destination = away ? "/" : "/links";
  const here = places[activeSystem];
  const there = places[away ? "home" : "links"];
  const scene = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const flight = useRef<Animation[]>([]);
  const navigate = useNavigate();
  const [system, setSystem] = useState<HexagonConfig | null>(null);
  useEffect(() => {
    let active = true;
    loadSierpinskiPageConfig(away ? "home" : "links", navigate).then(config => { if (active) setSystem(config); }).catch(console.error);
    return () => { active = false; };
  }, [away, navigate]);
  useEffect(() => () => { flight.current.forEach(animation => animation.cancel()); }, []);

  function visit(event: React.MouseEvent<HTMLAnchorElement>, to: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    const sky = scene.current;
    if (!sky || !world.current || flight.current.length || sky.querySelector('[data-nav-transition="running"]')) return;
    if (getFastMode() || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !sky.animate) {
      navigate(to);
      return;
    }

    const core = event.currentTarget.querySelector("svg")!.getBoundingClientRect();
    const bounds = sky.getBoundingClientRect();
    const zoom = Math.min(bounds.width, bounds.height) * 0.9 / core.width;
    sky.classList.add("in-flight");
    function move(element: Element, transforms: string[]) {
      const animation = element.animate(transforms.map(transform => ({ transform })),
        { duration: 1650, easing: "cubic-bezier(.4,.02,.22,1)", fill: "forwards" });
      flight.current.push(animation);
      return animation;
    }
    function pan(layer: Element, depth: number) {
      return move(layer, [camera(here.x, here.y, depth), camera(there.x, there.y, depth)]);
    }
    const crossing = pan(world.current, 1);
    sky.querySelectorAll<SVGSVGElement>("[data-depth]").forEach(layer => pan(layer, Number(layer.dataset.depth)));
    // Both systems stay anchored while their apparent sizes change with distance.
    move(sky.querySelector(".galaxy-map")!, ["scale(1)", `scale(${1 / zoom})`]);
    move(event.currentTarget.querySelector("svg")!, ["scale(1)", `scale(${zoom})`]);
    crossing.onfinish = () => navigate(to);
  }

  return (
    <div className="home-galaxy" ref={scene}>
      <GalaxySky system={activeSystem} />
      <div className="galaxy-world" ref={world} style={{ transform: camera(here.x, here.y) }}>
      <div className="galaxy-map" style={{ left: `${here.x * 100}%`, top: `${here.y * 100}%` }}>{children}</div>
      <Link to={destination} className="galaxy-system" style={{ left: `${50 + there.x * 100}%`, top: `${50 + there.y * 100}%` }} onClick={event => visit(event, destination)}>
        <svg viewBox="-1 -1 2 2" aria-hidden="true">
          <defs><clipPath id="system-hex-clip"><path d={hex} /></clipPath></defs>
          {system && preview(system)}
        </svg>
        <span className="system-label">{away ? "Ilan Rosenbaum" : "Otherworldia"}</span>
      </Link>
      </div>
    </div>
  );
}