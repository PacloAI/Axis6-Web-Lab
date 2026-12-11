/**
 * Lab item inventory: catalog of common lab props with real dimensions and materials. Mass is
 * density x volume (or an explicit mass for hollow items), so physics behaves like the real thing.
 * Pure logic (no DOM except guarded localStorage) so it runs under node:test.
 */
import { computeForwardKinematics } from './kinematics';
import { DEFAULT_SCENE_OBJECTS, homeAnglesOf } from './robotModel';
import type { FloorMarker, RobotModelConfig, SceneObjectKind, SceneObjectSpec, Vec3Tuple } from './types';

export interface InventoryItem {
  templateId: string;
  name: string;
  kind: Exclude<SceneObjectKind, 'container'>;
  color: string;
  /** cube: [w, h, d]; cylinder: [radius, height, radius]; sphere: [r, r, r]; bottle: fixed size. */
  dimensions: Vec3Tuple;
  material: string;
  /** kg/m^3; ignored when massKg is given. */
  densityKgM3?: number;
  /** Explicit mass for hollow / composite items. */
  massKg?: number;
  note?: string;
}

export const LAB_INVENTORY: InventoryItem[] = [
  { templateId: 'cube_pla_40', name: 'PLA Calibration Cube 40 mm', kind: 'cube', color: '#22c55e', dimensions: [0.04, 0.04, 0.04], material: 'PLA', densityKgM3: 1240 },
  { templateId: 'cube_alu_50', name: 'Aluminium Cube 50 mm', kind: 'cube', color: '#ef4444', dimensions: [0.05, 0.05, 0.05], material: 'Al 6061 (anodized)', densityKgM3: 2700 },
  { templateId: 'gauge_steel_30', name: 'Steel Gauge Block 30 mm', kind: 'cube', color: '#94a3b8', dimensions: [0.03, 0.03, 0.03], material: 'Tool steel', densityKgM3: 7850 },
  { templateId: 'block_wood', name: 'Wooden Stacking Block 75×15×25', kind: 'cube', color: '#d4a373', dimensions: [0.075, 0.015, 0.025], material: 'Beech wood', densityKgM3: 700 },
  { templateId: 'peg_alu', name: 'Aluminium Peg Ø20×80 mm', kind: 'cylinder', color: '#cbd5e1', dimensions: [0.01, 0.08, 0.01], material: 'Al 6061', densityKgM3: 2700 },
  { templateId: 'weight_brass_100', name: 'Brass Calibration Weight 100 g', kind: 'cylinder', color: '#d97706', dimensions: [0.0125, 0.024, 0.0125], material: 'Brass', densityKgM3: 8500 },
  { templateId: 'beaker_100', name: 'Glass Beaker 100 ml (empty)', kind: 'cylinder', color: '#bae6fd', dimensions: [0.025, 0.07, 0.025], material: 'Borosilicate glass', massKg: 0.065, note: 'Hollow' },
  { templateId: 'petri_90', name: 'Petri Dish Ø90 mm', kind: 'cylinder', color: '#e0f2fe', dimensions: [0.045, 0.015, 0.045], material: 'Polystyrene', massKg: 0.018, note: 'Wider than the 80 mm gripper: push only' },
  { templateId: 'ball_steel_40', name: 'Steel Ball Bearing Ø40 mm', kind: 'sphere', color: '#e2e8f0', dimensions: [0.02, 0.02, 0.02], material: 'Chrome steel', densityKgM3: 7850 },
  { templateId: 'ball_rubber_50', name: 'Rubber Ball Ø50 mm', kind: 'sphere', color: '#f472b6', dimensions: [0.025, 0.025, 0.025], material: 'Natural rubber', densityKgM3: 1100 },
  { templateId: 'bottle_500', name: 'Water Bottle (half full)', kind: 'bottle', color: '#0284c7', dimensions: [0.024, 0.128, 0.024], material: 'PET + water', massKg: 0.25 },
];

