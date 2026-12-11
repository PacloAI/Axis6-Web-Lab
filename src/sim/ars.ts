/**
 * Augmented Random Search (ARS V2-t, Mania et al. 2018): a linear policy with observation
 * normalization, trained by finite-difference random search. A standard MuJoCo baseline that is
 * small enough to run in a browser worker.
 */
import { createDemoFrame } from '../robotics/dataset';
import { getRobotModel, ROBOT_MODELS } from '../robotics/robotModel';
import { BALANCE_BALL_ID } from './balance';
import type { ActionType, DemoFrame, Demonstration, Vec3Tuple } from '../robotics/types';
import {
  CONTROL_DT,
  gaussian,
  makeRng,
  NO_RANDOMIZATION,
  RobotArmEnv,
  TASKS,
  type ActionMode,
  type DomainRandomization,
  type TaskId,
} from './env';

export interface ArsConfig {
  taskId: TaskId;
  actionMode: ActionMode;
  /** Robot model id (see ROBOT_MODELS). */
  robotId: string;
  iterations: number;
  /** Random directions sampled per iteration (N). */
  directions: number;
  /** Best directions used for the update (b <= N). */
  topDirections: number;
  /** Learning rate (alpha). */
  stepSize: number;
  /** Exploration noise std on the weights (nu). */
  explorationNoise: number;
  /** Episodes used to evaluate the current policy each iteration. */
  evalEpisodes: number;
  seed: number;
  randomization: DomainRandomization;
}

export const DEFAULT_ARS_CONFIG: Omit<ArsConfig, 'taskId' | 'randomization' | 'robotId'> = {
  actionMode: 'ee_delta',
  // Tuned on 'reach' (ee_delta): ~100% success at the best checkpoint within ~100 iterations
  iterations: 100,
  directions: 32,
  topDirections: 16,
  stepSize: 0.3,
  explorationNoise: 0.2,
  evalEpisodes: 8,
  seed: 1,
};

/** Serializable linear policy: action = clip(W * (obs - mean) / std, -1, 1). */
export interface LinearPolicy {
  schema: 'axislab.linear-policy.v1';
  taskId: TaskId;
  actionMode: ActionMode;
  robotId: string;
  obsSize: number;
  actionSize: number;
  /** Row-major actionSize x obsSize. */
  weights: number[];
  obsMean: number[];
  obsStd: number[];
}

export interface ArsProgress {
  iteration: number;
  meanReturn: number;
  successRate: number;
  episodes: number;
  elapsedMs: number;
  policy: LinearPolicy;
  /** Best checkpoint so far by eval return (ARS is noisy between iterations). */
  best: { iteration: number; meanReturn: number; successRate: number; policy: LinearPolicy };
}

export function createPolicy(env: RobotArmEnv): LinearPolicy {
  const { obsSize, actionSize } = env;
  return {
    schema: 'axislab.linear-policy.v1',
    taskId: env.task.id,
    robotId: env.robot.id,
    actionMode: env.actionMode,
    obsSize,
    actionSize,
    weights: new Array(obsSize * actionSize).fill(0),
    obsMean: new Array(obsSize).fill(0),
    obsStd: new Array(obsSize).fill(1),
  };
}

export function policyAct(p: LinearPolicy, obs: number[], weights = p.weights): number[] {
  const x = obs.map((v, j) => (v - p.obsMean[j]) / p.obsStd[j]);
  const action = new Array(p.actionSize);
  for (let i = 0; i < p.actionSize; i++) {
    let s = 0;
    for (let j = 0; j < p.obsSize; j++) s += weights[i * p.obsSize + j] * x[j];
    action[i] = Math.max(-1, Math.min(1, s));
  }
  return action;
}

/** Run one episode; `onStep` sees every step (used to record demos and normalization stats). */
export function rollout(
  env: RobotArmEnv,
  policy: LinearPolicy,
  seed: number,
  weights = policy.weights,
  onStep?: (obs: number[], action: number[]) => void,
): { return: number; success: boolean; steps: number } {
  let obs = env.reset(seed);
  let total = 0;
  let success = false;
  for (;;) {
    const action = policyAct(policy, obs, weights);
    onStep?.(obs, action);
    const r = env.step(action);
    total += r.reward;
    success ||= r.info.success;
    obs = r.obs;
    if (r.terminated || r.truncated) return { return: total, success, steps: r.info.step };
  }
}

