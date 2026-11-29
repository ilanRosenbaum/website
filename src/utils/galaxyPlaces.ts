// System centers in viewport units, shared by the hex map and its sky.
export const places = {
	home: { x: -0.03, y: 0, size: 1, title: "Ilan Rosenbaum", route: "/", marker: "home-marker" },
	links: { x: 0.31, y: -0.31, size: 1, title: "Otherworldia", route: "/links", marker: "otherworldia-marker" },
	richAndFrank: { x: -0.32, y: -0.26, size: 1.3, title: "Rich & Frank", route: "/richAndFrank", marker: "rich-frank-marker" },
};
export type SystemId = keyof typeof places;
export type GalaxyLayout = typeof places;

// World coordinates are relative to home, not to whichever system is active.
// Keep the wide-screen composition; on narrower screens lift both neighbors
// into the space above the hex, preserving their west/east ordering.
export function layoutGalaxy(width: number, height: number): GalaxyLayout {
	const aspect = width / height;
	const compact = Math.min(1, Math.max(0, (1.9 - aspect) / 0.9));
	if (!compact) return places;

	const unit = Math.min(width, height);
	const mapTop = height / 2 - 0.45 * unit * Math.sqrt(3) / 2;
	const markerBase = Math.max(86, Math.min(188, 0.17 * unit));
	function position(id: 'links' | 'richAndFrank', side: number) {
		const p = places[id];
		const size = p.size * (1 - 0.22 * compact);
		const radius = markerBase * size / 2;
		// On square screens use the upper corners beyond the hex's sloping sides.
		// In portrait, center the markers in the free band instead of at the edges.
		const spaceAbove = mapTop - 2 * radius;
		const arrowWidth = Math.max(25.5, Math.min(48, 0.045 * unit));
		const edgeClearance = side > 0 ? Math.max(radius, radius * 5 / 6 + arrowWidth) : radius;
		const inset = Math.max(edgeClearance + 8, Math.min(width * 0.25, spaceAbove / 2));
		const top = Math.max(radius + 28, mapTop / 2);
		const x = places.home.x + side * (0.5 - inset / width);
		return { ...p, size, x: p.x + (x - p.x) * compact, y: p.y + (top / height - 0.5 - p.y) * compact };
	}
	return { home: places.home, links: position('links', 1), richAndFrank: position('richAndFrank', -1) };
}
export const systemIds = Object.keys(places) as SystemId[];
export const isSystem = (id: string): id is SystemId => Object.prototype.hasOwnProperty.call(places, id);