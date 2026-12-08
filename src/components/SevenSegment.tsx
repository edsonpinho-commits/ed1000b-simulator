import React from 'react';

interface SevenSegmentProps {
  x: number;
  y: number;
  scale?: number;
  char: string; // '0'..'9', 'A'..'F', or ''
  lit?: boolean;
}

// Segment bitmask: a, b, c, d, e, f, g
const SEG_MAP: Record<string, [number, number, number, number, number, number, number]> = {
  '0': [1, 1, 1, 1, 1, 1, 0],
  '1': [0, 1, 1, 0, 0, 0, 0],
  '2': [1, 1, 0, 1, 1, 0, 1],
  '3': [1, 1, 1, 1, 0, 0, 1],
  '4': [0, 1, 1, 0, 0, 1, 1],
  '5': [1, 0, 1, 1, 0, 1, 1],
  '6': [1, 0, 1, 1, 1, 1, 1],
  '7': [1, 1, 1, 0, 0, 0, 0],
  '8': [1, 1, 1, 1, 1, 1, 1],
  '9': [1, 1, 1, 1, 0, 1, 1],
  A: [1, 1, 1, 0, 1, 1, 1],
  B: [0, 0, 1, 1, 1, 1, 1],
  C: [1, 0, 0, 1, 1, 1, 0],
  D: [0, 1, 1, 1, 1, 0, 1],
  E: [1, 0, 0, 1, 1, 1, 1],
  F: [1, 0, 0, 0, 1, 1, 1],
};

export const SevenSegment: React.FC<SevenSegmentProps> = ({
  x,
  y,
  scale = 1,
  char,
  lit = true,
}) => {
  const segs = lit && char ? SEG_MAP[char.toUpperCase()] ?? [0, 0, 0, 0, 0, 0, 0] : [0, 0, 0, 0, 0, 0, 0];
  const onColor = '#ff2a2a';
  const offColor = '#2a1212';

  // Coordinates in a 34 x 58 local box (slightly slanted for authentic LED display look)
  const paths = [
    // a (top)
    'M 6,3 L 26,3 L 23,7 L 9,7 Z',
    // b (top-right)
    'M 27,4 L 29,6 L 27,26 L 24,24 L 25,8 Z',
    // c (bottom-right)
    'M 24,31 L 27,29 L 25,50 L 23,52 L 21,48 L 23,33 Z',
    // d (bottom)
    'M 5,53 L 21,53 L 19,49 L 8,49 Z',
    // e (bottom-left)
    'M 4,30 L 7,32 L 6,48 L 3,51 L 2,49 L 3,31 Z',
    // f (top-left)
    'M 5,5 L 8,8 L 7,24 L 4,26 L 3,7 Z',
    // g (middle)
    'M 6,28 L 9,25 L 22,25 L 25,28 L 22,30 L 8,30 Z',
  ];

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      {paths.map((d, idx) => {
        const active = segs[idx] === 1;
        return (
          <path
            key={idx}
            d={d}
            fill={active ? onColor : offColor}
            filter={active ? 'url(#red-glow)' : undefined}
          />
        );
      })}
    </g>
  );
};
