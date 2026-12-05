import { mount } from 'svelte';
import App from './App.svelte';
import { FONT_FACE_CSS } from './hud/fonts.ts';
import { frameWindow } from './lib/window-frame.ts';
// The stylesheet is applied by being loaded.
// oxlint-disable-next-line import/no-unassigned-import
import './app.css';

// The DOM is set in the same fonts the canvas is; the list of faces lives in one place.
const faces = document.createElement('style');
faces.textContent = FONT_FACE_CSS;
document.head.append(faces);

// Room for the window's buttons where they stand in the page.
frameWindow();

const target = document.getElementById('app');
if (!target) {
  throw new Error('index.html has no #app element');
}

export default mount(App, { target });
