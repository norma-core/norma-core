/**
 * Colour as the eye has it, for the defaults a style draws a part with where
 * nothing is said: how light a colour looks, and one colour part of the way
 * to another. A colour here is `0xrrggbb`, as a theme and a scene carry it.
 *
 * Light adds up in linear light, not in the numbers a colour is written in,
 * and how light a colour looks is not how much light it gives off: a blue and
 * a yellow written equally bright are not seen so. Lightness here is OKLab's,
 * which is fitted to what people see.
 */

export type Linear = [number, number, number];

const toLinear = (channel: number): number => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
const toWritten = (light: number): number => (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);

/** A colour as linear light, each channel from 0 to 1. */
export function linearOf(colour: number): Linear {
  return [toLinear(((colour >> 16) & 0xff) / 255), toLinear(((colour >> 8) & 0xff) / 255), toLinear((colour & 0xff) / 255)];
}

/** Linear light as a colour; light past what a colour can say is cut to it. */
export function colourOf(light: Linear): number {
  const channel = (value: number): number => Math.round(toWritten(Math.min(1, Math.max(0, value))) * 255);
  return (channel(light[0]) << 16) | (channel(light[1]) << 8) | channel(light[2]);
}

/** How light linear light looks, from 0 for none to 1 for white: OKLab's lightness. */
export function lightnessOfLight(light: Linear): number {
  const [r, g, b] = light;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
}

/** How light a colour looks, from 0 for black to 1 for white. */
export function lightnessOf(colour: number): number {
  return lightnessOfLight(linearOf(colour));
}

/** How much light the eye takes linear light for: green counts for most of it and blue for little. */
export function luminanceOf(light: Linear): number {
  return 0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2];
}

/** One colour part of the way to another, as light mixes: `share` 0 is the first, 1 the second. */
export function mixed(from: number, to: number, share: number): number {
  const a = linearOf(from);
  const b = linearOf(to);
  return colourOf([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share]);
}