export function inventoryMassKg(item: InventoryItem): number {
  if (item.massKg !== undefined) return item.massKg;
  const [a, b, c] = item.dimensions;
  const volume =
    item.kind === 'cube' ? a * b * c
    : item.kind === 'sphere' ? (4 / 3) * Math.PI * a ** 3
    : Math.PI * a * a * b; // cylinder / bottle
  return volume * (item.densityKgM3 ?? 1000);
}

/** Radius of the object's footprint on the bench (m). */
function footprintRadius(spec: Pick<SceneObjectSpec, 'kind' | 'dimensions'>): number {
  const [a, , c] = spec.dimensions;
  return spec.kind === 'cube' || spec.kind === 'container' ? Math.hypot(a, c) / 2 : a;
}

/** Center height when resting upright on the bench. */
function restHeight(item: InventoryItem): number {
  const [a, b] = item.dimensions;
  if (item.kind === 'sphere') return a;
  if (item.kind === 'bottle') return 0.0625; // composite collider bottom sits 62 mm below center
  return b / 2;
}

/** Robot base radius kept clear of props (m). */
const BASE_CLEARANCE_M = 0.07;

/**
 * First free reachable spot on the bench for a footprint of radius `r`: a polar grid in front of
 * the robot between ~33% and ~72% of its reach (plus `extraRadiusM` for big items like trays,
 * which only need their near edge in reach), nearest to the usual work area first, not
 * overlapping `existing` props or the robot base.
 */
function findFreeSpot(
  r: number,
  height: number,
  existing: SceneObjectSpec[],
  reachM: number,
  extraRadiusM = 0,
  /** Preferred spot as [x, z] fractions of the Axis-6R-scaled reach (default: straight ahead). */
  prefer: [number, number] = [0.45, 0],
  maxRadiusScale = 0.66,
): Vec3Tuple | null {
  const s = reachM / 0.92;
  const step = 0.06 * Math.max(s, 0.5);
  const candidates: Vec3Tuple[] = [];
  for (let radius = 0.3 * s; radius <= maxRadiusScale * s + extraRadiusM + 1e-9; radius += step) {
    for (let deg = -80; deg <= 80; deg += 10) {
      const t = (deg * Math.PI) / 180;
      candidates.push([radius * Math.cos(t), height, radius * Math.sin(t)]);
    }
  }
  const [px, pz] = [prefer[0] * s, prefer[1] * s];
  candidates.sort((p, q) => Math.hypot(p[0] - px, p[2] - pz) - Math.hypot(q[0] - px, q[2] - pz));
  return (
    candidates.find(
      (p) =>
        Math.hypot(p[0], p[2]) > r + BASE_CLEARANCE_M &&
        existing.every(
          (o) => Math.hypot(o.initialPosition[0] - p[0], o.initialPosition[2] - p[2]) > footprintRadius(o) + r + 0.015,
        ),
    ) ?? null
  );
}

/**
 * Lay the lab out for a robot's reach. The default layout is designed for the 0.92 m Axis-6R and is
 * returned unchanged for it (seeded demos depend on it). For smaller arms, props outside ~75% of
 * reach are moved, in order, to the nearest free reachable spot; props already in reach keep their
 * place, and anything that cannot fit stays where it was. The input list is not modified.
 */
