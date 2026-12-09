import { mount } from 'svelte';
// The stylesheet is applied by being loaded.
// oxlint-disable-next-line import/no-unassigned-import
import '../app.css';
import { FONT_FACE_CSS } from '../hud/fonts.ts';
import { themeFromParams } from '../hud/themes.ts';
import { frameWindow } from '../lib/window-frame.ts';
import DirectionBoard from './DirectionBoard.svelte';
import RobotBoard from './RobotBoard.svelte';

// Design boards are a second entry, next to the app: `boards.html`, served by
// the development server and never built into the app. `?board=` picks one.
const faces = document.createElement('style');
faces.textContent = FONT_FACE_CSS;
document.head.append(faces);

// Opened in the app's window (`npm run board -- --open`), a board is framed as the app is.
frameWindow();

const params = new URLSearchParams(location.search);
const target = document.getElementById('board');
if (!target) {
  throw new Error('boards.html has no #board element');
}

if (params.get('board') === 'robots') {
  // Every registered robot from the files at `devices`, in one pose.
  mount(RobotBoard, {
    target,
    props: { devices: params.get('devices') ?? '', pose: Number(params.get('pose') ?? 0.5), theme: themeFromParams(params) },
  });
} else {
  mount(DirectionBoard, {
    target,
    props: {
      station: params.get('station'),
      size: params.get('size') === 'desk' ? 'desk' : 'laptop',
      paused: params.get('state') === 'paused',
    },
  });
}
