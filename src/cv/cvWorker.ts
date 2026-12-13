/// <reference lib="webworker" />
import {
  engineExtractGarments,
  engineExtractPerson,
  engineSelfTest,
  runMoveNet,
} from './cvEngine';
import type { ExtractionMode } from '../domain/types';

self.onmessage = async (ev: MessageEvent) => {
  const { id, type, payload } = ev.data;
  try {
    if (type === 'selfTest') {
      const result = await engineSelfTest();
      self.postMessage({ id, ok: true, result });
      return;
    }
    if (type === 'detectPose') {
      const { rgba, width, height } = payload;
      const result = await runMoveNet(rgba, width, height);
      self.postMessage({ id, ok: true, result });
      return;
    }
    if (type === 'extractPerson') {
      const { rgba, width, height } = payload;
      const result = await engineExtractPerson(rgba, width, height);
      self.postMessage({ id, ok: true, result }, [result.mask.buffer as ArrayBuffer]);
      return;
    }
    if (type === 'extractGarments') {
      const { rgba, width, height, mode } = payload as {
        rgba: Uint8ClampedArray;
        width: number;
        height: number;
        mode: ExtractionMode;
      };
      const result = await engineExtractGarments(rgba, width, height, mode);
      const buffers = result.items.map((i) => i.mask.buffer as ArrayBuffer);
      self.postMessage({ id, ok: true, result }, buffers);
      return;
    }
    throw new Error(`Bilinmeyen worker komutu: ${type}`);
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
