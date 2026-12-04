import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFloorMarker,
  createSpecFromInventory,
  DEFAULT_FLOOR_MARKERS,
  duplicateSpec,
  floorMarkerPosition,
  inventoryMassKg,
  LAB_INVENTORY,
  layoutForReach,
} from './labInventory';
import { DEFAULT_SCENE_OBJECTS } from './robotModel';
import type { SceneObjectSpec } from './types';

const item = (id: string) => LAB_INVENTORY.find((i) => i.templateId === id)!;

test('inventory mass = density x volume (or explicit mass)', () => {
  // 50 mm aluminium cube: 0.05^3 m^3 x 2700 kg/m^3 = 0.3375 kg
  assert.ok(Math.abs(inventoryMassKg(item('cube_alu_50')) - 0.3375) < 1e-9);
  // Brass weight is sized to be ~100 g
  assert.ok(Math.abs(inventoryMassKg(item('weight_brass_100')) - 0.1) < 0.01);
  assert.equal(inventoryMassKg(item('beaker_100')), 0.065);
});

test('duplicating a prop spawns a distinct copy with the same physical properties', () => {
  const red = DEFAULT_SCENE_OBJECTS.find((o) => o.id === 'cube_red')!;
  const copy = duplicateSpec(red, DEFAULT_SCENE_OBJECTS)!;
  assert.equal(copy.id, 'cube_red_2');
  assert.equal(copy.name, 'Red Calibration Cube #2');
  assert.equal(copy.mass, red.mass);
  assert.deepEqual(copy.dimensions, red.dimensions);
  const tray = DEFAULT_SCENE_OBJECTS.find((o) => o.kind === 'container')!;
  assert.equal(duplicateSpec(tray, DEFAULT_SCENE_OBJECTS), null);
});

test('layoutForReach keeps the Axis-6R layout and brings props within reach of small arms', () => {
  assert.equal(layoutForReach(DEFAULT_SCENE_OBJECTS, 0.92), DEFAULT_SCENE_OBJECTS);
  const before = JSON.stringify(DEFAULT_SCENE_OBJECTS);
  for (const reach of [0.4, 0.3]) {
    const l = layoutForReach(DEFAULT_SCENE_OBJECTS, reach);
    assert.deepEqual(l.map((o) => o.id), DEFAULT_SCENE_OBJECTS.map((o) => o.id));
    for (const o of l) {
      const [x, , z] = o.initialPosition;
      const footprint = o.kind === 'container' ? Math.hypot(o.dimensions[0], o.dimensions[2]) / 2 : 0;
      // Props within ~85% of reach; trays need only their near edge in reach
      assert.ok(Math.hypot(x, z) - footprint <= 0.85 * reach, `${o.id} out of reach at ${reach}: ${o.initialPosition}`);
      assert.ok(Math.hypot(x, z) > 0.07, `${o.id} overlaps the robot base`);
      for (const p of l) {
        if (p === o) continue;
        const gap = Math.hypot(p.initialPosition[0] - x, p.initialPosition[2] - z);
        const r = (s: typeof o) => (s.kind === 'cube' || s.kind === 'container' ? Math.hypot(s.dimensions[0], s.dimensions[2]) / 2 : s.dimensions[0]);
        assert.ok(gap > r(o) + r(p), `${o.id} overlaps ${p.id} at reach ${reach}`);
      }
    }
  }
  assert.equal(JSON.stringify(DEFAULT_SCENE_OBJECTS), before, 'input layout is not modified');
});

test('added items get unique ids and free, reachable, non-overlapping spots', () => {
  let scene: SceneObjectSpec[] = [...DEFAULT_SCENE_OBJECTS];
  for (let i = 0; i < 12; i++) {
    const spec = createSpecFromInventory(item('cube_pla_40'), scene);
    assert.ok(spec, `no spot for item ${i}`);
    assert.ok(!scene.some((o) => o.id === spec.id), `duplicate id ${spec.id}`);
    const [x, y, z] = spec.initialPosition;
    assert.ok(Math.hypot(x, z) <= 0.7 && x > 0, 'within reach in front of the robot');
    assert.ok(Math.abs(y - 0.02) < 1e-9, 'rests on the bench');
    for (const o of scene) {
      assert.ok(Math.hypot(o.initialPosition[0] - x, o.initialPosition[2] - z) > 0.04, `overlaps ${o.id}`);
    }
    scene = [...scene, spec];
  }
});

test('floor markers follow their prop until moved, and new markers get unique ids', () => {
  const pick = DEFAULT_FLOOR_MARKERS.find((m) => m.id === 'marker_pick')!;
  const cube = DEFAULT_SCENE_OBJECTS.find((o) => o.id === 'cube_red')!;
  assert.deepEqual(floorMarkerPosition(pick, DEFAULT_SCENE_OBJECTS), [cube.initialPosition[0], cube.initialPosition[2]]);
  assert.deepEqual(floorMarkerPosition({ ...pick, position: [0.1, 0.2] }, DEFAULT_SCENE_OBJECTS), [0.1, 0.2]);
  // The followed prop was removed: nothing to draw
  assert.equal(floorMarkerPosition(pick, DEFAULT_SCENE_OBJECTS.filter((o) => o.id !== 'cube_red')), null);

  const a = createFloorMarker('square', DEFAULT_FLOOR_MARKERS);
  const b = createFloorMarker('square', [...DEFAULT_FLOOR_MARKERS, a]);
  assert.notEqual(a.id, b.id);
  assert.notDeepEqual(a.position, b.position);
  assert.equal(a.shape, 'square');
});
