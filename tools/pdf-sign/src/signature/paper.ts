/** From here on, of 255, a pixel is solid enough to be seen. */
export const VISIBLE = 24;

/** How bright the pixel looks whose four numbers begin here, from 0 to 255. */
export const brightness = (data: ImageData['data'], index: number): number =>
  data[index]! * 0.299 + data[index + 1]! * 0.587 + data[index + 2]! * 0.114;

/** Light and groups of strokes are looked at in cells: no more than so many along the longer side, and large enough for noise to even out. */
const CELLS = 175;
const SMALLEST_CELL = 4;

/** The cells of a picture, and how to add up in them what there is on its pixels. */
function cellsOf({ width, height }: ImageData) {
  const size = Math.max(SMALLEST_CELL, Math.round(Math.max(width, height) / CELLS));
  const columns = Math.ceil(width / size);
  const rows = Math.ceil(height / size);
  /** Calls `act` for each pixel with its cell. */
  const each = (act: (pixel: number, cell: number) => void) => {
    for (let y = 0, pixel = 0; y < height; y++) {
      const row = Math.floor(y / size) * columns;
      for (let x = 0; x < width; x++, pixel++) act(pixel, row + Math.floor(x / size));
    }
  };
  return { size, columns, rows, each };
}

const clamp = (value: number, highest: number) => Math.min(highest, Math.max(0, value));

/** What there is most of, if `counts[n]` is how often there is an n. Noise spreads it over so many on both sides of it. */
export function mostCommon(counts: Uint32Array, spread = 0): number {
  const around = Array.from({ length: 2 * spread + 1 }, (_, at) => at - spread);
  const sums = Array.from(counts, (_, at) => around.reduce((sum, by) => sum + (counts[at + by] ?? 0) * (spread + 1 - Math.abs(by)), 0));
  return sums.indexOf(Math.max(...sums));
}

/** The numbers of the cells along the sides, once around. */
const sidesOf = (columns: number, rows: number): number[] => [
  ...Array.from({ length: columns - 1 }, (_, x) => x), ...Array.from({ length: rows - 1 }, (_, y) => y * columns + columns - 1),
  ...Array.from({ length: columns - 1 }, (_, x) => rows * columns - 1 - x), ...Array.from({ length: rows - 1 }, (_, y) => (rows - 1 - y) * columns),
];

/**
 * Whether all the paper in a photo is about as bright, and nothing but the sheet can be seen. Then one brightness tells it
 * from any ink, also from that of a very thick pen, which is not easy to tell from a shadow. A picture that was cut out
 * counts as such too: it says nothing about what was around it.
 */
