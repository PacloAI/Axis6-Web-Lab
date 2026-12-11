import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSampleBottleFlipDemo,
  buildSamplePickAndPlaceDemo,
  buildServoArmPickPlaceDemo,
  createDemoFrame,
  interpolateDemoAtTime,
  interpolateObjectsAtTime,
  parseDemonstrationImport,
  serializeDemoToCSV,
  serializeDemoToJSON,
  updateDemoTiming,
} from './dataset';
import { computeForwardKinematics } from './kinematics';
import { AXIS6_ROBOT_CONFIG, HOME_JOINT_ANGLES_DEG, SO101_ROBOT_CONFIG } from './robotModel';

test('Sample Pick & Place demo builds valid frames and reaches cube and bin', () => {
  const demo = buildSamplePickAndPlaceDemo();
  assert.equal(demo.frames.length, 10);
  assert.equal(demo.durationMs, 7400);

  const graspFrame = demo.frames.find((f) => f.action === 'Close Gripper');
  assert.ok(graspFrame);
  assert.equal(graspFrame.isGrasping, true);
  assert.equal(graspFrame.graspedObjectId, 'cube_red');
  // TCP should be close to red cube at [0.46, 0.036, 0.14]
  assert.ok(Math.abs(graspFrame.tcpPosition[0] - 0.46) < 0.01);
  assert.ok(Math.abs(graspFrame.tcpPosition[2] - 0.14) < 0.01);
});

test('Sample Bottle Flip demo grasps bottle_flip, executes flick, and releases mid-arc', () => {
  const demo = buildSampleBottleFlipDemo();
  assert.equal(demo.id, 'demo_sample_bottle_flip');
  assert.equal(demo.durationMs, demo.frames[demo.frames.length - 1].timestampMs);
  // Realism: no joint may exceed its rated speed between keyframes (1 ms rounding slack)
  for (let k = 1; k < demo.frames.length; k++) {
    const a = demo.frames[k - 1], b = demo.frames[k];
    const dtSec = (b.timestampMs - a.timestampMs + 1) / 1000;
    AXIS6_ROBOT_CONFIG.joints.forEach((j, i) => {
      const speed = Math.abs(b.jointAnglesDeg[i] - a.jointAnglesDeg[i]) / dtSec;
      assert.ok(speed <= j.maxSpeedDegPerSec, `${j.id} ${speed.toFixed(0)} deg/s into ${b.action}`);
    });
  }
  const flipFrame = demo.frames.find((f) => f.action === 'Bottle Flip');
  const releaseFrame = demo.frames.find((f) => f.action === 'Open Gripper');
  assert.ok(flipFrame && releaseFrame);
  assert.equal(flipFrame.isGrasping, true);
  assert.equal(flipFrame.graspedObjectId, 'bottle_flip');
  assert.equal(releaseFrame.isGrasping, false);
  assert.equal(releaseFrame.graspedObjectId, null);
  assert.ok(releaseFrame.timestampMs > flipFrame.timestampMs);
});

test('interpolateObjectsAtTime lerps recorded prop poses between frames', () => {
  const frame = (t: number, x: number) =>
    createDemoFrame({
      timestampMs: t,
      jointAnglesDeg: HOME_JOINT_ANGLES_DEG,
      gripperWidthMm: 60,
      isGrasping: false,
      graspedObjectId: null,
      objects: [{ id: 'ball', position: [x, 0.1, 0], quaternion: [0, 0, 0, 1] }],
      action: 'Idle',
    });
  const demo = { ...buildSamplePickAndPlaceDemo(), frames: [frame(0, 0), frame(100, 1)], durationMs: 100 };
  assert.ok(Math.abs(interpolateObjectsAtTime(demo, 25)[0].position[0] - 0.25) < 1e-9);
  assert.equal(interpolateObjectsAtTime(demo, 500)[0].position[0], 1);
  assert.deepEqual(interpolateObjectsAtTime(demo, 50)[0].quaternion, [0, 0, 0, 1]);
});

test('interpolateDemoAtTime interpolates smoothly between frames', () => {
  const demo = buildSamplePickAndPlaceDemo();
  const mid = interpolateDemoAtTime(demo, 450);
  assert.ok(mid);
  assert.ok(mid.jointAnglesDeg[1] !== HOME_JOINT_ANGLES_DEG[1]);
  assert.ok(mid.gripperWidthMm >= 48 && mid.gripperWidthMm <= 74);
});

