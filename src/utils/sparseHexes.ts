// Roll once per page load so hovering, resizing and the distant preview agree.
export const missingHexes = Array.from({ length: 6 }, () => {
  const slots = [0, 1, 2, 3, 4, 5];
  const count = Math.floor(Math.random() * 4);
  const missing = new Set<number>();
  for (let i = 0; i < count; i++) {
    missing.add(slots.splice(Math.floor(Math.random() * slots.length), 1)[0]);
  }
  return missing;
});