export function isLitEvenly(image: ImageData): boolean {
  const { data } = image;
  for (let alpha = 3; alpha < data.length; alpha += 4) if (data[alpha] === 0) return true;
  const { columns, rows, each } = cellsOf(image);
  const [sums, counts] = [new Float32Array(columns * rows), new Uint32Array(columns * rows)];
  each((pixel, cell) => {
    sums[cell]! += brightness(data, pixel * 4);
    counts[cell]!++;
  });
  // Of each cell only its brighter part counts, and so a stroke that goes through it does not.
  const [brighter, parts] = [new Float32Array(columns * rows), new Uint32Array(columns * rows)];
  each((pixel, cell) => {
    const value = brightness(data, pixel * 4);
    if (value < sums[cell]! / counts[cell]!) return;
    brighter[cell]! += value;
    parts[cell]!++;
  });
  const shades = new Uint32Array(256);
  for (const [cell, count] of parts.entries()) shades[Math.round((brighter[cell]! /= Math.max(1, count)))]!++;
  const paper = mostCommon(shades, 3);

  // Of a sheet on a dark table, there can be less than of the table. Then it is far brighter than what there is most of.
  const few = (columns * rows) / 100;
  if (brighter.filter((value) => value > 1.25 * paper).length > few) return false;
  // Into a shadow one gets without an edge in between.
  const isPaper = new Uint8Array(columns * rows);
  const toVisit = Array.from(brighter.keys()).filter((cell) => Math.abs(brighter[cell]! - paper) < 0.05 * paper);
  for (const cell of toVisit) isPaper[cell] = 1;
  for (let cell = toVisit.pop(); cell !== undefined; cell = toVisit.pop()) {
    for (const next of [cell % columns > 0 ? cell - 1 : cell, (cell + 1) % columns > 0 ? cell + 1 : cell, cell - columns, cell + columns]) {
      if (isPaper[next] !== 0 || Math.abs(brighter[next]! - brighter[cell]!) > 0.05 * paper) continue;
      isPaper[next] = 1;
      toVisit.push(next);
    }
  }
  if (brighter.filter((value, cell) => isPaper[cell] && value < 0.86 * paper).length > few) return false;
  // Thick strokes may run out of the photo side by side, but hardly through a corner of it. A table beside a sheet is always in
  // one, as a sheet has no dents, and a shadow with a hard edge mostly is.
  const sides = sidesOf(columns, rows);
  const corners = [0, columns - 1, columns * rows - 1, columns * (rows - 1)];
  let [run, hasCorner] = [0, false];
  return ![...sides, ...sides].some((cell) => {
    const isOther = brighter[cell]! < 0.93 * paper && !isPaper[cell];
    run = isOther ? run + 1 : 0;
    hasCorner = isOther && (hasCorner || corners.includes(cell));
    return hasCorner && run > sides.length / 10;
  });
}

/**
 * How bright the paper is at each place of a photo, also under the ink. Light falls unevenly on a sheet: from a lamp at its
 * side, with the shadow of a hand or a phone across it, in the two halves of a fold. But a stroke is narrow and has light
 * paper beside it, while a shadow is wide, and so is the table that the sheet lies on. So whatever dark place a disc of an
 * eighth of the photo fits into is ground, and its edge stays where it is. Everything narrower gets the brightness around it.
 */
export function paperLight(image: ImageData): (x: number, y: number) => number {
  const { data } = image;
  const { size, columns, rows, each } = cellsOf(image);
  const sums = new Float32Array(columns * rows);
  const counts = new Uint32Array(columns * rows);
  each((pixel, cell) => {
    sums[cell]! += brightness(data, pixel * 4);
    counts[cell]!++;
  });
  const radius = Math.max(columns, rows) / 16;
  // First the brightest of all that is within a disc around each cell, and then the darkest of these. What a photo shows at its
  // edge goes on beyond it. The second disc is larger: along a hard edge, cells are half light and half dark.
  const wider = radius + 1.5;
  const margin = Math.ceil(wider);
  const far = columns + 2 * margin;
  const brightest = new Float32Array(far * (rows + 2 * margin)).map((_, at) => {
    const [x, y] = [(at % far) - margin, Math.floor(at / far) - margin];
    let best = 0;
    for (const [down, reach] of discOf(radius)) {
      const row = clamp(y + down, rows - 1) * columns;
      for (let across = x - reach; across <= x + reach; across++) {
        const cell = row + clamp(across, columns - 1);
        best = Math.max(best, sums[cell]! / counts[cell]!);
      }
    }
    return best;
  });
  const light = new Float32Array(columns * rows).map((_, cell) => {
    const at = (Math.floor(cell / columns) + margin) * far + (cell % columns) + margin;
    let least = 255;
    for (const [down, reach] of discOf(wider)) {
      for (let across = -reach; across <= reach; across++) least = Math.min(least, brightest[at + down * far + across]!);
    }
    return least;
  });

  // Ink can be as wide, from a thick pen. But it has a sharp edge, and it touches the sides of the photo only here and there. A
  // shadow is soft, or it comes in from a side, as a table does.
  const around = brightnessAround(light, columns, rows);
  const isDark = (cell: number) => light[cell]! < 0.95 * around[cell]!;
  const isSeen = new Uint8Array(light.length);
  for (const first of light.keys()) {
    if (isSeen[first] || !isDark(first)) continue;
    isSeen[first] = 1;
    const place = [first];
    let [atSides, edges, drop] = [0, 0, 0];
    // It gets longer on the way, until all that is connected is in it.
    for (const cell of place) {
      const [x, y] = [cell % columns, Math.floor(cell / columns)];
      for (const [right, down] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const next = cell + right + down * columns;
        if (x + right < 0 || x + right >= columns || y + down < 0 || y + down >= rows) atSides++;
        else if (!isDark(next)) {
          edges++;
          const within = clamp(y - 2 * down, rows - 1) * columns + clamp(x - 2 * right, columns - 1);
          drop += 1 - Math.min(light[cell]!, light[within]!) / around[cell]!;
        } else if (!isSeen[next]) {
          isSeen[next] = 1;
          place.push(next);
        }
      }
    }
    // A third of the photo is no stroke, but a sheet on a brighter table.
    if (drop < 0.2 * edges || atSides > edges / 2 || place.length > light.length / 3) continue;
    for (const cell of place) light[cell] = around[cell]!;
  }

  return (x, y) => {
    const [across, down] = [clamp((x + 0.5) / size - 0.5, columns - 1), clamp((y + 0.5) / size - 0.5, rows - 1)];
    const cell = Math.floor(down) * columns + Math.floor(across);
    const [right, below] = [across % 1 && 1, down % 1 && columns];
    const upper = light[cell]! + (light[cell + right]! - light[cell]!) * (across % 1);
    const lower = light[cell + below]! + (light[cell + below + right]! - light[cell + below]!) * (across % 1);
    return upper + (lower - upper) * (down % 1);
  };
}

