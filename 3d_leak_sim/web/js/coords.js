/** FreeCAD / physics Z-up metres → Three.js Y-up metres. (x, y, z) → (x, z, −y). */
export function zUpToYUp(x, y, z) {
  return [x, z, -y];
}

export function yUpToZUp(x, y, z) {
  return [x, -z, y];
}

export function setFromZUp(obj, x, y, z) {
  const p = zUpToYUp(x, y, z);
  obj.position.set(p[0], p[1], p[2]);
}
