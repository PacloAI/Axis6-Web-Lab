/**
 * Browser ARS training on a pool of rollout workers. The main thread only runs ArsTrainer (a few
 * thousand flops per iteration) and passes messages; every episode runs in a worker, so training
 * scales with the CPU cores and the viewer keeps its frame rate.
 */
import type { Demonstration } from '../robotics/types';
import { ArsTrainer, emptyObsStats, mergeObsStats, type ArsConfig, type ArsProgress, type LinearPolicy } from './ars';
import type { RolloutRequest, RolloutResponse } from './rollout.worker';

/** Fixed seed for live previews, so each iteration attempts the same goal and progress is visible. */
export const PREVIEW_SEED = 1_000_000;

/**
 * Workers to use: leave a core for the UI, and cap the pool because every worker holds its own
 * Rapier WASM instance (memory).
 */
export function defaultWorkerCount(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, Math.min(6, cores - 1));
}

type Payload<T> = T extends unknown ? Omit<T, 'id'> : never;

/** Split `items` into `k` contiguous chunks (order preserved), dropping empty ones. */
function chunk<T>(items: T[], k: number): T[][] {
  const size = Math.ceil(items.length / k);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface ParallelRunCallbacks {
  onProgress: (progress: ArsProgress, preview: Demonstration | null) => void;
  onDone: (stopped: boolean) => void;
  onError: (message: string) => void;
}

export class ParallelArsRun {
  private readonly workers: Worker[];
  private readonly pending = new Map<number, { resolve: (r: RolloutResponse) => void; reject: (e: Error) => void }>();
  private seq = 0;
  private stopped = false;
  private finished = false;

  constructor(
    private readonly config: ArsConfig,
    private readonly options: { workers: number; initialPolicy?: LinearPolicy; preview: () => boolean },
    private readonly cb: ParallelRunCallbacks,
  ) {
    this.workers = Array.from({ length: Math.max(1, options.workers) }, () => {
      const w = new Worker(new URL('./rollout.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<RolloutResponse>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        if (e.data.type === 'error') p.reject(new Error(e.data.message));
        else p.resolve(e.data);
      };
      w.onerror = (e) => this.fail(e.message || 'Worker crashed');
      return w;
    });
    void this.run();
  }

  get workerCount(): number {
    return this.workers.length;
  }

  stop(): void {
    this.stopped = true;
  }

  /** Stop and kill the workers right away (closing the panel). */
  dispose(): void {
    this.stopped = true;
    this.finish();
  }

  private call<T extends RolloutResponse['type']>(
    worker: Worker,
    msg: Payload<RolloutRequest>,
  ): Promise<Extract<RolloutResponse, { type: T }>> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (r: RolloutResponse) => void, reject });
      worker.postMessage({ ...msg, id } as RolloutRequest);
    });
  }

  private fail(message: string): void {
    if (this.finished) return;
    this.finish();
    this.cb.onError(message);
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    for (const w of this.workers) w.terminate();
    for (const p of this.pending.values()) p.reject(new Error('Training stopped'));
    this.pending.clear();
  }

  private async run(): Promise<void> {
    const { config } = this;
    try {
      const ready = await Promise.all(this.workers.map((w) => this.call<'ready'>(w, { type: 'init', config })));
      const trainer = new ArsTrainer(config, ready[0].blank, this.options.initialPolicy);
      while (!trainer.done && !this.stopped) {
        // Perturbation pairs, spread over the pool; returns come back in job order
        const jobs = trainer.nextJobs();
        const parts = chunk(jobs, this.workers.length);
        const replies = await Promise.all(
          parts.map((part, i) =>
            this.call<'directions'>(this.workers[i], {
              type: 'directions',
              policy: trainer.policy,
              jobs: part,
              noise: config.explorationNoise,
            }),
          ),
        );
        const visited = emptyObsStats(trainer.policy.obsSize);
        for (const r of replies) mergeObsStats(visited, r.stats);
        trainer.applyDirections(jobs, replies.flatMap((r) => r.results), visited);

        // Evaluation episodes, also spread over the pool
        const evals = await Promise.all(
          chunk(trainer.evalSeeds(), this.workers.length).map((seeds, i) =>
            this.call<'eval'>(this.workers[i], { type: 'eval', policy: trainer.policy, seeds }),
          ),
        );
        const progress = trainer.recordEval(
          evals.reduce((s, r) => s + r.returnSum, 0),
          evals.reduce((s, r) => s + r.successes, 0),
        );
        const preview = this.options.preview()
          ? (
              await this.call<'preview'>(this.workers[0], {
                type: 'preview',
                policy: progress.policy,
                seed: PREVIEW_SEED,
                label: `live · it ${progress.iteration}`,
              })
            ).demo
          : null;
        if (this.finished) return;
        this.cb.onProgress(progress, preview);
      }
      const stopped = this.stopped;
      this.finish();
      this.cb.onDone(stopped);
    } catch (err) {
      if (!this.finished) this.fail(err instanceof Error ? err.message : String(err));
    }
  }
}
