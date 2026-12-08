import { ringColors } from '../values';

/** The LED ring as the lamp last reported it. */
export default function Ring({ pixels }: { pixels: Uint8Array | null | undefined }) {
  const colors = ringColors(pixels);
  if (colors.length === 0) {
    return null;
  }
  const size = 64;
  const radius = 26;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0" aria-label="LED ring">
      <circle cx={size / 2} cy={size / 2} r={radius + 4} fill="#111" />
      {colors.map((color, led) => {
        const a = (led / colors.length) * 2 * Math.PI - Math.PI / 2;
        return (
          <circle
            // oxlint-disable-next-line react/no-array-index-key -- The LED number is the pixel's identity on the ring.
            key={led}
            cx={size / 2 + radius * Math.cos(a)}
            cy={size / 2 + radius * Math.sin(a)}
            r={1.9}
            fill={color}
          />
        );
      })}
    </svg>
  );
}
