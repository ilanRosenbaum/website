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
import { useNavigate, useLocation } from "react-router-dom";
import BackButton from "./BackButton";
import { imageCache } from "./ImageCache";
import { COLORS, Footer } from "../Constants";
import FastModeToggle from "./FastModeToggle";
import HomeGalaxy from "./HomeGalaxy";
import GalaxySky from "./GalaxySky";
import { layoutGalaxy } from "../utils/galaxyPlaces";
import { RouteOrigin } from "./RouteOrigin";
import { animateHexZoom } from "../utils/sierpinskiTransition";
import { missingHexes } from "../utils/sparseHexes";
import type { SkyView } from "../utils/sierpinskiConfig";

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

// Keep existing helper functions the same...
function preloadImages(config: HexagonConfig) {
  Object.values(config.images).forEach((imagePath) => {
    imageCache.getImage(imagePath);
  });

  if (config.config) {
    Object.values(config.config).forEach((subConfig) => {
      preloadImages(subConfig);
    });
  }
}

function generateUniqueId(config: HexagonConfig, section: string, sectionPath: string = ""): string {
  const baseId = config.imageId || config.title || "root";
  const pathPrefix = sectionPath ? `${sectionPath}-` : "";
  return `image-fill-${pathPrefix}${baseId}-${section}`.replace(/\s+/g, "-").toLowerCase();
}

