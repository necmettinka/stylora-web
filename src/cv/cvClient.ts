import { engineExtractGarments, engineExtractPerson, engineSelfTest, runMoveNet } from './cvEngine';
import type { ExtractionMode, PoseLandmarks, WardrobeCategory } from '../domain/types';

export interface ExtractedRawItem {
  label: string;
  category: WardrobeCategory;
  subCategory: string;
  mask: Uint8Array;
  uncertain: boolean;
}

interface PendingReq {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
  timeoutId: number;
}

class CvWorkerClient {
  private worker: Worker | null = null;
  private workerBroken = false;
  private reqCounter = 0;
  private pending = new Map<number, PendingReq>();

  private getWorker(): Worker | null {
    if (this.workerBroken) return null;
    if (!this.worker) {
      try {
        this.worker = new Worker(new URL('./cvWorker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (ev) => {
          const { id, ok, result, error } = ev.data;
          const p = this.pending.get(id);
          if (!p) return;
          clearTimeout(p.timeoutId);
          this.pending.delete(id);
          if (ok) p.resolve(result);
          else p.reject(new Error(error || 'Görüntü işleme hatası'));
        };
        this.worker.onerror = () => {
          this.workerBroken = true;
          for (const [id, p] of this.pending.entries()) {
            clearTimeout(p.timeoutId);
            p.reject(new Error('WORKER_UNAVAILABLE'));
            this.pending.delete(id);
          }
          this.worker?.terminate();
          this.worker = null;
        };
      } catch {
        this.workerBroken = true;
        return null;
      }
    }
    return this.worker;
  }

  private async call<T>(type: string, payload: unknown, fallback: () => Promise<T>, timeoutMs = 45000): Promise<T> {
    const w = this.getWorker();
    if (!w) return fallback();

    const id = ++this.reqCounter;
    try {
      return await new Promise<T>((resolve, reject) => {
        const timeoutId = window.setTimeout(() => {
          this.pending.delete(id);
          reject(new Error('İşlem zaman aşımına uğradı.'));
        }, timeoutMs);
        this.pending.set(id, {
          resolve: resolve as (val: unknown) => void,
          reject,
          timeoutId,
        });
        w.postMessage({ id, type, payload });
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'WORKER_UNAVAILABLE') {
        return fallback();
      }
      throw err;
    }
  }

  async runSelfTest(): Promise<boolean> {
    try {
      await this.call(
        'selfTest',
        {},
        async () => {
          return engineSelfTest();
        },
        60000
      );
      return true;
    } catch {
      return false;
    }
  }

  async detectPose(rgba: Uint8ClampedArray, width: number, height: number): Promise<PoseLandmarks> {
    const res = await this.call<PoseLandmarks>(
      'detectPose',
      { rgba, width, height },
      async () => {
        return runMoveNet(rgba, width, height);
      }
    );
    return { ...res, manualVerified: false };
  }

  async extractPerson(
    rgba: Uint8ClampedArray,
    width: number,
    height: number
  ): Promise<{ mask: Uint8Array; pose: PoseLandmarks; backend: string }> {
    return this.call(
      'extractPerson',
      { rgba, width, height },
      async () => {
        return engineExtractPerson(rgba, width, height);
      },
      60000
    );
  }

  async extractGarments(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    mode: ExtractionMode
  ): Promise<{ items: ExtractedRawItem[]; multiPersonWarning: boolean; backend: string }> {
    return this.call(
      'extractGarments',
      { rgba, width, height, mode },
      async () => {
        return engineExtractGarments(rgba, width, height, mode);
      },
      60000
    );
  }
}

export const cvClient = new CvWorkerClient();