/**
 * Roll a policy out once and record it as a regular Demonstration (one frame per control step),
 * so it replays in the viewer and exports through the existing JSON/CSV dataset pipeline.
 */
export function rolloutToDemonstration(
  policy: LinearPolicy,
  seed: number,
  randomization: DomainRandomization = NO_RANDOMIZATION,
  label = 'ARS policy',
): { demo: Demonstration; return: number; success: boolean } {
  const env = new RobotArmEnv(policy.taskId, randomization, policy.actionMode, getRobotModel(policy.robotId));
  try {
    const frames: DemoFrame[] = [];
    const snap = (step: number, action: ActionType) =>
      frames.push(
        createDemoFrame({
          timestampMs: step * CONTROL_DT * 1000,
          jointAnglesDeg: env.jointAnglesDeg,
          gripperWidthMm: env.gripperWidthMm,
          isGrasping: env.graspedObjectId !== null,
          graspedObjectId: env.graspedObjectId,
          // Balance only involves the ball; replaying the rest would move the viewer's bench props
          objects: env.physics
            .getObjectSnapshots()
            .filter((o) => env.task.tool !== 'plate' || o.id === BALANCE_BALL_ID),
          action,
          robot: env.robot,
        }),
      );
    let obs = env.reset(seed);
    snap(0, 'Home');
    let total = 0;
    let success = false;
    for (;;) {
      const wasGrasping = env.graspedObjectId !== null;
      const r = env.step(policyAct(policy, obs));
      total += r.reward;
      success ||= r.info.success;
      obs = r.obs;
      const grasping = env.graspedObjectId !== null;
      snap(
        r.info.step,
        grasping !== wasGrasping
          ? grasping ? 'Close Gripper' : 'Open Gripper'
          : grasping ? 'Move Object' : policy.actionMode === 'ee_delta' ? 'Move Linear' : 'Move Joint',
      );
      if (r.terminated || r.truncated) break;
    }
    const now = new Date().toISOString();
    const demo: Demonstration = {
      id: `demo_policy_${Date.now()}`,
      name: `${env.task.name} · ${label}${success ? ' ✓' : ''}`,
      ...(env.task.id === 'reach' ? { goal: [...env.goal] as Vec3Tuple } : {}),
      robotId: env.robot.id,
      experiment: env.task.tool === 'plate' ? 'balance' : 'workbench',
      replayObjects: true,
      taskType: env.task.name,
      createdAt: now,
      updatedAt: now,
      durationMs: frames[frames.length - 1].timestampMs,
      frames,
    };
    return { demo, return: total, success };
  } finally {
    env.dispose();
  }
}

/** Running observation statistics (Welford), mergeable across workers (Chan et al.). */
export interface ObsStats {
  count: number;
  mean: number[];
  m2: number[];
}

export function emptyObsStats(size: number): ObsStats {
  return { count: 0, mean: new Array(size).fill(0), m2: new Array(size).fill(0) };
}

export function recordObs(s: ObsStats, obs: number[]): void {
  s.count++;
  for (let j = 0; j < obs.length; j++) {
    const d = obs[j] - s.mean[j];
    s.mean[j] += d / s.count;
    s.m2[j] += d * (obs[j] - s.mean[j]);
  }
}

/** Merge `b` into `a` (parallel variance formula). */
export function mergeObsStats(a: ObsStats, b: ObsStats): void {
  if (b.count === 0) return;
  const n = a.count + b.count;
  for (let j = 0; j < a.mean.length; j++) {
    const d = b.mean[j] - a.mean[j];
    a.m2[j] += b.m2[j] + (d * d * a.count * b.count) / n;
    a.mean[j] += (d * b.count) / n;
  }
  a.count = n;
}

/** One ARS perturbation: weight direction + the episode seed shared by its +/- rollouts. */
export interface DirectionJob {
  delta: number[];
  seed: number;
}

export interface DirectionResult {
  plus: number;
  minus: number;
}

/** Evaluate perturbation pairs on one env (runs in a worker or in-process). */
export function runDirections(
  env: RobotArmEnv,
  policy: LinearPolicy,
  jobs: DirectionJob[],
  noise: number,
): { results: DirectionResult[]; stats: ObsStats } {
  const stats = emptyObsStats(policy.obsSize);
  const rec = (obs: number[]) => recordObs(stats, obs);
  const results = jobs.map(({ delta, seed }) => {
    const w = (sign: number) => policy.weights.map((v, i) => v + sign * noise * delta[i]);
    return { plus: rollout(env, policy, seed, w(1), rec).return, minus: rollout(env, policy, seed, w(-1), rec).return };
  });
  return { results, stats };
}