/** For each cell, how bright it is at least all around it. Where that is brighter than the cell, it lies in a dark place. */
function brightnessAround(light: Float32Array, columns: number, rows: number): Float32Array {
  // A dark place may reach out over a side of the photo, along a twelfth of the way around it.
  const sides = sidesOf(columns, rows);
  const half = Math.ceil(sides.length / 24);
  const along = (values: number[], pick: (...of: number[]) => number) =>
    values.map((_, at) => pick(...Array.from({ length: 2 * half + 1 }, (_, by) => values[(at + by - half + values.length) % values.length]!)));
  const closed = along(along(sides.map((cell) => light[cell]!), Math.max), Math.min);

  const around = new Float32Array(light.length).fill(Infinity);
  for (const [at, cell] of sides.entries()) around[cell] = closed[at]!;
  const inner = Array.from(light.keys()).filter((cell) => cell >= columns && cell < columns * (rows - 1) && (cell + 1) % columns > 1);
  for (let isDone = false; !isDone;) {
    isDone = true;
    for (const cell of inner.reverse()) {
      const least = Math.min(around[cell - 1]!, around[cell + 1]!, around[cell - columns]!, around[cell + columns]!);
      const value = Math.max(light[cell]!, least);
      if (value >= around[cell]!) continue;
      around[cell] = value;
      isDone = false;
    }
  }
  return around;
}

/** The rows of a disc: how far each is from the middle, and how far it goes to both sides. */
function discOf(radius: number): [down: number, reach: number][] {
  const rows: [number, number][] = [];
  for (let down = -Math.floor(radius); down <= radius; down++) rows.push([down, Math.floor(Math.sqrt(radius * radius - down * down))]);
  return rows;
}

/**
 * Takes away what is beside the sheet: the grain of a wooden table, the noise on a dark one, the thin shadow that a sheet
 * throws along its edge. `light` is how bright the ground is at each pixel.
 */
