import { describe, expect, test } from 'vitest';
import { reachIn, reachOf, type Reach } from '../src/engine/reach.ts';

/** A row of pixels, and of each the first and the last dot of the picture that has a part in it. */
type Row = [first: number, last: number][];

/** What a browser makes of a row when it draws it so many pixels wide. */
function drawn(row: Row, width: number, isSmooth: boolean): Row {
  // Firefox mixes whenever it makes a picture smaller.
  const isMixed = isSmooth || width < row.length;
  return Array.from({ length: width }, (_, at) => {
    // Where the middle of the new pixel lies in the old row, and the two old ones whose middles are around it.
    const middle = ((at + 0.5) * row.length) / width;
    const [one, other] = isMixed ? [Math.floor(middle - 0.5), Math.ceil(middle - 0.5)] : [Math.floor(middle), Math.floor(middle)];
    return [row[Math.max(0, one!)]![0], row[Math.min(row.length - 1, other!)]![1]];
  });
}

/** From the middle of each pixel to the nearer edge of the farthest dot in it, in those pixels. The most of all. */
function farthest(row: Row, dots: number): number {
  const wide = row.length / dots;
  return Math.max(...row.map(([first, last], at) => Math.max(at + 0.5 - (first + 1) * wide, last * wide - (at + 0.5))));
}

const matrix = (across: number, down: number) => ({ a: across, b: 0, c: 0, d: down });

describe('how far a dot of a picture shows', () => {
  test('is never farther than the count says, and at most a pixel less, for a picture of any size', () => {
    for (const isSmooth of [true, false]) {
      for (let dots = 7; dots < 9000; dots = Math.ceil(dots * 1.03)) {
        for (const width of [97, 300]) {
          let row: Row = Array.from({ length: dots }, (_, at) => [at, at]);
          let reach: Reach = [-0.5, -0.5];
          const draw = (to: number, isSmooth: boolean) => {
            const scale = to / row.length;
            reach = reachOf(reach, { matrix: matrix(scale, scale), isSmooth, isOnPixels: true });
            row = drawn(row, to, isSmooth);
          };
          // As pdf.js does it: by halves for as long as there are more than two dots to a pixel.
          while (row.length / width > 2) draw(Math.ceil(row.length / 2), true);
          draw(width, isSmooth);
          const [really, counted] = [farthest(row, dots), reach[0]];
          // The numbers themselves are rounded, by far less than a millionth of a pixel.
          if (really > counted + 1e-6 || really < counted - 1 - 1e-6) expect.fail(`${dots} dots in ${width} pixels, ${isSmooth ? 'smooth' : 'sharp'}: ${really}, and the count says ${counted}`);
        }
      }
    }
  });

  test('is counted in both directions when the picture is turned', () => {
    for (let degrees = 0; degrees < 360; degrees += 7) {
      for (const scale of [0.6, 1, 2.7]) {
        const [cos, sin] = [Math.cos((degrees * Math.PI) / 180) * scale, Math.sin((degrees * Math.PI) / 180) * scale];
        const [across, down] = reachOf([-0.5, -0.5], { matrix: { a: cos, b: sin, c: -sin, d: cos }, isSmooth: true, isOnPixels: false });
        // A dot is mixed in for as long as its middle is less than one dot away, across it and down. It reaches half a dot from there.
        const [half, whole] = [(Math.abs(cos) + Math.abs(sin)) / 2, Math.abs(cos) + Math.abs(sin)];
        expect(across).toBeCloseTo(whole - half, 9);
        expect(down).toBeCloseTo(whole - half, 9);
      }
    }
  });

  test('is counted for each direction by itself, as in a gradient that is stored as a single column of dots', () => {
    const reach = (isSmooth: boolean) => reachOf([-0.5, -0.5], { matrix: matrix(833, 0.5), isSmooth, isOnPixels: true });
    // Its rows are mixed to get fewer of them. Across there is nothing to mix, unless the file wants it smooth.
    expect(reach(false)).toEqual([0, 0.25]);
    expect(reach(true)).toEqual([416.5, 0.25]);
  });

  test('is counted from more than a dot away in a scan that may have been larger', () => {
    expect(reachIn({ width: 1240, height: 1754 })).toEqual([-0.5, -0.5]);
    // A3 with 300 dots an inch, once pdf.js has made it smaller for an older iPhone, and a receipt too long for any.
    for (const size of [{ width: 1525, height: 2157 }, { width: 375, height: 7500 }]) expect(reachIn(size)).toEqual([1.1, 1.1]);
  });
});