export function runEval(env: RobotArmEnv, policy: LinearPolicy, seeds: number[]): { returnSum: number; successes: number } {
  let returnSum = 0;
  let successes = 0;
  for (const seed of seeds) {
    const r = rollout(env, policy, seed);
    returnSum += r.return;
    if (r.success) successes++;
  }
  return { returnSum, successes };
}

/** Pseudo-sample count given to an imported policy's normalization stats, so they adapt gradually. */
const IMPORTED_STATS_WEIGHT = 500;

const clonePolicy = (p: LinearPolicy): LinearPolicy => ({
  ...p,
  weights: [...p.weights],
  obsMean: [...p.obsMean],
  obsStd: [...p.obsStd],
});

/**
 * ARS update logic without any environment: it plans the perturbations of an iteration, takes the
 * rollout returns from wherever they ran (in-process or a pool of workers) and updates the policy.
 * Can continue from an existing policy (fine-tuning an imported or earlier checkpoint).
 */
export class ArsTrainer {
  readonly policy: LinearPolicy;
  iteration = 0;
  episodes = 0;
  best: ArsProgress['best'] | null = null;
  private readonly rng: () => number;
  private readonly stats: ObsStats;
  private readonly startMs = Date.now();

  constructor(
    readonly cfg: ArsConfig,
    /** Zero policy of the right shape for this task / robot / action space. */
    blank: LinearPolicy,
    initial?: LinearPolicy,
  ) {
    if (initial) {
      const mismatch = policyMismatch(initial, blank);
      if (mismatch) throw new Error(`Cannot continue from this policy: ${mismatch}`);
    }
    this.policy = clonePolicy(initial ?? blank);
    this.rng = makeRng(cfg.seed);
    this.stats = emptyObsStats(blank.obsSize);
    if (initial) {
      this.stats.count = IMPORTED_STATS_WEIGHT;
      this.stats.mean = [...initial.obsMean];
      this.stats.m2 = initial.obsStd.map((sd) => sd * sd * IMPORTED_STATS_WEIGHT);
    }
  }

  get done(): boolean {
    return this.iteration >= this.cfg.iterations;
  }

  nextJobs(): DirectionJob[] {
    const n = this.policy.weights.length;
    return Array.from({ length: this.cfg.directions }, () => {
      const delta = Array.from({ length: n }, () => gaussian(this.rng));
      const seed = Math.floor(this.rng() * 2 ** 31); // same episode for +/- (common random numbers)
      return { delta, seed };
    });
  }

  /** Apply the rollout returns of `jobs` (same order) and the observations they visited. */
  applyDirections(jobs: DirectionJob[], results: DirectionResult[], visited: ObsStats): void {
    const { cfg, policy } = this;
    mergeObsStats(this.stats, visited);
    this.episodes += 2 * jobs.length;
    // Update with the top-b directions, scaled by the std of their returns
    const ranked = jobs
      .map((job, k) => ({ delta: job.delta, ...results[k] }))
      .sort((a, b) => Math.max(b.plus, b.minus) - Math.max(a.plus, a.minus));
    const top = ranked.slice(0, Math.min(cfg.topDirections, ranked.length));
    const returns = top.flatMap((r) => [r.plus, r.minus]);
    const mu = returns.reduce((s, v) => s + v, 0) / returns.length;
    const sigma = Math.sqrt(returns.reduce((s, v) => s + (v - mu) ** 2, 0) / returns.length) || 1;
    for (const r of top) {
      const scale = (cfg.stepSize / (top.length * sigma)) * (r.plus - r.minus);
      for (let i = 0; i < policy.weights.length; i++) policy.weights[i] += scale * r.delta[i];
    }
    policy.obsMean = [...this.stats.mean];
    // Floor the std: near-constant inputs (e.g. J4/J6 held still by IK) would otherwise have
    // their numerical noise amplified ~10^4x and swamp the policy.
    policy.obsStd = this.stats.m2.map((v) => Math.max(0.01, Math.sqrt(v / Math.max(1, this.stats.count))));
    this.iteration++;
  }

  /** Fixed seeds, so the learning curve is comparable between iterations. */
  evalSeeds(): number[] {
    return Array.from({ length: this.cfg.evalEpisodes }, (_, e) => 1_000_000 + e);
  }

