import { describe, expect, it } from 'vitest';
import { sameRobotStyle, type RobotStyle } from './theme.ts';

const style: RobotStyle = { style: 'solid', body: 0xdde2e8, servos: 0x272c33, light: 3.2, fill: 0.6, sky: 0x9fb4c8, ground: 0x141a21, floor: 0x1a2232, floorLine: 0x4a6688, outline: 0, wire: 0, glow: 0 };

describe('whether a robot style changed', () => {
  it('says the same of a copy, as every scene is a copy', () => {
    expect(sameRobotStyle(style, { ...style })).toBe(true);
    expect(sameRobotStyle(style, structuredClone(style))).toBe(true);
    // Compared by object, every scene changed the style, and the lights were built again thirty times a second.
    expect(style).not.toBe({ ...style });
  });

  it('says changed where any of what it says changed', () => {
    for (const field of Object.keys(style) as (keyof RobotStyle)[]) {
      const changed: RobotStyle = { ...style, [field]: field === 'style' ? 'toon' : 1 };
      expect(sameRobotStyle(style, changed), field).toBe(false);
    }
  });
});
