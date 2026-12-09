# Fonts

Latin subsets of fonts under the SIL Open Font License, bundled so the
interface is set the same way on macOS, Windows and Linux, offline.

| Family | Files | Weights | Used by |
| --- | --- | --- | --- |
| Inter | `inter-latin.woff2` (variable) | 100–900 | the Carbon direction |
| JetBrains Mono | `jetbrains-mono-latin.woff2` (variable) | 100–800 | Carbon, Cockpit |
| IBM Plex Sans | `ibm-plex-sans-latin.woff2` (variable) | 100–700 | the Daylight direction |
| IBM Plex Mono | `ibm-plex-mono-latin-{400,500,600,700}.woff2` | 400–700 | Daylight |
| Barlow Semi Condensed | `barlow-semi-condensed-latin-{500,600,700}.woff2` | 500–700 | the Cockpit direction |

The licence text of each family is in `OFL/`. They were fetched from the
families' repositories; the font files are the latin subsets Google Fonts
serves (`fonts.gstatic.com`), 217 kB in total.

`src/hud/fonts.ts` is the single list: it loads the faces for the canvas and
`src/main.ts` injects the same faces as `@font-face` rules for the DOM.

Only the latin subset is bundled: text outside it (other scripts, some
symbols) falls back to the next family in the stack.
