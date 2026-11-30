import type { HexagonConfig } from "../components/SierpinskiHexagon";

// Convert a settled map pixel to this tile's local SVG coordinates.
export function hexPaint(config: HexagonConfig, section: string, units = 1) {
  const { fill, opacity } = config.styles[section] || config.styles.default;
  const color = config.dropShadow || "#4b0082";
  const rgb = color.length === 4 ? color.slice(1).replace(/./g, c => c + c) : color.slice(1);
  return { fill, opacity, strokeWidth: .4 * units, filter: `drop-shadow(0 0 ${units}rem #${rgb}80)` };
}