// The shape of the round menu: the quick window draws it over the programs, the settings draw the same one to edit.
const at = (c, deg, r) => { const a = (deg - 90) * Math.PI / 180; return `${(c + r * Math.cos(a)).toFixed(1)} ${(c + r * Math.sin(a)).toFixed(1)}`; };
/** The middle of slot i of n, as [x, y] inside a square with the centre c. */
export const spot = (c, i, n, r) => at(c, i * 360 / n, r).split(' ').map(Number);
/** One slice. `gap` is the width of the space between slices, the same near the middle and at the edge. */
export function slice(c, i, n, r1, r2, gap) {
  if (n === 1) return `M${at(c, 0, r2)}A${r2} ${r2} 0 1 1 ${at(c, 180, r2)}A${r2} ${r2} 0 1 1 ${at(c, 360, r2)}ZM${at(c, 0, r1)}A${r1} ${r1} 0 1 0 ${at(c, 180, r1)}A${r1} ${r1} 0 1 0 ${at(c, 360, r1)}Z`;
  const w = 360 / n, mid = i * w, cut = (r) => Math.asin(gap / 2 / r) * 180 / Math.PI;
  const [a1, b1, a2, b2] = [mid - w / 2 + cut(r1), mid + w / 2 - cut(r1), mid - w / 2 + cut(r2), mid + w / 2 - cut(r2)];
  return `M${at(c, a1, r1)}L${at(c, a2, r2)}A${r2} ${r2} 0 ${b2 - a2 > 180 ? 1 : 0} 1 ${at(c, b2, r2)}L${at(c, b1, r1)}A${r1} ${r1} 0 ${b1 - a1 > 180 ? 1 : 0} 0 ${at(c, a1, r1)}Z`;
}