export function layoutForReach(
  specs: SceneObjectSpec[],
  reachM: number,
  /** Bench areas to keep clear, as [x, z, radius] (e.g. under the robot's resting gripper). */
  keepOut: Array<[number, number, number]> = [],
): SceneObjectSpec[] {
  if (reachM >= 0.9) return specs;
  // Containers first: they are biggest and hardest to fit
  const order = [...specs].sort((a, b) => Number(b.kind === 'container') - Number(a.kind === 'container'));
  // Keep-out zones act as invisible round obstacles in the overlap checks
  const placed: SceneObjectSpec[] = keepOut.map(([x, z, r], i) => ({
    id: `__keepout_${i}`,
    name: '',
    kind: 'sphere',
    color: '',
    graspable: false,
    dimensions: [r, r, r],
    mass: 0,
    initialPosition: [x, 0, z],
    initialQuaternion: [0, 0, 0, 1],
  }));
  const result = new Map<string, SceneObjectSpec>();
  for (const spec of order) {
    const [x, , z] = spec.initialPosition;
    const r = footprintRadius(spec);
    const d = Math.hypot(x, z);
    const inReach = d <= 0.75 * reachM && d > r + BASE_CLEARANCE_M;
    const clear = placed.every(
      (o) => Math.hypot(o.initialPosition[0] - x, o.initialPosition[2] - z) > footprintRadius(o) + r + 0.015,
    );
    let next = spec;
    if (!inReach || !clear) {
      const isContainer = spec.kind === 'container';
      const y = spec.initialPosition[1];
      // Trays go off to the side like on the Axis-6R (only their near edge needs to be in reach);
      // if nothing fits in reach, fall back to just past the edge of reach rather than far away.
      const spot =
        findFreeSpot(r, y, placed, reachM, isContainer ? r : 0, isContainer ? [0.42, -0.4] : [0.45, 0]) ??
        findFreeSpot(r, y, placed, reachM, isContainer ? r : 0, isContainer ? [0.42, -0.4] : [0.45, 0], 1.0);
      if (spot) next = { ...spec, initialPosition: spot };
    }
    placed.push(next);
    result.set(spec.id, next);
  }
  return specs.map((s) => result.get(s.id) ?? s);
}

/**
 * Lab layout for a robot: out-of-reach props moved within reach for small arms, keeping a 7 cm
 * circle clear under the resting gripper (on the hobby arms it rests ~4 cm above the bench and
 * would shove anything placed there). Used by the simulator and by the seeded demos.
 */
export function labLayoutFor(specs: SceneObjectSpec[], robot: RobotModelConfig): SceneObjectSpec[] {
  const tcp = computeForwardKinematics(homeAnglesOf(robot), robot).tcpPosition;
  return layoutForReach(specs, robot.maxReachMeters, [[tcp[0], tcp[2], 0.07]]);
}

/**
 * Build a scene spec for an inventory item at the first free reachable spot on the bench
 * (polar grid in front of the robot, nearest to the usual work area first). Null if full.
 */
export function createSpecFromInventory(
  item: InventoryItem,
  existing: SceneObjectSpec[],
  /** Robot reach (m): spots are searched within ~35-72% of it (0.92 m = Axis-6R). */
  reachM = 0.92,
): SceneObjectSpec | null {
  // Count existing copies (incl. an original whose id is the bare template id, e.g. 'cube_red')
  const n =
    existing.filter((o) => o.id === item.templateId || o.id.startsWith(`${item.templateId}_`)).length + 1;
  let id = `${item.templateId}_${n}`;
  for (let k = n; existing.some((o) => o.id === id); k++) id = `${item.templateId}_${k + 1}`;

  const free = findFreeSpot(footprintRadius(item), restHeight(item), existing, reachM);
  if (!free) return null;

  return {
    id,
    name: n > 1 ? `${item.name} #${n}` : item.name,
    kind: item.kind,
    color: item.color,
    graspable: true,
    dimensions: [...item.dimensions] as Vec3Tuple,
    mass: Number(inventoryMassKg(item).toFixed(4)),
    initialPosition: free,
    initialQuaternion: [0, 0, 0, 1],
  };
}