  recordEval(returnSum: number, successes: number): ArsProgress {
    this.episodes += this.cfg.evalEpisodes;
    const snapshot = clonePolicy(this.policy);
    const meanReturn = returnSum / this.cfg.evalEpisodes;
    const successRate = successes / this.cfg.evalEpisodes;
    if (!this.best || meanReturn > this.best.meanReturn) {
      this.best = { iteration: this.iteration, meanReturn, successRate, policy: snapshot };
    }
    return {
      iteration: this.iteration,
      meanReturn,
      successRate,
      episodes: this.episodes,
      elapsedMs: Date.now() - this.startMs,
      policy: snapshot,
      best: this.best,
    };
  }
}

/** Why `p` cannot be used where `expected` (a zero policy of the target setup) is; null if it fits. */
export function policyMismatch(p: LinearPolicy, expected: LinearPolicy): string | null {
  if (p.taskId !== expected.taskId) return `it was trained on task "${p.taskId}", not "${expected.taskId}"`;
  if (p.robotId !== expected.robotId) return `it was trained on robot "${p.robotId}", not "${expected.robotId}"`;
  if (p.actionMode !== expected.actionMode) return `it uses action space "${p.actionMode}", not "${expected.actionMode}"`;
  if (p.obsSize !== expected.obsSize || p.actionSize !== expected.actionSize) {
    return `its shape ${p.actionSize}x${p.obsSize} does not match ${expected.actionSize}x${expected.obsSize}`;
  }
  return null;
}

const finiteArray = (v: unknown, len: number): v is number[] =>
  Array.isArray(v) && v.length === len && v.every((x) => typeof x === 'number' && Number.isFinite(x));

/**
 * Parse an exported policy file (axislab.linear-policy.v1). Throws with a readable message on
 * anything malformed; the file comes from the user, so every field is checked.
 */
export function parseLinearPolicy(text: string): LinearPolicy {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Not a JSON file');
  }
  const p = raw as Partial<LinearPolicy> | null;
  if (!p || typeof p !== 'object' || p.schema !== 'axislab.linear-policy.v1') {
    throw new Error('Not an AxisLab policy (expected schema "axislab.linear-policy.v1")');
  }
  if (!p.taskId || !(p.taskId in TASKS)) throw new Error(`Unknown task "${String(p.taskId)}"`);
  if (p.actionMode !== 'ee_delta' && p.actionMode !== 'joint_velocity') {
    throw new Error(`Unknown action space "${String(p.actionMode)}"`);
  }
  if (!ROBOT_MODELS.some((r) => r.id === p.robotId)) throw new Error(`Unknown robot "${String(p.robotId)}"`);
  const okSize = (n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= 256;
  if (!okSize(p.obsSize) || !okSize(p.actionSize)) throw new Error('Invalid policy shape');
  const obsSize = p.obsSize as number;
  const actionSize = p.actionSize as number;
  if (!finiteArray(p.weights, obsSize * actionSize)) throw new Error('Weights do not match the policy shape');
  if (!finiteArray(p.obsMean, obsSize) || !finiteArray(p.obsStd, obsSize) || p.obsStd.some((v) => v <= 0)) {
    throw new Error('Invalid observation normalization');
  }
  return {
    schema: 'axislab.linear-policy.v1',
    taskId: p.taskId,
    actionMode: p.actionMode,
    robotId: p.robotId as string,
    obsSize,
    actionSize,
    weights: [...p.weights],
    obsMean: [...p.obsMean],
    obsStd: [...p.obsStd],
  };
}

/**
 * In-process training (tests, Node): yields progress after every iteration; the caller can stop at
 * any time. The browser runs the same ArsTrainer with episodes spread over a worker pool.
 */
export function* trainArs(cfg: ArsConfig, initial?: LinearPolicy): Generator<ArsProgress> {
  const env = new RobotArmEnv(cfg.taskId, cfg.randomization, cfg.actionMode, getRobotModel(cfg.robotId));
  try {
    const trainer = new ArsTrainer(cfg, createPolicy(env), initial);
    while (!trainer.done) {
      const jobs = trainer.nextJobs();
      const { results, stats } = runDirections(env, trainer.policy, jobs, cfg.explorationNoise);
      trainer.applyDirections(jobs, results, stats);
      const ev = runEval(env, trainer.policy, trainer.evalSeeds());
      yield trainer.recordEval(ev.returnSum, ev.successes);
    }
  } finally {
    env.dispose();
  }
}
