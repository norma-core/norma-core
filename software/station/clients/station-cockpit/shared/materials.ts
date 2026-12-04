/**
 * What a material says, said once: for the renderer, which reads and draws
 * it, and for the main process, which tells an agent of it (the method's
 * text, the guide). Nothing is imported here, so that both can read it.
 *
 * A material is said in the words glTF, Blender and Unreal give one, so an
 * agent knows them already. Each style of the console draws what it can of
 * a material, and `shown` says how; where it is null, that style does not
 * show it.
 */

/** How the bench is drawn: the person's choice of direction. */
export type DrawnStyle = 'solid' | 'toon' | 'hologram';

export interface MaterialField {
  name: 'baseColor' | 'metallic' | 'roughness' | 'emissive' | 'opacity';
  /** A colour, or a number from 0 to 1. */
  kind: 'colour' | 'fraction';
  what: string;
  /** How each style shows it; null where it does not. */
  shown: Record<DrawnStyle, string | null>;
}

export const MATERIAL_FIELDS: readonly MaterialField[] = [
  { name: 'baseColor', kind: 'colour', what: 'its colour', shown: { solid: 'as it is', toon: 'as it is', hologram: 'as the colour of its light, made up with the theme’s where it is too dark to be seen' } },
  { name: 'metallic', kind: 'fraction', what: 'how much of a metal it is: 0 plastic, 1 bare metal', shown: { solid: 'as it is', toon: null, hologram: 'as it is' } },
  { name: 'roughness', kind: 'fraction', what: 'how rough its surface is: 0 a mirror, 1 matte', shown: { solid: 'as it is', toon: 'as the size of its highlight', hologram: 'as it is' } },
  { name: 'emissive', kind: 'colour', what: 'the light it gives off, "#000000" for none', shown: { solid: 'as it is', toon: null, hologram: 'in place of its glow' } },
  { name: 'opacity', kind: 'fraction', what: 'how much of what is behind it it hides: 1 all, 0 nothing', shown: { solid: 'as it is', toon: 'as it is', hologram: 'as it is' } },
];

/** The parts of a robot a material is said for: its printed parts, its servos, and the plate it is fixed to the bench by. */
export const ROBOT_PARTS = ['body', 'servos', 'plate'] as const;
/** The parts of one of a robot's links: the plate is the robot's, under its base. */
export const LINK_PARTS = ['body', 'servos'] as const;
/** A camera is one part, drawn flat in its colour: of a material, only its colour shows. */
export const CAMERA_PARTS = ['body'] as const;
export const CAMERA_SHOWS: readonly MaterialField['name'][] = ['baseColor'];

/** The theme's colours a material may name instead of "#rrggbb": a part so painted changes with the theme. */
export const THEME_COLOURS = ['ink', 'inkMuted', 'inkFaint', 'live', 'pulse', 'warn', 'danger', 'idle'] as const;
export type ThemeColourName = (typeof THEME_COLOURS)[number];

/** A colour, in words. */
export const COLOUR_WORDS = `"#rrggbb", or one of the theme's colours by name (${THEME_COLOURS.map((name) => `"${name}"`).join(', ')}), which changes with the theme`;

/** A material's fields, in words: each by its name, with what it takes. */
export function fieldsWords(): string {
  return MATERIAL_FIELDS.map((field) => `"${field.name}": ${field.kind === 'colour' ? 'a colour' : '0 to 1'}, ${field.what}`).join('; ');
}

/** A material as it is kept, in words: a colour on its own, or its fields. */
export function materialWords(): string {
  return `a colour on its own, or { ${fieldsWords()} }, each of which may be left out`;
}

/** How each style shows a material, in words. */
export function stylesWords(): string {
  const styles: DrawnStyle[] = ['solid', 'toon', 'hologram'];
  return styles
    .map((style) => {
      const shown = MATERIAL_FIELDS.filter((field) => field.shown[style] !== null);
      const hidden = MATERIAL_FIELDS.filter((field) => field.shown[style] === null).map((field) => field.name);
      const differs = shown.filter((field) => field.shown[style] !== 'as it is').map((field) => `${field.name} ${field.shown[style]}`);
      return `${style} shows ${differs.length === 0 && hidden.length === 0 ? 'all of it' : [...shown.filter((field) => field.shown[style] === 'as it is').map((field) => field.name), ...differs].join(', ')}${hidden.length > 0 ? `, and not ${hidden.join(' or ')}` : ''}`;
    })
    .join('; ');
}
