type DockPoint = { x: number; y: number };
function crossSign(p1: DockPoint, p2: DockPoint, p3: DockPoint): number {
  return (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
}

/** Returns true when `point` lies inside or on the boundary of triangle `(a, b, c)`. */
export function isPointInTriangle(point: DockPoint, a: DockPoint, b: DockPoint, c: DockPoint): boolean {
  const d1 = crossSign(point, a, b);
  const d2 = crossSign(point, b, c);
  const d3 = crossSign(point, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