/** Spawn a copy of an existing prop (same size, mass, color) at the next free reachable spot. */
export function duplicateSpec(spec: SceneObjectSpec, existing: SceneObjectSpec[], reachM = 0.92): SceneObjectSpec | null {
  if (spec.kind === 'container') return null;
  return createSpecFromInventory(
    {
      templateId: spec.id.replace(/_\d+$/, ''),
      name: spec.name.replace(/ #\d+$/, ''),
      kind: spec.kind,
      color: spec.color,
      dimensions: spec.dimensions,
      material: '',
      massKg: spec.mass,
    },
    existing,
    reachM,
  );
}

export const SCENE_STORAGE_KEY = 'axislab_scene_objects_v1';

export function loadSceneObjects(): SceneObjectSpec[] {
  if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_SCENE_OBJECTS;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SCENE_STORAGE_KEY) ?? 'null');
    const valid =
      Array.isArray(parsed) &&
      parsed.every(
        (o) => typeof o?.id === 'string' && Array.isArray(o.initialPosition) && Array.isArray(o.dimensions) && typeof o.mass === 'number',
      );
    return valid && parsed.length > 0 ? (parsed as SceneObjectSpec[]) : DEFAULT_SCENE_OBJECTS;
  } catch {
    return DEFAULT_SCENE_OBJECTS;
  }
}

export function saveSceneObjects(objects: SceneObjectSpec[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SCENE_STORAGE_KEY, JSON.stringify(objects));
  } catch {
    // Ignore storage quota errors
  }
}

// ---- Floor markers (labels painted on the bench) ----

/** The pick ring under the red cube and the flip ring under the bottle, as in the original lab. */
export const DEFAULT_FLOOR_MARKERS: FloorMarker[] = [
  { id: 'marker_pick', shape: 'circle', color: '#f59e0b', sizeM: 0.052, position: null, followId: 'cube_red' },
  { id: 'marker_flip', shape: 'circle', color: '#38bdf8', sizeM: 0.048, position: null, followId: 'bottle_flip' },
];

const MARKER_COLORS = ['#f59e0b', '#38bdf8', '#34d399', '#f472b6', '#a78bfa'];

/** A new marker near the middle of the bench, offset so repeated adds don't stack exactly. */
export function createFloorMarker(shape: FloorMarker['shape'], existing: FloorMarker[]): FloorMarker {
  const n = existing.length;
  let i = n + 1;
  while (existing.some((m) => m.id === `marker_${shape}_${i}`)) i++;
  return {
    id: `marker_${shape}_${i}`,
    shape,
    color: MARKER_COLORS[n % MARKER_COLORS.length],
    sizeM: shape === 'circle' ? 0.05 : 0.06,
    position: [0.4 + (n % 4) * 0.06, -0.1 + (Math.floor(n / 4) % 3) * 0.06],
  };
}

/** Where a marker is drawn: its own position, else under the prop it follows (null if that is gone). */
export function floorMarkerPosition(marker: FloorMarker, specs: SceneObjectSpec[]): [number, number] | null {
  if (marker.position) return marker.position;
  const s = specs.find((o) => o.id === marker.followId);
  return s ? [s.initialPosition[0], s.initialPosition[2]] : null;
}

export const MARKER_STORAGE_KEY = 'axislab_floor_markers_v1';

export function loadFloorMarkers(): FloorMarker[] {
  if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_FLOOR_MARKERS;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(MARKER_STORAGE_KEY) ?? 'null');
    const valid =
      Array.isArray(parsed) &&
      parsed.every(
        (m) =>
          typeof m?.id === 'string' &&
          (m.shape === 'circle' || m.shape === 'square') &&
          typeof m.sizeM === 'number' &&
          (m.position === null || (Array.isArray(m.position) && m.position.length === 2)),
      );
    return valid ? (parsed as FloorMarker[]) : DEFAULT_FLOOR_MARKERS;
  } catch {
    return DEFAULT_FLOOR_MARKERS;
  }
}

export function saveFloorMarkers(markers: FloorMarker[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(MARKER_STORAGE_KEY, JSON.stringify(markers));
  } catch {
    // Ignore storage quota errors
  }
}