test('serializeDemoToCSV produces expected columns and row count', () => {
  const demo = buildSamplePickAndPlaceDemo();
  const csv = serializeDemoToCSV(demo);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, demo.frames.length + 1);
  assert.ok(lines[0].startsWith('timestamp_ms,action,j1_deg,j2_deg'));
  assert.ok(lines[0].includes('objects_json'));
});

test('serializeDemoToJSON produces valid JSON with schema metadata', () => {
  const demo = buildSamplePickAndPlaceDemo();
  const json = serializeDemoToJSON(demo);
  const parsed = JSON.parse(json);
  assert.equal(parsed.schema, 'axislab.demonstration.v1');
  assert.equal(parsed.demonstration.frames.length, demo.frames.length);
});

test('updateDemoTiming normalizes timestamps starting at zero', () => {
  const f1 = createDemoFrame({
    timestampMs: 1500,
    jointAnglesDeg: HOME_JOINT_ANGLES_DEG,
    gripperWidthMm: 60,
    isGrasping: false,
    graspedObjectId: null,
    objects: [],
    action: 'Home',
  });
  const f2 = createDemoFrame({
    timestampMs: 2750,
    jointAnglesDeg: HOME_JOINT_ANGLES_DEG,
    gripperWidthMm: 30,
    isGrasping: false,
    graspedObjectId: null,
    objects: [],
    action: 'Close Gripper',
  });
  const updated = updateDemoTiming({
    id: 'test',
    name: 'Test',
    taskType: 'Pick Object',
    createdAt: '',
    updatedAt: '',
    durationMs: 0,
    frames: [f2, f1],
  });
  assert.equal(updated.frames[0].timestampMs, 0);
  assert.equal(updated.frames[1].timestampMs, 1250);
  assert.equal(updated.durationMs, 1250);
});

test('frames store the TCP of the robot they were recorded on', () => {
  const demo = buildServoArmPickPlaceDemo(SO101_ROBOT_CONFIG);
  assert.equal(demo.robotId, SO101_ROBOT_CONFIG.id);
  for (const f of demo.frames) {
    const fk = computeForwardKinematics(f.jointAnglesDeg, SO101_ROBOT_CONFIG).tcpPosition;
    assert.ok(Math.hypot(fk[0] - f.tcpPosition[0], fk[1] - f.tcpPosition[1], fk[2] - f.tcpPosition[2]) < 1e-9);
  }
});

test('exported demonstrations import back (single file, list, other robots)', () => {
  const so = buildServoArmPickPlaceDemo(SO101_ROBOT_CONFIG);
  const json = serializeDemoToJSON(so);
  assert.equal(JSON.parse(json).robotModel, SO101_ROBOT_CONFIG.id);
  const { demos, skipped } = parseDemonstrationImport(json);
  assert.deepEqual(skipped, []);
  assert.equal(demos.length, 1);
  assert.equal(demos[0].robotId, SO101_ROBOT_CONFIG.id);
  assert.notEqual(demos[0].id, so.id);
  assert.equal(demos[0].frames.length, so.frames.length);
  assert.deepEqual(demos[0].frames.map((f) => f.jointAnglesDeg), so.frames.map((f) => f.jointAnglesDeg));
  assert.equal(demos[0].durationMs, so.durationMs);
  const list = parseDemonstrationImport(JSON.stringify([JSON.parse(json), buildSamplePickAndPlaceDemo()]));
  assert.equal(list.demos.length, 2);
});

test('demonstration import skips malformed input and never trusts stored poses', () => {
  assert.deepEqual(parseDemonstrationImport('{oops').demos, []);
  const demo = buildSamplePickAndPlaceDemo();
  const broken = {
    ...demo,
    frames: demo.frames.map((f, i) => (i === 1 ? { ...f, jointAnglesDeg: [1, 2] } : { ...f, tcpPosition: [9, 9, 9] })),
  };
  const { demos } = parseDemonstrationImport(JSON.stringify(broken));
  assert.equal(demos[0].frames.length, demo.frames.length - 1);
  assert.notDeepEqual(demos[0].frames[0].tcpPosition, [9, 9, 9]);
  const r = parseDemonstrationImport(JSON.stringify([{ name: 'x', frames: [] }, { ...demo, robotId: 'unknown-arm' }]));
  assert.equal(r.demos.length, 0);
  assert.equal(r.skipped.length, 2);
});
