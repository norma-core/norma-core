// @vitest-environment happy-dom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usbvideo } from '@/api/proto.js';
import UsbVideoTimelineTrack from './UsbVideoTimelineTrack';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  decode: vi.fn(),
  retryAt: vi.fn(),
}));

vi.mock('@/api/websocket', () => ({ default: { normFs: { read: mocks.read } } }));
vi.mock('./vp8-chain.js', () => ({ isVp8: () => true }));
vi.mock('./vp8-frames.js', () => ({
  decodeUsbVideoPicture: mocks.decode,
  decoderRetryAt: mocks.retryAt,
}));
vi.mock('./VideoPictureCanvas', () => ({ default: () => createElement('canvas') }));

let root: Root | null;
let container: HTMLDivElement;
let streams: EventTarget[];
const firstId = new Uint8Array([1]);
const lastId = new Uint8Array([3]);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  streams = [];
  container = document.createElement('div');
  root = createRoot(container);
  mocks.read.mockImplementation(() => {
    const stream = new EventTarget();
    streams.push(stream);
    return stream;
  });
  mocks.decode.mockReset();
  mocks.retryAt.mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(144);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(48);
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  vi.useRealTimers();
});

async function render(queueId: string) {
  await act(async () => {
    root!.render(createElement(UsbVideoTimelineTrack, {
      queueId, currentFrame: 1, minFrame: 1, maxFrame: 3,
      queueFirstId: firstId, queueLastId: lastId,
    }));
  });
}

function sendFrame(stream: EventTarget) {
  stream.dispatchEvent(new CustomEvent('data', { detail: {
    id: { raw: firstId },
    data: usbvideo.RxEnvelope.encode({}).finish(),
  } }));
  stream.dispatchEvent(new Event('end'));
}

describe('timeline thumbnail ownership', () => {
  it('releases each decoded thumbnail once when switching queues', async () => {
    const picture = { close: vi.fn() };
    mocks.decode.mockResolvedValue(picture);
    await render('video/first');
    await act(async () => sendFrame(streams[0]));
    expect(container.querySelector('canvas')).not.toBeNull();

    await render('video/second');
    expect(picture.close).toHaveBeenCalledTimes(1);
    expect(container.querySelector('canvas')).toBeNull();
    await act(async () => root!.unmount());
    root = null;
    expect(picture.close).toHaveBeenCalledTimes(1);
  });

  it('does not schedule decoder retries after the track unmounts', async () => {
    vi.useFakeTimers();
    let finishDecode!: (value: null) => void;
    mocks.decode.mockReturnValue(new Promise(resolve => { finishDecode = resolve; }));
    mocks.retryAt.mockImplementation(() => Date.now() + 1000);
    await render('video/first');
    await act(async () => sendFrame(streams[0]));
    await act(async () => root!.unmount());
    root = null;
    await act(async () => finishDecode(null));

    expect(vi.getTimerCount()).toBe(0);
  });
});