export function clearSurroundings(image: ImageData, light: Float32Array): void {
  const { data, width, height } = image;
  const { size, columns, rows, each } = cellsOf(image);
  /** So many solid pixels there are in each cell, or as many more as it takes of fainter ones. */
  const ink = new Float32Array(columns * rows);
  const ground = new Float32Array(columns * rows);
  each((pixel, cell) => {
    ground[cell] = light[pixel]!;
    if (data[pixel * 4 + 3]! >= VISIBLE) ink[cell]! += data[pixel * 4 + 3]! / 255;
  });
  /** Whether one ground ends here and another begins. Light from a lamp changes too, but not within a few cells. */
  const isBorder = (x: number, y: number) => {
    const at = (right: number, down: number) => ground[clamp(y + down, rows - 1) * columns + clamp(x + right, columns - 1)]!;
    return [[at(-3, 0), at(3, 0)], [at(0, -3), at(0, 3)]].some(([one, other]) => Math.abs(one! - other!) > 0.05 * Math.max(one!, other!));
  };

  /** Strokes with no more than so many cells between them belong together. */
  const gap = Math.round(Math.max(columns, rows) / 25);
  const groupOf = new Int32Array(columns * rows).fill(-1);
  const groups: {
    ink: number; cells: number; atSides: number; inCorners: number; atBorders: number; left: number; top: number; right: number; bottom: number;
  }[] = [];
  for (const [first, count] of ink.entries()) {
    if (count === 0 || groupOf[first]! >= 0) continue;
    const group = { ink: 0, cells: 0, atSides: 0, inCorners: 0, atBorders: 0, left: columns, top: rows, right: 0, bottom: 0 };
    const toVisit = [first];
    groupOf[first] = groups.length;
    for (let cell = toVisit.pop(); cell !== undefined; cell = toVisit.pop()) {
      const [x, y] = [cell % columns, Math.floor(cell / columns)];
      /** How far it is to the nearest side, across and down. */
      const [across, down] = [Math.min(x, columns - 1 - x), Math.min(y, rows - 1 - y)];
      group.ink += ink[cell]!;
      group.cells++;
      if (across === 0 || down === 0) group.atSides++;
      if (across < gap && down < gap) group.inCorners++;
      if (isBorder(x, y)) group.atBorders++;
      [group.left, group.right] = [Math.min(group.left, x), Math.max(group.right, x)];
      [group.top, group.bottom] = [Math.min(group.top, y), Math.max(group.bottom, y)];
      for (let row = Math.max(0, y - gap); row <= Math.min(rows - 1, y + gap); row++) {
        for (let column = Math.max(0, x - gap); column <= Math.min(columns - 1, x + gap); column++) {
          const near = row * columns + column;
          if (ink[near] === 0 || groupOf[near]! >= 0) continue;
          groupOf[near] = groups.length;
          toVisit.push(near);
        }
      }
    }
    groups.push(group);
  }

  const isBeside = groups.map((one) => {
    // A line that crosses a cell has as many pixels in it as the cell is wide. Noise on a dark table has one here and one there.
    if (one.ink < (one.cells * size) / 4) return true;
    // Grain runs along the sides of the photo and through a corner of it. Strokes that were cut off there hardly do.
    if (one.inCorners > 0 && one.atSides > 0.24 * (columns + rows)) return true;
    // Where one ground ends and another begins, a speck or a faint trace is what is left of the edge of the sheet.
    if (one.atBorders > one.cells / 2 && (one.cells < gap || one.ink < one.cells * size)) return true;
    // A line around the signature is that edge too. The frame of a stamp is one as well, but the same sheet goes on behind it.
    const isThin = one.ink < 0.05 * (one.right - one.left + 1) * (one.bottom - one.top + 1) * size * size;
    return isThin && one.atBorders > one.cells / 2 && groups.some((other) => other !== one && other.ink > 0.05 * one.ink
      && one.left <= other.left && one.top <= other.top && one.right >= other.right && one.bottom >= other.bottom);
  });
  const sumOf = (wanted: boolean) => groups.reduce((sum, group, at) => (isBeside[at] === wanted ? sum + group.ink : sum), 0);
  // With next to nothing left, it was the signature itself, on a photo that was cut close to it.
  if (sumOf(false) < Math.max(0.02 * sumOf(true), (width * height) / 10_000)) return;
  each((pixel, cell) => {
    if (isBeside[groupOf[cell]!]) data[pixel * 4 + 3] = 0;
  });
}
