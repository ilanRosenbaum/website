import { imageCache } from "../components/ImageCache";

// First crop to a unit square, then map that square onto the hex bounds.
// Both the miniature and settled SVG must perform these steps in this order.
export const coverPattern = { patternUnits: "objectBoundingBox", patternContentUnits: "objectBoundingBox", width: 1, height: 1 } as const;
export const coverImage = { width: 1, height: 1, preserveAspectRatio: "xMidYMid slice" } as const;

function thumbnail(path: string) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot < 0 ? path : `/Covers/thumbnails/${name.slice(0, dot)}_300x300${name.slice(dot)}`;
}

const originalFallbacks = new Set<string>();
export function cachedCover(path: string) {
  return imageCache.peek(thumbnail(path)) || (originalFallbacks.has(path) ? imageCache.peek(path) : undefined);
}

export async function loadCover(path: string) {
  const thumb = await imageCache.getImage(thumbnail(path));
  if (thumb) return thumb;
  const original = await imageCache.getImage(path);
  if (original) originalFallbacks.add(path);
  return original;
}