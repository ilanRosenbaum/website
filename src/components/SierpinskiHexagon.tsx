/*
Ilan's Website
Copyright (C) 2024-2026 ILAN ROSENBAUM

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

You should have received a copy of the GNU General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.
 */

import React, { useRef, useEffect, useState, useMemo } from "react";
import * as d3 from "d3";
import { useNavigate, useLocation, useNavigationType } from "react-router-dom";
import BackButton from "./BackButton";
import { cachedCover, coverImage, coverPattern, loadCover } from "../utils/mapCovers";
import { COLORS, Footer } from "../Constants";
import FastModeToggle from "./FastModeToggle";
import HomeGalaxy from "./HomeGalaxy";
import GalaxySky from "./GalaxySky";
import { layoutGalaxy } from "../utils/galaxyPlaces";
import { MapNavigate, RouteOrigin } from "./RouteOrigin";
import { animateHexZoom, arriving, motionEnabled, type ControlFlight } from "../utils/sierpinskiTransition";
import { missingHexes } from "../utils/sparseHexes";
import { hexPaint } from "../utils/hexPaint";
import { defaultTitleSize, mapLabel } from "../utils/mapLabels";
import { loadSierpinskiPageConfig, type SkyView } from "../utils/sierpinskiConfig";

export type HexSection = "right" | "bottomRight" | "bottomLeft" | "left" | "topLeft" | "topRight";

export const HEX_SECTION_ORDER: HexSection[] = ["right", "bottomRight", "bottomLeft", "left", "topLeft", "topRight"];

type HexTextMap = Partial<Record<HexSection, string>> & Partial<Record<number, string>> & Record<string, string>;

export interface HexagonConfig {
  zoomDestinations?: Partial<Record<HexSection, string>>;
  sparseSection?: HexSection;
  targetLevels: Record<HexSection, number>;
  styles: Record<string, { fill: string; opacity: number }>;
  actions: Record<string, (hexagonId: number) => void>;
  images: Record<string, string>;
  imageBrightness?: Record<string, number>;
  text: HexTextMap;
  textSize?: string;
  title?: string;
  titleSize?: string;
  imageId?: string;
  textColor?: string;
  dropShadow?: string;
  backButton: {
    exists: boolean;
    to?: string;
    textColor?: string;
  };
  confusedButton?: {
    link: string;
  };
  config?: Record<string, HexagonConfig>;
}

export const minConfig: HexagonConfig = {
  targetLevels: {
    right: 0,
    bottomRight: 0,
    bottomLeft: 0,
    left: 0,
    topLeft: 0,
    topRight: 0
  },
  styles: {
    default: {
      fill: COLORS.BACK_BUTTON_PURPLE,
      opacity: 0.6
    }
  },
  actions: {},
  images: {},
  text: {},
  backButton: {
    exists: false
  }
};

function getSectionByIndex(index: number): HexSection {
  return HEX_SECTION_ORDER[index];
}

function getTextForSection(text: HexTextMap, section: string): string {
  const sectionIndex = HEX_SECTION_ORDER.findIndex((position) => position === section);
  if (sectionIndex === -1) {
    return "";
  }

  return text[section as HexSection] || text[String(sectionIndex + 1)] || text[sectionIndex + 1] || "";
}

function generateUniqueId(config: HexagonConfig, section: string, sectionPath: string = ""): string {
  const baseId = config.imageId || config.title || "root";
  const pathPrefix = sectionPath ? `${sectionPath}-` : "";
  return `image-fill-${pathPrefix}${baseId}-${section}`.replace(/\s+/g, "-").toLowerCase();
}

export function throttle<F extends (...args: any[]) => any>(func: F, limit: number): (...args: Parameters<F>) => void {
  let lastFunc: ReturnType<typeof setTimeout>;
  let lastRan: number;
  return function (this: any, ...args: Parameters<F>) {
    const context = this;
    if (!lastRan) {
      func.apply(context, args);
      lastRan = Date.now();
    } else {
      clearTimeout(lastFunc);
      lastFunc = setTimeout(() => {
        if (Date.now() - lastRan >= limit) {
          func.apply(context, args);
          lastRan = Date.now();
        }
      }, limit - (Date.now() - lastRan));
    }
  };
}

