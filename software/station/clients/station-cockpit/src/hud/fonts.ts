/**
 * The fonts the interface is set in, loaded before anything is drawn. They are
 * latin subsets of open-licence families (licences in `assets/fonts/OFL`), so
 * the HUD looks the same on every platform, offline, and in a worker, where no
 * stylesheet can be read.
 */
interface Face {
  readonly family: string;
  /** As the `@font-face` descriptor: a range for a variable font. */
  readonly weight: string;
  readonly url: URL;
}

const FACES: readonly Face[] = [
  { family: 'Inter', weight: '100 900', url: new URL('../assets/fonts/inter-latin.woff2', import.meta.url) },
  { family: 'JetBrains Mono', weight: '100 800', url: new URL('../assets/fonts/jetbrains-mono-latin.woff2', import.meta.url) },
  { family: 'IBM Plex Sans', weight: '100 700', url: new URL('../assets/fonts/ibm-plex-sans-latin.woff2', import.meta.url) },
  { family: 'IBM Plex Mono', weight: '400', url: new URL('../assets/fonts/ibm-plex-mono-latin-400.woff2', import.meta.url) },
  { family: 'IBM Plex Mono', weight: '500', url: new URL('../assets/fonts/ibm-plex-mono-latin-500.woff2', import.meta.url) },
  { family: 'IBM Plex Mono', weight: '600', url: new URL('../assets/fonts/ibm-plex-mono-latin-600.woff2', import.meta.url) },
  { family: 'IBM Plex Mono', weight: '700', url: new URL('../assets/fonts/ibm-plex-mono-latin-700.woff2', import.meta.url) },
  { family: 'Barlow Semi Condensed', weight: '500', url: new URL('../assets/fonts/barlow-semi-condensed-latin-500.woff2', import.meta.url) },
  { family: 'Barlow Semi Condensed', weight: '600', url: new URL('../assets/fonts/barlow-semi-condensed-latin-600.woff2', import.meta.url) },
  { family: 'Barlow Semi Condensed', weight: '700', url: new URL('../assets/fonts/barlow-semi-condensed-latin-700.woff2', import.meta.url) },
];

/** The same faces as `@font-face` rules for the DOM; `main.ts` injects them once. There is only this one list. */
export const FONT_FACE_CSS = FACES.map(
  (face) => `@font-face { font-family: '${face.family}'; font-style: normal; font-weight: ${face.weight}; font-display: block; src: url('${face.url.href}') format('woff2'); }`,
).join('\n');

let loading: Promise<void> | null = null;

/**
 * Registers the fonts with this thread's font set. Text measured before it
 * resolves would be laid out in the fallbacks, so the renderer waits for it.
 * A face that fails to load is skipped: the font stacks name fallbacks.
 */
export function loadFonts(): Promise<void> {
  loading ??= (async () => {
    const fonts = (self as unknown as { fonts?: FontFaceSet }).fonts;
    if (!fonts || typeof FontFace === 'undefined') {
      return;
    }
    await Promise.all(
      FACES.map(async (face) => {
        const font = new FontFace(face.family, `url(${face.url.href})`, { weight: face.weight, style: 'normal' });
        try {
          await font.load();
          fonts.add(font);
        } catch (error) {
          console.warn(`The font ${face.family} (${face.weight}) did not load; using the fallbacks.`, error);
        }
      }),
    );
  })();
  return loading;
}
