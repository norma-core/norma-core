// @vitest-environment happy-dom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import St3215BusCalibrationPage from './St3215BusCalibrationPage';

const mocks = vi.hoisted(() => ({
  bus: {
    bus: { serialNumber: 'calibrated-arm' },
    motors: Array.from({ length: 6 }, () => ({
      rangeMin: 100,
      rangeMax: 900,
      rangeFreezed: true,
    })),
  },
  sendMirroringCommand: vi.fn(),
  sendSt3215Command: vi.fn(),
}));

vi.mock('../api/websocket', () => ({
  default: {
    commands: {
      sendMirroringCommand: mocks.sendMirroringCommand,
      sendSt3215Command: mocks.sendSt3215Command,
    },
  },
}));

vi.mock('../hooks', () => ({
  useInferenceState: () => null,
  useWakeLock: () => undefined,
}));

vi.mock('../st3215/BusWebGLRenderer', () => ({
  default: () => null,
}));

vi.mock('@/devices/st3215-models', () => ({
  supportsSt3215Bus: () => true,
}));

let root: Root | null = null;

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount());
    root = null;
  }
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('does not reset an existing calibration when the page opens', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(
      createElement(
        MemoryRouter,
        {
          initialEntries: [
            { pathname: '/st3215-bus-calibration', state: { bus: mocks.bus } },
          ],
        },
        createElement(St3215BusCalibrationPage),
      ),
    );
  });

  expect(mocks.sendSt3215Command).not.toHaveBeenCalled();
});

it('shows a paused calibration with its error and resumes it', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.sendSt3215Command.mockClear();
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  const pausedBus = {
    bus: { serialNumber: 'paused-arm' },
    motors: Array.from({ length: 8 }, () => ({ rangeMin: 100, rangeMax: 900, rangeFreezed: false })),
    autoCalibration: {
      status: 5, // PAUSED
      currentStep: 12,
      totalSteps: 14,
      currentPhase: 'Motor 1: finding both ends',
      errorMessage: 'Motor 1: range of 1656 steps is 366 shorter than expected',
      warnings: [],
    },
  };

  await act(async () => {
    root?.render(
      createElement(
        MemoryRouter,
        {
          initialEntries: [
            { pathname: '/st3215-bus-calibration', state: { bus: pausedBus } },
          ],
        },
        createElement(St3215BusCalibrationPage),
      ),
    );
  });

  expect(container.textContent).toContain('Calibration Paused');
  expect(container.textContent).toContain('Motor 1: range of 1656 steps is 366 shorter than expected');
  expect(container.textContent).not.toContain('Auto Calibrate');
  const buttons = Array.from(container.querySelectorAll('button'));
  // (Both layouts, narrow and wide, hold the buttons.)
  expect(buttons.some((b) => b.textContent === 'Stop Calibration')).toBe(true);
  const resume = buttons.find((b) => b.textContent === 'Resume');
  expect(resume).toBeDefined();
  await act(async () => resume?.click());

  expect(mocks.sendSt3215Command).toHaveBeenCalledWith({
    targetBusSerial: 'paused-arm',
    autoCalibrate: { resume: true },
  });
});

it('does not show the low voltage warning while a calibration runs', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  // A leader's supply reads 4-6 V for moments while its motors work.
  const state = new Uint8Array(0x40);
  state[0x3e] = 45;
  const motors = Array.from({ length: 8 }, () => ({ rangeMin: 100, rangeMax: 900, rangeFreezed: false, state }));
  const render = async (status: number) => {
    await act(async () => {
      root?.render(
        createElement(
          MemoryRouter,
          {
            key: status,
            initialEntries: [
              {
                pathname: '/st3215-bus-calibration',
                state: { bus: { bus: { serialNumber: 'leader' }, motors, autoCalibration: { status } } },
              },
            ],
          },
          createElement(St3215BusCalibrationPage),
        ),
      );
    });
  };

  await render(0); // IDLE
  expect(container.textContent).toContain('Low voltage detected (4.5V)');
  await render(1); // IN_PROGRESS
  expect(container.textContent).not.toContain('Low voltage');
});
