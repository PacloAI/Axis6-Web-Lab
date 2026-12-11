// Rollout worker: one RobotArmEnv per worker; the main thread farms ARS episodes out to a pool of
// these (see parallelTrainer.ts), so training uses every core and the 3D viewer stays responsive.
// (No `lib="webworker"` reference: it clashes with the project's DOM lib; DOM typings cover this.)
import { ensureRapierInitialized } from '../physics/rapierWorld';
import { getRobotModel } from '../robotics/robotModel';
import type { Demonstration } from '../robotics/types';
import {
  createPolicy,
  rolloutToDemonstration,
  runDirections,
  runEval,
  type ArsConfig,
  type DirectionJob,
  type DirectionResult,
  type LinearPolicy,
  type ObsStats,
} from './ars';
import { NO_RANDOMIZATION, RobotArmEnv } from './env';

export type RolloutRequest = { id: number } & (
  | { type: 'init'; config: ArsConfig }
  | { type: 'directions'; policy: LinearPolicy; jobs: DirectionJob[]; noise: number }
  | { type: 'eval'; policy: LinearPolicy; seeds: number[] }
  | { type: 'preview'; policy: LinearPolicy; seed: number; label: string }
);

export type RolloutResponse = { id: number } & (
  | { type: 'ready'; blank: LinearPolicy }
  | { type: 'directions'; results: DirectionResult[]; stats: ObsStats }
  | { type: 'eval'; returnSum: number; successes: number }
  | { type: 'preview'; demo: Demonstration }
  | { type: 'error'; message: string }
);

let env: RobotArmEnv | null = null;
const post = (msg: RolloutResponse) => self.postMessage(msg);

self.onmessage = async (e: MessageEvent<RolloutRequest>) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') {
      await ensureRapierInitialized();
      env?.dispose();
      const c = msg.config;
      env = new RobotArmEnv(c.taskId, c.randomization, c.actionMode, getRobotModel(c.robotId));
      post({ id: msg.id, type: 'ready', blank: createPolicy(env) });
      return;
    }
    if (msg.type === 'preview') {
      // Default scene, no randomization: what the viewer shows matches the recorded rollout
      const { demo } = rolloutToDemonstration(msg.policy, msg.seed, NO_RANDOMIZATION, msg.label);
      post({ id: msg.id, type: 'preview', demo });
      return;
    }
    if (!env) throw new Error('Worker not initialized');
    if (msg.type === 'directions') {
      post({ id: msg.id, type: 'directions', ...runDirections(env, msg.policy, msg.jobs, msg.noise) });
    } else {
      post({ id: msg.id, type: 'eval', ...runEval(env, msg.policy, msg.seeds) });
    }
  } catch (err) {
    post({ id: msg.id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
