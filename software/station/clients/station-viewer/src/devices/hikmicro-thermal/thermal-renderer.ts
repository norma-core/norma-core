// oxlint-disable-next-line import/default -- Vite generates the constructor for an inline worker.
import ThermalWorker from './thermal.worker?worker&inline';
import type { hikmicro } from '@/api/proto.js';
import type { ThermalFrameData, ThermalPalette, ThermalRenderResult } from './thermal';
import type { ThermalRenderRequest, ThermalRenderResponse } from './thermal-worker-protocol';

/** One in flight + one replaceable pending frame, regardless of stream duration. */
export class ThermalFrameRenderer {
  private worker: Worker | null = null;
  private pending: ThermalRenderRequest | null = null;
  private busy = false;
  private disposed = false;
  private timeout: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly onFrame: (result: ThermalRenderResult) => void,
    private readonly onError: (message: string) => void,
  ) {}

  render(envelope: hikmicro.IRxEnvelope, frame: hikmicro.IThermalFrame, palette: ThermalPalette): void {
    if (this.disposed) return;
    // Send only the displayed frame and calibration, not the entire frames block
    // or redundant USB descriptors/calibration chunks. Input buffers stay owned
    // by the shared frame parser; structured clone must not detach them.
    const calibration = envelope.deviceInfo?.calibration;
    this.pending = {
      frame: { payload: frame.payload, y16Encoding: frame.y16Encoding, y16: frame.y16, runtimeBlock: frame.runtimeBlock },
      deviceInfo: { usb: { serialNumber: envelope.deviceInfo?.usb?.serialNumber }, calibration: calibration ? {
        ok: calibration.ok,
        error: calibration.error,
        container: calibration.container,
        factoryBlobOffset: calibration.factoryBlobOffset,
        factoryBlobLength: calibration.factoryBlobLength,
      } : null },
      palette,
    };
    this.pump();
  }

  private clearTimeout(): void {
    if (this.timeout !== null) clearTimeout(this.timeout);
    this.timeout = null;
  }

  private stopWorker(): void {
    this.clearTimeout();
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.onmessageerror = null;
      this.worker.terminate();
      this.worker = null;
    }
    this.busy = false;
  }

  private pump(): void {
    if (this.disposed || this.busy || !this.pending) return;
    try {
      if (!this.worker) {
        const worker = new ThermalWorker();
        this.worker = worker;
        const fail = (message: string) => {
          if (this.worker !== worker || this.disposed) return;
          this.stopWorker();
          this.onError(message);
          this.pump();
        };
        worker.onmessage = ({ data }: MessageEvent<ThermalRenderResponse>) => {
          if (this.worker !== worker || this.disposed) return;
          this.clearTimeout();
          this.busy = false;
          if (data.result) this.onFrame(data.result);
          else this.onError(data.error ?? 'Thermal decoding failed');
          this.pump();
        };
        worker.onerror = event => {
          event.preventDefault();
          fail('Thermal decoder interrupted. Reconnecting…');
        };
        worker.onmessageerror = () => fail('Thermal decoder response could not be read');
      }
      const request = this.pending;
      this.pending = null;
      this.busy = true;
      const worker = this.worker;
      this.timeout = setTimeout(() => {
        if (this.worker !== worker || this.disposed) return;
        this.stopWorker();
        this.onError('Thermal decoder timed out. Reconnecting…');
        this.pump();
      }, 10000);
      // Protobuf byte views often share the entire 25-frame envelope buffer.
      // Compact only at dispatch (not for skipped pending frames), then transfer
      // these owned copies without detaching the parser's original buffers.
      const transfer: Transferable[] = [];
      const owned = (bytes: Uint8Array | null | undefined) => {
        if (!bytes) return bytes;
        const copy = Uint8Array.from(bytes);
        transfer.push(copy.buffer);
        return copy;
      };
      const frame: ThermalFrameData = {
        payload: owned(request.frame.payload),
        y16Encoding: request.frame.y16Encoding,
        y16: owned(request.frame.y16),
        runtimeBlock: owned(request.frame.runtimeBlock),
      };
      const calibration = request.deviceInfo?.calibration;
      const container = owned(calibration?.container) ?? null;
      const deviceInfo = { ...request.deviceInfo, calibration: calibration ? { ...calibration, container } : null };
      worker.postMessage({ ...request, frame, deviceInfo }, transfer);
    } catch (error) {
      this.pending = null;
      this.stopWorker();
      this.onError(error instanceof Error ? error.message : 'Thermal decoder unavailable');
    }
  }

  dispose(): void {
    this.disposed = true;
    this.pending = null;
    this.stopWorker();
  }
}
