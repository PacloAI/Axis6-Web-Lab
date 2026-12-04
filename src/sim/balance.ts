/**
 * Balance experiment: the arm holds a round plate (instead of the gripper) with a ball on it.
 * Shared by the training env and the live viewer so both build the exact same setup.
 */
import { PLATE_HALF_THICKNESS_M } from '../physics/rapierWorld';
import { computeForwardKinematics } from '../robotics/kinematics';
import { homeAnglesOf } from '../robotics/robotModel';
import type { JointTuple, QuatTuple, RobotModelConfig, SceneObjectSpec, Vec3Tuple } from '../robotics/types';

export const BALANCE_BALL_ID = 'balance_ball';
/** Rubber ball, Ø30 mm, 15 g. */
export const BALANCE_BALL_RADIUS_M = 0.015;

/** Plate size scales with the robot: 16 cm for the hobby arms, ~22 cm for Axis-6R. */
export function plateRadiusFor(robot: RobotModelConfig): number {
  return Math.max(0.08, 0.12 * robot.maxReachMeters);
}

export function balanceBallSpec(): SceneObjectSpec {
  return {
    id: BALANCE_BALL_ID,
    name: 'Balance Ball (rubber Ø30 mm)',
    kind: 'sphere',
    color: '#facc15',
    graspable: false,
    dimensions: [BALANCE_BALL_RADIUS_M, BALANCE_BALL_RADIUS_M, BALANCE_BALL_RADIUS_M],
    mass: 0.015,
    initialPosition: [0, -1, 0], // placed by ballStartPose()
    initialQuaternion: [0, 0, 0, 1],
  };
}

const balanceHomeCache = new Map<string, JointTuple>();

/**
 * Arm pose holding the plate exactly level in front of the robot.
 *
 * With J1 = J4 = J6 = 0 the three pitch joints share one axis, so the tool points straight
 * forward (plate level) exactly when J2 + J3 + J5 = 90°. Rather than asking IK for a level
 * plate (it can stall at a joint limit, e.g. the SO-101 elbow at 97°, leaving a ~0.5° tilt that
 * rolls the ball off in ~2 s), this scans level poses within all joint limits and picks the one
 * whose plate center is closest to a comfortable spot: 50% of reach out, 12% of reach above the
 * shoulder, and above the bench.
 */
export function balanceHomeAngles(robot: RobotModelConfig): JointTuple {
  const cached = balanceHomeCache.get(robot.id);
  if (cached) return cached;
  const j = robot.joints;
  const inLimits = (i: number, v: number) => v >= j[i].minDeg && v <= j[i].maxDeg;
  const shoulderY = j[0].offsetFromParent[1] + j[1].offsetFromParent[1];
  const target: Vec3Tuple = [0.5 * robot.maxReachMeters, shoulderY + 0.12 * robot.maxReachMeters, 0];
  const minHeight = 0.06 + plateRadiusFor(robot) * 0.2; // keep the plate well above the props

  let best: { angles: JointTuple; cost: number } | null = null;
  for (let a = j[1].minDeg; a <= j[1].maxDeg; a += 1) {
    for (let b = j[2].minDeg; b <= j[2].maxDeg; b += 1) {
      const c = 90 - a - b;
      if (!inLimits(4, c)) continue;
      const angles: JointTuple = [0, a, b, 0, c, 0];
      const tcp = computeForwardKinematics(angles, robot).tcpPosition;
      if (tcp[0] <= 0.05 || tcp[1] < minHeight) continue;
      const cost = Math.hypot(tcp[0] - target[0], tcp[1] - target[1]);
      if (!best || cost < best.cost) best = { angles, cost };
    }
  }
  const angles = best?.angles ?? homeAnglesOf(robot);
  balanceHomeCache.set(robot.id, angles);
  return angles;
}

/** Ball resting on the plate at in-plane offset (u, v) from its center (meters). */
export function ballStartPose(
  robot: RobotModelConfig,
  jointAnglesDeg: JointTuple,
  u: number,
  v: number,
): { position: Vec3Tuple; quaternion: QuatTuple } {
  const fk = computeForwardKinematics(jointAnglesDeg, robot);
  const [px, py, pz] = fk.tcpPosition;
  // Plate is ~level at the start pose (in-plane axes ~ world X/Z). Drop the ball from 4 mm so a
  // few degrees of initial tilt never starts it intersecting the plate.
  return {
    position: [px + u, py + PLATE_HALF_THICKNESS_M + BALANCE_BALL_RADIUS_M + 0.004, pz + v],
    quaternion: [0, 0, 0, 1],
  };
}