function addPatterns(defs: d3.Selection<SVGDefsElement, unknown, null, undefined>, config: HexagonConfig, path = "") {
  // Helper function to create a pattern
  const createPattern = (uniqueId: string, imageUrl: string, brightness?: number) => {
    const pattern = defs
      .append("pattern")
      .attr("id", uniqueId);
    Object.entries(coverPattern).forEach(([key, value]) => pattern.attr(key, value));

    const image = pattern.append("image").attr("xlink:href", imageUrl);
    Object.entries(coverImage).forEach(([key, value]) => image.attr(key, value));
    if (brightness !== undefined) image.style("filter", `brightness(${brightness})`);
  };

  Object.entries(config.images).forEach(([key, imagePath]) => {
    const install = (url: string) => {
      if (url && defs.node()?.isConnected) createPattern(generateUniqueId(config, key, path), url, config.imageBrightness?.[key]);
    };
    const warm = cachedCover(imagePath);
    if (warm) install(warm);
    else loadCover(imagePath).then(install);
  });
  Object.entries(config.config || {}).forEach(([section, child]) =>
    addPatterns(defs, child, path ? `${path}-${section}` : section));
}

const defaultSky: SkyView = { system: "home", x: 0, y: 0, zoom: 1 };
const SierpinskiHexagon: React.FC<{ config: HexagonConfig; skyView?: SkyView; galaxySystem?: SkyView["system"] }> = ({ config, skyView = defaultSky, galaxySystem }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isTransitioningRef = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const from = React.useContext(RouteOrigin);
  const mapNavigate = React.useContext(MapNavigate);
  const effectiveBackTo = (location.state as any)?.backTo || config.backButton.to || "/";
  const [dimensions, setDimensions] = useState({
    width: window.innerWidth,
    height: window.innerHeight
  });

  // Cache for hexagon paths
  const hexagonPathCache = useMemo(() => new Map<string, string>(), []);

  // Memoized geometry calculations
  const geometry = useMemo(() => {
    const getSize = (width: number, height: number) => Math.min(width, height) * 0.9;

    return {
      createHexagonPoints: (x: number, y: number, size: number): [number, number][] => {
        const key = `${x}-${y}-${size}`;
        if (hexagonPathCache.has(key)) {
          return hexagonPathCache
            .get(key)!
            .split(" ")
            .map((point) => {
              const [x, y] = point.split(",");
              return [parseFloat(x), parseFloat(y)] as [number, number];
            });
        }

        const points = d3.range(6).map((i) => {
          const angle = (i * Math.PI) / 3;
          return [Math.cos(angle) * size + x, Math.sin(angle) * size + y] as [number, number];
        });

        hexagonPathCache.set(key, points.map((p) => p.join(",")).join(" "));
        return points;
      },
      getPolygonCenter: (points: [number, number][]): [number, number] => {
        const x = points.reduce((acc, point) => acc + point[0], 0) / points.length;
        const y = points.reduce((acc, point) => acc + point[1], 0) / points.length;
        return [x, y];
      },
      getSubHexOffsets: (size: number) => [
        [size / 1.5, 0],
        [size / 3, (Math.sqrt(3) / 3) * size],
        [-size / 3, (Math.sqrt(3) / 3) * size],
        [-size / 1.5, 0],
        [-size / 3, -(Math.sqrt(3) / 3) * size],
        [size / 3, -(Math.sqrt(3) / 3) * size]
      ],
      getSize
    };
  }, [hexagonPathCache]);

  // Handle window resize
  useEffect(() => {
    const resizeObserver = new ResizeObserver(
      throttle(() => {
        const newWidth = window.innerWidth;
        const newHeight = window.innerHeight;
        if (dimensions.width !== newWidth || dimensions.height !== newHeight) {
          setDimensions({ width: newWidth, height: newHeight });
        }
      }, 100)
    );

    if (svgRef.current) {
      resizeObserver.observe(svgRef.current);
    }

    return () => {
      resizeObserver.disconnect();
      hexagonPathCache.clear();
    };
  }, [dimensions.width, dimensions.height, hexagonPathCache, config]);

  React.useLayoutEffect(() => {
    if (!svgRef.current) return;

    isTransitioningRef.current = false;

    const svg = d3.select(svgRef.current);
    svg.interrupt();
    svg.classed("transitioning", false);
    svg.style("transition", null).style("transform", null).style("transform-origin", null);

    const width = window.innerWidth;
    const height = window.innerHeight;

    // Use memoized size calculation
    const hexagonWidth = geometry.getSize(width, height);
    let hexagonCounter = 1;
    const branches = new Map<number, SVGGElement>();

    function drawHexagon(
      x: number,
      y: number,
      size: number,
      level: number,
      section: string,
      currentConfig: HexagonConfig,
      isMainHexagon: boolean,
      parentConfig?: HexagonConfig,
      sectionPath: string = "",
      hexIdOverride?: number,
      clusterIndex = -1
    ) {
      if (level <= 0) return;

      const currentHexagonId = hexagonCounter;
      const targetLevel = currentConfig.targetLevels[section as HexSection];
      // Reserve the section ID, but don't draw a transparent hit area for an empty slot.
      if (level === 3 && isMainHexagon && targetLevel === 0 && !currentConfig.config?.[section] &&
          !currentConfig.actions[section] && !getTextForSection(currentConfig.text, section)) {
        hexagonCounter++;
        return;
      }
      if (level === 3 && isMainHexagon) {
        branches.set(currentHexagonId, svg.append("g").attr("data-map-branch", section).node()!);
      }
      const branch = branches.get(level < 4 ? currentHexagonId : (hexIdOverride ?? 0));
      const group = branch ? d3.select(branch).append("g") : svg.append("g");

      // Use memoized offsets for sub-hexagons
      const offsets = geometry.getSubHexOffsets(size);

      if (level > 3) {
        offsets.forEach(([dx, dy], index) => {
          const newSection = getSectionByIndex(index);
          drawHexagon(x + dx, y + dy, size / 3, level - 1, newSection, currentConfig, isMainHexagon, currentConfig, sectionPath);
        });
      } else if (targetLevel > 0 && level > targetLevel) {
        offsets.forEach(([dx, dy], index) => {
          if (currentConfig.sparseSection === section && level === 2 && missingHexes[clusterIndex]?.has(index)) return;
          drawHexagon(x + dx, y + dy, size / 3, level - 1, section, currentConfig, isMainHexagon, currentConfig, sectionPath, undefined, index);
        });
      }

      if (level === 3 && currentConfig.config && currentConfig.config[section]) {
        const newPath = sectionPath ? `${sectionPath}-${section}` : section;
        drawHexagon(x, y, size, 4, section, currentConfig.config[section], false, currentConfig, newPath, currentHexagonId);
      }

      if (level === targetLevel) {
        // Use memoized point generation
        const hexPoints = geometry.createHexagonPoints(x, y, size);
        const style = hexPaint(currentConfig, section, sectionPath ? 3 ** -sectionPath.split("-").length : 1);

        const hexagonPolygon = group.append("polygon")
          .attr("data-painted-section", sectionPath ? `${sectionPath}-${section}` : section)
          .attr("data-painted-level", level);

        const imageSource = currentConfig.images[section] || (parentConfig && parentConfig.images[section]);
        const pattern = imageSource && generateUniqueId(currentConfig.images[section] ? currentConfig : parentConfig!, section, sectionPath);
        hexagonPolygon.attr("points", hexPoints.map(p => p.join(",")).join(" "))
          .attr("stroke", "black").attr("stroke-width", style.strokeWidth)
          .attr("opacity", style.opacity).style("filter", style.filter)
          .attr("fill", pattern ? `url(#${pattern}) ${style.fill}` : style.fill);

        group
          .append("polygon")
          .attr("points", hexPoints.map((p) => p.join(",")).join(" "))
          .attr("fill", "transparent")
          .style("pointer-events", "fill");

        group.on("click", () => {
          const possibleSection = getSectionByIndex(currentHexagonId - 1);
          const action = config.actions[possibleSection] || config.actions.default;
          action(currentHexagonId);
          isTransitioningRef.current = true;
        });

        if (!isMainHexagon) {
          hexagonPolygon.attr("class", `sub-hexagon-${currentHexagonId}`);
        }
      }

      if (level === 3 && isMainHexagon) {
        // Use memoized point and center calculations
        const hexPoints = geometry.createHexagonPoints(x, y, size);
        const [centerX, centerY] = geometry.getPolygonCenter(hexPoints);

        mapLabel(group.node()!, centerX, centerY, getTextForSection(currentConfig.text, section),
          config.textSize || "1.5vw", currentConfig.textColor || COLORS.BACK_BUTTON_TEXT, "section", section);

        group
          .append("polygon")
          .attr("points", hexPoints.map((p) => p.join(",")).join(" "))
          .attr("fill", "transparent")
          .style("pointer-events", "fill")
          .attr("id", `hexagon-${currentHexagonId}`)
          .attr("data-hex-path", section)
          .style("opacity", 0);

        group.attr("data-scale", "1");

        if (targetLevel === 0) {
          group.on("click", () => {
            isTransitioningRef.current = true;
            const action = currentConfig.actions[section] || (() => {});
            action(currentHexagonId);
          });
        } else if (targetLevel !== 3) {
          group.on("click", () => {
            isTransitioningRef.current = true;
            const action = currentConfig.actions[section] || config.actions.default;
            action(currentHexagonId);
          });
        } else {
          group.on("click", () => {
            const action = currentConfig.actions[section] || config.actions.default;
            action(currentHexagonId);
          });
        }

        hexagonCounter++;
      }

      if (level === 4) {
        const hexPoints = geometry.createHexagonPoints(x, y, size);
        const [centerX, centerY] = geometry.getPolygonCenter(hexPoints);

        group
          .append("polygon")
          .attr("points", hexPoints.map((p) => p.join(",")).join(" "))
          .attr("fill", "transparent")
          .style("cursor", "pointer")
          .style("pointer-events", "none");

        mapLabel(group.node()!, centerX, centerY, currentConfig.title,
          currentConfig.titleSize || config.titleSize || defaultTitleSize, COLORS.MARKDOWN_TEXT,
          isMainHexagon ? (galaxySystem ? "system" : "primary") : "title", sectionPath);

        // Child tiles are SVG siblings drawn later; keep the galaxy title and its halo above them.
        if (isMainHexagon && galaxySystem) group.raise();

      }
    }

    svg.selectAll("*").remove();
    svg.attr("viewBox", `0 0 ${width} ${height}`).attr("width", "100%").attr("height", "100%");

    const defs = svg.append("defs");
    addPatterns(defs, config);

    const maxTargetLevel = 4;
    const centerX = width / 2;
    const centerY = height / 2;
    drawHexagon(centerX, centerY, hexagonWidth / 2, maxTargetLevel, "center", config, true);

    const handleMouseMove = (event: MouseEvent) => {
      const svgElement = svg.node();
      if (!svgElement || svgElement.dataset.navTransition === "running" || svgElement.closest(".home-galaxy.in-flight")) return;
      const matrix = svgElement.getScreenCTM();
      if (!matrix) return;
      // Test the resting polygon, not the shrinking branch's screen bounds.
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      for (const [id, branch] of Array.from(branches)) {
        const respectTo = branch.querySelector<SVGPolygonElement>(`#hexagon-${id}`)!;
        const targetScale = !isTransitioningRef.current && respectTo.isPointInFill(point) ? 0.9 : 1;
        const currentScale = respectTo.dataset.scale || "1";
        if (currentScale !== targetScale.toString()) {
          const bbox = respectTo.getBBox();
          const cX = bbox.x + bbox.width / 2, cY = bbox.y + bbox.height / 2;
          d3.select(branch).transition("hover").duration(200).ease(d3.easeCubicInOut)
            .attr("transform", `translate(${cX}, ${cY}) scale(${targetScale}) translate(${-cX}, ${-cY})`);
          d3.select(respectTo).attr("data-scale", targetScale);
        }
      }
    };

    // Capture before the tile's D3 click handler measures or starts a flight.
    // Interrupt even scheduled hover tweens: clearing the attribute alone lets
    // the next animation frame put the shrink transform right back.
    const resetHover = () => {
      svg.selectAll("[data-map-branch]").interrupt("hover").attr("transform", null);
      svg.selectAll("polygon[id^='hexagon-']").attr("data-scale", "1");
    };
    const scene = svg.node()?.closest("[data-hex-scene]");
    scene?.addEventListener("click", resetHover, true);
    window.addEventListener("mousemove", handleMouseMove);
    document.documentElement.addEventListener("mouseleave", resetHover);

    return () => {
      scene?.removeEventListener("click", resetHover, true);
      window.removeEventListener("mousemove", handleMouseMove);
      document.documentElement.removeEventListener("mouseleave", resetHover);
    };
  }, [config, geometry, dimensions, galaxySystem]);

  const [controls, setControls] = useState<(ControlFlight & { owner: HexagonConfig }) | null>(null);
  const preview = controls?.owner === config ? controls.config : undefined;
  React.useLayoutEffect(() => {
    setControls(null);
    const viewport = svgRef.current?.closest(".hex-viewport");
    const prepare = (event: Event) => {
      const detail = (event as CustomEvent<ControlFlight>).detail;
      setControls({ ...detail, owner: config });
    };
    viewport?.addEventListener("map-controls-flight", prepare);
    return () => viewport?.removeEventListener("map-controls-flight", prepare);
  }, [config]);

  React.useLayoutEffect(() => {
    if (!controls || !preview) return;
    const { timing, animation } = controls;
    const elements = svgRef.current?.closest(".hex-viewport")?.querySelectorAll("[data-flight-control=true]");
    const fades = Array.from(elements || []).map(el => el.animate(arriving, { ...timing, fill: "both" }));
    let active = true;
    animation.ready.then(() => {
      if (active && animation.startTime !== null) fades.forEach(fade => { fade.startTime = animation.startTime; });
    }).catch(() => {});
    const clear = () => { if (active) setControls(null); };
    // On a forward flight keep the destination controls visible until React swaps routes.
    animation.finished.then(() => { if (timing.direction === "reverse") clear(); }, clear);
    return () => { active = false; fades.forEach(fade => fade.cancel()); };
  }, [controls, preview]);

  React.useLayoutEffect(() => {
    const slot = HEX_SECTION_ORDER.findIndex(section => config.zoomDestinations?.[section] === from);
    const svg = svgRef.current;
    if (!svg || !from || !svg.animate || !motionEnabled()) return;
    if (slot < 0) {
      const origin = location.state?.galaxyArrivalFrom;
      if (!galaxySystem || navigationType !== "PUSH" || origin !== (from.slice(1) || "home")) return;
      const viewport = svg.closest(".hex-viewport")!;
      const callouts = Array.from(viewport.querySelectorAll("a.galaxy-system .system-callout"));
      const fades = callouts.map(el => el.animate([{ opacity: 0 }, { opacity: 1 }],
        { duration: 750, easing: "ease-in-out", fill: "backwards" }));
      return () => fades.forEach(fade => fade.cancel());
    }
    const flight = animateHexZoom(svg.querySelector(`#hexagon-${slot + 1}`), true, undefined,
      () => loadSierpinskiPageConfig(from.slice(1) || "home", mapNavigate));
    return () => {
      flight?.cancel();
      delete svg.dataset.navTransition;
    };
  }, [config, from, mapNavigate, galaxySystem, navigationType, location.state]);

  const places = useMemo(() => layoutGalaxy(dimensions.width, dimensions.height), [dimensions]);
  const map = <svg ref={svgRef} style={{ position: "relative", zIndex: 1 }} />;

  return (
    <div className="hex-viewport h-screen w-screen bg-black/90 fixed overflow-hidden">
      <React.Fragment key={`controls:${location.pathname}`}>
      <FastModeToggle />
      <div className="absolute pt-8 pl-8 z-10 grid">
        {(config.backButton.exists || preview?.backButton.exists) && (
          <div data-map-control="back" data-control-slot="1" style={{ gridArea: "1 / 1" }} data-flight-control={!config.backButton.exists}><BackButton textColor={(config.backButton.exists ? config : preview)?.textColor || COLORS.BACK_BUTTON_TEXT} color={(config.backButton.exists ? config : preview)?.styles.default.fill || COLORS.BACK_BUTTON_PURPLE} to={effectiveBackTo} /></div>
        )}
        {([1, 2] as const).map(slot => {
          const hasHelp = (map?: HexagonConfig) => map?.confusedButton && (map.backButton.exists ? 2 : 1) === slot;
          const owner = hasHelp(config) ? config : hasHelp(preview) ? preview : undefined;
          if (!owner) return null;
          return <div key={slot} data-map-control="help" data-control-slot={slot} data-flight-control={owner !== config} className="map-help relative" style={{ gridArea: `${slot} / 1`, marginTop: slot === 2 ? "calc(max(8vw, 8vh) * -0.134)" : 0 }}>
            {/* Black border hexagon behind, offset up slightly to create top-edge border */}
            <div
              className="absolute"
              style={{
                width: "max(8vw, 8vh)",
                height: "max(8vw, 8vh)",
                top: slot === 2 ? "-1px" : 0,
                backgroundColor: "black",
                clipPath:
                  "polygon(25% 6.7%, 75% 6.7%, 100% 50%, 75% 93.3%, 25% 93.3%, 0% 50%)",
              }}
            />
            <div
              onClick={() => {
                const link = owner.confusedButton?.link;
                if (!link) return;
                if (link.startsWith("http://") || link.startsWith("https://")) {
                  window.open(link, "_blank", "noopener,noreferrer");
                } else {
                  navigate(link, {
                    state: { backTo: location.pathname }
                  });
                }
              }}
              className="relative"
              style={{
                width: "max(8vw, 8vh)",
                height: "max(8vw, 8vh)",
                backgroundColor: "#364928",
                opacity: 0.75,
                clipPath:
                  "polygon(25% 6.7%, 75% 6.7%, 100% 50%, 75% 93.3%, 25% 93.3%, 0% 50%)",
              }}
            >
              <p
                className="absolute inset-0 flex items-center justify-center text-center"
                style={{
                  color: owner.textColor || COLORS.BACK_BUTTON_TEXT,
                  fontFamily: "Courier new, monospace",
                  fontSize: "max(0.7vw, 0.7vh)",
                  fontWeight: "500",
                  textShadow: "0 0 0.1em rgba(0, 0, 0, 1)",
                  padding: "0 15%"
                }}
              >
                Confused?<br />Click me.
              </p>
            </div>
          </div>;
        })}
      </div>
      </React.Fragment>
      <div key={location.pathname} data-hex-scene className="absolute inset-0">
      <GalaxySky view={skyView} places={places} />
      {galaxySystem ? <HomeGalaxy key={galaxySystem} activeSystem={galaxySystem} places={places}>{map}</HomeGalaxy> : (
        <div className="h-full w-full">
          {map}
        </div>
      )}
      </div>
      <div key={`footer:${location.pathname}`} className="absolute bottom-0 left-0 right-0">
        <Footer />
      </div>
    </div>
  );
};

export default SierpinskiHexagon;
