import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureRapierInitialized, PHYSICS_SUBSTEP_SEC, RoboticsPhysicsWorld } from './rapierWorld';
import { buildServoArmPickPlaceDemo, interpolateDemoAtTime } from '../robotics/dataset';
import { computeForwardKinematics } from '../robotics/kinematics';
import { labLayoutFor } from '../robotics/labInventory';
import { DEFAULT_SCENE_OBJECTS, KOCH_V11_ROBOT_CONFIG, SO101_ROBOT_CONFIG } from '../robotics/robotModel';

for (const robot of [SO101_ROBOT_CONFIG, KOCH_V11_ROBOT_CONFIG]) {
  test(`${robot.name}: seeded demo carries both cubes into the tray`, async () => {
    await ensureRapierInitialized();
    const layout = labLayoutFor(DEFAULT_SCENE_OBJECTS, robot);
    const w = new RoboticsPhysicsWorld(layout, robot.pedestal);
    const demo = buildServoArmPickPlaceDemo(robot);
    // Same fixed-clock playback as App.tsx: one demo sample per physics step
    for (let t = 0; t <= demo.durationMs + 1500; t += PHYSICS_SUBSTEP_SEC * 1000) {
      const f = interpolateDemoAtTime(demo, Math.min(t, demo.durationMs))!;
      const fk = computeForwardKinematics(f.jointAnglesDeg, robot);
      const g = w.evaluateGrasp(fk.tcpPosition, fk.tcpQuaternion, f.gripperWidthMm, f.gripperWidthMm,
        f.isGrasping ? f.graspedObjectId : null);
      w.updateGripperPose(fk.tcpPosition, fk.tcpQuaternion, g.effectiveWidthMm);
      w.step(PHYSICS_SUBSTEP_SEC);
    }
    const tray = layout.find((o) => o.id === 'bin_target')!.initialPosition;
    const states = w.getObjectStates();
    for (const id of ['cube_red', 'cube_blue']) {
      const p = states.find((s) => s.id === id)!.position;
      const inTray = Math.abs(p[0] - tray[0]) < 0.1 && Math.abs(p[2] - tray[2]) < 0.1 && p[1] < 0.08;
      assert.ok(inTray, `${id} ended at ${p.map((v) => v.toFixed(3))}, tray at ${tray.map((v) => v.toFixed(3))}`);
    }
    w.dispose();
  });
}
