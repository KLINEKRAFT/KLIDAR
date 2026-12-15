/** Points around a spot, in metres east and north of it, with absolute elevation. */
export interface PointSet {
  n: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  intensity: Uint16Array;
  cls: Uint8Array;
  zMin: number;
  zMax: number;
  /** About the 98th percentile of intensity, so a few bright returns do not wash out the ramp. */
  iMax: number;
  dataset: string;
  year: number;
  /** Side of the square box that was read, metres. */
  boxM: number;
}

export type PointError = 'no-data' | 'offline' | 'unavailable';
export type PointResult = { data: PointSet } | { error: PointError };