function hexToRgbA(hex: string, opacity = 0.5) {
  if (/^#([A-Fa-f0-9]{3}){1,2}$/.test(hex)) {
    let c: any = hex.substring(1).split("");
    if (c.length === 3) {
      c = [c[0], c[0], c[1], c[1], c[2], c[2]];
    }
    c = "0x" + c.join("");
    return "rgba(" + [(c >> 16) & 255, (c >> 8) & 255, c & 255].join(",") + `,${opacity})`;
  }
  throw new Error("Bad Hex");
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

function getThumbPath(originalPath: string): string {
  // Extract the base filename and extension
  const lastSlashIndex = originalPath.lastIndexOf("/");
  const filename = originalPath.substring(lastSlashIndex + 1);
  const lastDotIndex = filename.lastIndexOf(".");

  if (lastDotIndex === -1) return originalPath; // No extension found

  const baseFilename = filename.substring(0, lastDotIndex);
  const extension = filename.substring(lastDotIndex);

  return `/Covers/thumbnails/${baseFilename}_300x300${extension}`;
}

async function addPatterns(defs: d3.Selection<SVGDefsElement, unknown, null, undefined>, config: HexagonConfig) {
  // Helper function to create a pattern
  const createPattern = (uniqueId: string, imageUrl: string, brightness?: number) => {
    const pattern = defs
      .append("pattern")
      .attr("id", uniqueId)
      .attr("patternUnits", "objectBoundingBox")
      .attr("patternContentUnits", "objectBoundingBox")
      .attr("width", 1)
      .attr("height", 1);

    const image = pattern.append("image").attr("xlink:href", imageUrl).attr("width", 1).attr("height", 1).attr("preserveAspectRatio", "xMidYMid slice");
    if (brightness !== undefined) image.style("filter", `brightness(${brightness})`);
  };

  // Collect all configs including nested ones with their section paths
  const getAllConfigs = (config: HexagonConfig, sectionPath: string = ""): Array<{ config: HexagonConfig; path: string }> => {
    const configs = [{ config, path: sectionPath }];
    if (config.config) {
      Object.entries(config.config).forEach(([section, subConfig]) => {
        const newPath = sectionPath ? `${sectionPath}-${section}` : section;
        configs.push(...getAllConfigs(subConfig, newPath));
      });
    }
    return configs;
  };

  // Install each cover independently; one slow request must not blank the map.
  await Promise.all(getAllConfigs(config).flatMap(({ config: cfg, path }) =>
    Object.entries(cfg.images).map(async ([key, imagePath]) => {
      const uniqueId = generateUniqueId(cfg, key, path);
      const url = await imageCache.getImage(getThumbPath(imagePath)) || await imageCache.getImage(imagePath);
      if (url) createPattern(uniqueId, url, cfg.imageBrightness?.[key]);
    })
  ));
}

const defaultSky: SkyView = { system: "home", x: 0, y: 0, zoom: 1 };
const SierpinskiHexagon: React.FC<{ config: HexagonConfig; skyView?: SkyView; galaxySystem?: SkyView["system"] }> = ({ config, skyView = defaultSky, galaxySystem }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isTransitioningRef = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();
  const from = React.useContext(RouteOrigin);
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
  }, [dimensions.width, dimensions.height, hexagonPathCache]);

  useEffect(() => {
    if (!svgRef.current) return;
    preloadImages(config);
  }, [config]);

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
      const groupClass = `hexagon-group-${level < 4 ? currentHexagonId : (hexIdOverride ?? 0)}`;
      const group = svg.append("g").attr("class", groupClass);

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
        const style = currentConfig.styles[section] || currentConfig.styles.default;
        const dropShadowColor = currentConfig.dropShadow ? hexToRgbA(currentConfig.dropShadow) : "rgba(75, 0, 130, 0.5)";

        const hexagonPolygon = group.append("polygon");

        const imageSource = currentConfig.images[section] || (parentConfig && parentConfig.images[section]);
        if (imageSource) {
          const uniqueId = generateUniqueId(currentConfig.images[section] ? currentConfig : parentConfig!, section, sectionPath);
          hexagonPolygon
            .attr("points", hexPoints.map((p) => p.join(",")).join(" "))
            .attr("stroke", "black")
            .attr("stroke-width", "0.4")
            .attr("opacity", style.opacity)
            .style("filter", `drop-shadow(0 0px 1em ${dropShadowColor})`)
            .attr("fill", `url(#${uniqueId}) ${style.fill}`);
        } else {
          group
            .append("polygon")
            .attr("points", hexPoints.map((p) => p.join(",")).join(" "))
            .attr("stroke", "black")
            .attr("stroke-width", "0.4")
            .attr("opacity", style.opacity)
            .style("filter", `drop-shadow(0 0px 1em ${dropShadowColor})`)
            .attr("fill", style.fill);
        }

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

        group
          .append("text")
          .attr("x", centerX)
          .attr("y", centerY)
          .attr("text-anchor", "middle")
          .attr("dominant-baseline", "middle")
          .attr("fill", currentConfig.textColor || COLORS.BACK_BUTTON_TEXT)
          .style("font-size", config.textSize || "1.5vw")
          .style("font-family", "Courier new, monospace")
          .style("font-weight", "500")
          .style("text-shadow", "0 0 0.1em black, 0 0 0.2em rgba(143, 107, 143, .6)")
          .text(getTextForSection(currentConfig.text, section))
          .style("opacity", 0)
          .transition()
          .duration(500)
          .ease(d3.easeCubicInOut)
          .style("opacity", 1);

        group
          .append("polygon")
          .attr("points", hexPoints.map((p) => p.join(",")).join(" "))
          .attr("fill", "transparent")
          .style("pointer-events", "fill")
          .attr("id", `hexagon-${currentHexagonId}`)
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

        group
          .append("text")
          .attr("x", centerX)
          .attr("y", centerY)
          .attr("text-anchor", "middle")
          .attr("dominant-baseline", "middle")
          .attr("fill", COLORS.MARKDOWN_TEXT)
          .style("pointer-events", "none")
          .style("font-size", currentConfig.titleSize || config.titleSize || "max(1.8vw, 1.8vh)")
          .style("font-family", "Courier New, monospace")
          .attr("class", isMainHexagon ? "map-title map-title-primary" : "map-title")
          .text(currentConfig.title || "");

        // Child tiles are SVG siblings drawn later; keep the galaxy title and its halo above them.
        if (isMainHexagon && galaxySystem) group.raise();

        if (currentConfig.title !== config.title) {
          group.style("opacity", 0).transition("fade").duration(500).ease(d3.easeCubicInOut).style("opacity", 1);
        }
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

    const handleMouseMove = throttle((event: MouseEvent) => {
      const svgElement = svgRef.current;
      if (!svgElement || svgElement.dataset.navTransition === "running") return;

      const svgRect = svgElement.getBoundingClientRect();
      const mouseX = event.clientX - svgRect.left;
      const mouseY = event.clientY - svgRect.top;

      for (let i = 1; i < 7; i++) {
        const respectTo = d3.select(`#hexagon-${i}`).node() as SVGGElement;
        if (!respectTo) continue;

        const hexagonGroup = d3.selectAll(`.hexagon-group-${i}`);
        const bbox = respectTo.getBoundingClientRect();

        const cX = bbox.left - svgRect.left + bbox.width / 2;
        const cY = bbox.top - svgRect.top + bbox.height / 2;
        const hexSize = bbox.width / 2;

        // Use point in polygon check for hexagon shape
        const dx = mouseX - cX;
        const dy = mouseY - cY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const bufferZone = hexSize * 1.1; // 10% buffer zone

        let targetScale: number;
        if (distance <= hexSize) {
          targetScale = 0.9; // Inside hexagon
        } else if (distance <= bufferZone) {
          return; // In buffer zone, do nothing
        } else {
          targetScale = 1; // Outside hexagon
        }

        if (isTransitioningRef.current) {
          targetScale = 1;
        }

        const currentScale = d3.select(respectTo).attr("data-scale");
        if (currentScale !== targetScale.toString()) {
          hexagonGroup.transition("hover").duration(200).ease(d3.easeCubicInOut)
            .attr("transform", `translate(${cX}, ${cY}) scale(${targetScale}) translate(${-cX}, ${-cY})`);
          d3.select(respectTo).attr("data-scale", targetScale);
        }
      }
    }, 200);

    // Capture before the tile's D3 click handler measures or starts a flight.
    // Interrupt even scheduled hover tweens: clearing the attribute alone lets
    // the next animation frame put the shrink transform right back.
    const resetHover = () => {
      svg.selectAll("g").interrupt("hover").attr("transform", null);
      svg.selectAll("polygon[id^='hexagon-']").attr("data-scale", "1");
    };
    const scene = svg.node()?.closest("[data-hex-scene]");
    scene?.addEventListener("click", resetHover, true);
    window.addEventListener("mousemove", handleMouseMove);

    return () => {
      scene?.removeEventListener("click", resetHover, true);
      window.removeEventListener("mousemove", handleMouseMove);
    };
  }, [config, geometry, dimensions, galaxySystem]);

  React.useLayoutEffect(() => {
    const slot = HEX_SECTION_ORDER.findIndex(section => config.zoomDestinations?.[section] === from);
    const svg = svgRef.current;
    if (!svg || slot < 0) return;
    const flight = animateHexZoom(svg.querySelector(`#hexagon-${slot + 1}`), true);
    return () => {
      flight?.cancel();
      delete svg.dataset.navTransition;
    };
  }, [config, from]);

  const places = useMemo(() => layoutGalaxy(dimensions.width, dimensions.height), [dimensions]);
  const map = <svg ref={svgRef} style={{ position: "relative", zIndex: 1 }} />;

  return (
    <div className="hex-viewport h-screen w-screen bg-black/90 fixed overflow-hidden">
      <FastModeToggle />
      <div className="absolute pt-8 pl-8 z-10 flex flex-col">
        {config.backButton.exists && (
          <BackButton textColor={config.textColor || COLORS.BACK_BUTTON_TEXT} color={config.styles.default.fill || COLORS.BACK_BUTTON_PURPLE} to={effectiveBackTo} />
        )}
        {config.confusedButton && (
          <div className="map-help relative" style={{ marginTop: "calc(max(8vw, 8vh) * -0.134)" }}>
            {/* Black border hexagon behind, offset up slightly to create top-edge border */}
            <div
              className="absolute"
              style={{
                width: "max(8vw, 8vh)",
                height: "max(8vw, 8vh)",
                top: "-1px",
                backgroundColor: "black",
                clipPath:
                  "polygon(25% 6.7%, 75% 6.7%, 100% 50%, 75% 93.3%, 25% 93.3%, 0% 50%)",
              }}
            />
            <div
              onClick={() => {
                const link = config.confusedButton!.link;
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
                  color: config.textColor || COLORS.BACK_BUTTON_TEXT,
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
          </div>
        )}
      </div>
      <div key={location.pathname} data-hex-scene className="absolute inset-0">
      <GalaxySky view={skyView} places={places} />
      {galaxySystem ? <HomeGalaxy key={galaxySystem} activeSystem={galaxySystem} places={places}>{map}</HomeGalaxy> : (
        <div className="items-center justify-center">
          {map}
        </div>
      )}
      </div>
      <div className="absolute bottom-0 left-0 right-0">
        <Footer />
      </div>
    </div>
  );
};

export default SierpinskiHexagon;
