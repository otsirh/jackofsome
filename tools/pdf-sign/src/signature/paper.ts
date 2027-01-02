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

/** Whether anything dark that is wider than a few cells reaches a side of the photo. `paper` is how bright the paper is. */
export function isDarkAtSide(image: ImageData, paper: number): boolean {
  const { data, width, height } = image;
  const { size, columns, rows } = cellsOf(image);
  let run = 0;
  const isDark = sidesOf(columns, rows).some((cell) => {
    let [sum, count] = [0, 0];
    const [left, top] = [(cell % columns) * size, Math.floor(cell / columns) * size];
    for (let y = top; y < Math.min(height, top + size); y++) {
      for (let x = left; x < Math.min(width, left + size); x++, count++) sum += brightness(data, (y * width + x) * 4);
    }
    run = sum < 0.9 * paper * count ? run + 1 : 0;
    return run > 3;
  });
  // A picture that was cut out has nothing at its sides.
  return isDark && data.every((value, at) => at % 4 < 3 || value > 0);
}

/**
 * How bright the paper is at each pixel of a photo, also under the ink, and 0 where a hand lies on it. Light falls unevenly on
 * a sheet: from a lamp at its side, with the shadow of a hand or a phone across it, in the two halves of a fold. But a stroke is
 * narrow and has light paper beside it, while a shadow is wide, and so is the table that the sheet lies on. So whatever dark
 * place a disc of an eighth of the photo fits into is ground, and its edge stays where it is. Everything narrower gets the
 * brightness around it. In even light, `paper` is how bright all of it is, and the result is null if nothing comes in from a side.
 */
export function paperLight(image: ImageData, paper: number | null): Float32Array | null {
  const cells = cellsOf(image);
  const { size, columns, rows } = cells;
  const colors = colorsOf(image, cells);
  const widest = Math.max(columns, rows) / 16;
  const light = withoutStrokes(brightnessOf(colors), cells, widest);
  const around = brightnessAround(light, columns, rows);
  const { shadows, isHand, bare } = comingIn(image, cells, colors, light, paper === null ? around : around.map(() => paper), widest);
  if (paper !== null && shadows.length === 0 && !isHand.includes(1)) return null;
  const isShadow = new Uint8Array(light.length);
  for (const shadow of shadows) for (const cell of shadow) isShadow[cell] = 1;

  // Ink can be as wide, from a thick pen. But it has a sharp edge, and it touches the sides of the photo only here and there. A
  // shadow is soft, or it comes in from a side, as a table does.
  const isDark = (cell: number) => light[cell]! < 0.95 * around[cell]!;
  for (const { cells: place, atSides } of placesOf(isDark, cells)) {
    let [edges, drop, shadow] = [0, 0, 0];
    for (const cell of place) {
      const [x, y] = [cell % columns, Math.floor(cell / columns)];
      shadow += isShadow[cell]!;
      for (const [right, down] of STEPS) {
        if (x + right < 0 || x + right >= columns || y + down < 0 || y + down >= rows || isDark(cell + right + down * columns)) continue;
        edges++;
        const within = clamp(y - 2 * down, rows - 1) * columns + clamp(x - 2 * right, columns - 1);
        drop += 1 - Math.min(light[cell]!, light[within]!) / around[cell]!;
      }
    }
    // A third of the photo is no stroke, but a sheet on a brighter table.
    if (drop < 0.2 * edges || atSides > edges / 2 || place.length > light.length / 3 || shadow > place.length / 2) continue;
    for (const cell of place) light[cell] = around[cell]!;
  }
  // The fingers of a shadow and its corners are narrower than that, but as dark as the rest of it. Where strokes cross, it is darker.
  for (const shadow of shadows) {
    const usual = middleOf(shadow.map((cell) => bare[cell]!));
    for (const cell of shadow) if (bare[cell]! > 0.85 * usual) light[cell] = Math.min(light[cell]!, bare[cell]!);
  }
  // Close to a hand it is dark too.
  const toHand = depthsOf((cell) => !isHand[cell], cells);
  for (const cell of light.keys()) if (toHand[cell]! < 6) light[cell] = Math.min(light[cell]!, bare[cell]!);

  // From the middle of a cell to that of the next one it changes evenly.
  const result = new Float32Array(image.width * image.height);
  for (let y = 0, pixel = 0; y < image.height; y++) {
    const down = clamp((y + 0.5) / size - 0.5, rows - 1);
    const [upper, lower] = [Math.floor(down) * columns, Math.ceil(down) * columns];
    const row = Math.floor(y / size) * columns;
    for (let x = 0; x < image.width; x++, pixel++) {
      if (isHand[row + Math.floor(x / size)]) continue;
      const across = clamp((x + 0.5) / size - 0.5, columns - 1);
      const left = Math.floor(across);
      const right = Math.ceil(across);
      const above = light[upper + left]! + (light[upper + right]! - light[upper + left]!) * (across - left);
      const below = light[lower + left]! + (light[lower + right]! - light[lower + left]!) * (across - left);
      result[pixel] = Math.max(1, above + (below - above) * (down % 1));
    }
  }
  return result;
}

type Cells = ReturnType<typeof cellsOf>;
/** Red, green and blue, each for all cells. */
type Colors = [red: Float32Array, green: Float32Array, blue: Float32Array];
const CHANNELS = [0, 1, 2] as const;
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** Skin and wood have less blue for their red than this part of what paper has. */
const WARM = 0.89;

/** The mean color in each cell. */
function colorsOf({ data }: ImageData, { columns, rows, each }: Cells): Colors {
  const colors = CHANNELS.map(() => new Float32Array(columns * rows)) as Colors;
  const counts = new Uint32Array(columns * rows);
  const [red, green, blue] = colors;
  each((pixel, cell) => {
    red[cell]! += data[pixel * 4]!;
    green[cell]! += data[pixel * 4 + 1]!;
    blue[cell]! += data[pixel * 4 + 2]!;
    counts[cell]!++;
  });
  return colors.map((channel) => channel.map((sum, cell) => sum / counts[cell]!)) as Colors;
}
const brightnessOf = ([red, green, blue]: Colors) => red.map((value, cell) => value * 0.299 + green[cell]! * 0.587 + blue[cell]! * 0.114);

/** Everything dark that is narrower than a disc of this radius gets what is around it. What is wider stays, and so does its edge. */
function withoutStrokes(values: Float32Array, { columns, rows }: Cells, radius: number): Float32Array {
  // First the brightest of all that is within a disc around each cell, and then the darkest of these. What a photo shows at its
  // edge goes on beyond it. The second disc is larger: along a hard edge, cells are half light and half dark.
  const margin = Math.ceil(radius + 1.5);
  const far = columns + 2 * margin;
  const beyond = new Float32Array(far * (rows + 2 * margin)).map((_, at) =>
    values[clamp(Math.floor(at / far) - margin, rows - 1) * columns + clamp((at % far) - margin, columns - 1)]!);
  const brightest = mostWithin(beyond, far, radius);
  const darkest = mostWithin(brightest.map((value) => -value), far, radius + 1.5);
  return values.map((_, cell) => -darkest[(Math.floor(cell / columns) + margin) * far + (cell % columns) + margin]!);
}

/** The highest of the values within a disc around each. */
function mostWithin(values: Float32Array, columns: number, radius: number): Float32Array {
  const most = values.slice();
  let along = values;
  const disc = discOf(radius);
  // The rows of a disc are of many lengths. What is highest along one of them follows from what is so along the next shorter one.
  for (let reach = 0; reach <= radius; reach++) {
    if (reach > 0) {
      const shorter = along;
      along = shorter.map((value, at) => Math.max(value, shorter[at % columns > 0 ? at - 1 : at]!, shorter[(at + 1) % columns > 0 ? at + 1 : at]!));
    }
    for (const [down] of disc.filter((row) => row[1] === reach)) {
      for (let at = Math.max(0, -down * columns); at < Math.min(most.length, most.length - down * columns); at++) {
        if (along[at + down * columns]! > most[at]!) most[at] = along[at + down * columns]!;
      }
    }
  }
  return most;
}

/** The cells that belong together among those that are in, and how often one of them lies at a side of the photo. */
function placesOf(isIn: (cell: number) => boolean, { columns, rows }: Cells): { cells: number[]; atSides: number }[] {
  const isSeen = new Uint8Array(columns * rows);
  const places: { cells: number[]; atSides: number }[] = [];
  for (const first of isSeen.keys()) {
    if (isSeen[first] || !isIn(first)) continue;
    isSeen[first] = 1;
    const place = { cells: [first], atSides: 0 };
    places.push(place);
    // It gets longer on the way, until all that is connected is in it.
    for (const cell of place.cells) {
      const [x, y] = [cell % columns, Math.floor(cell / columns)];
      for (const [right, down] of STEPS) {
        const next = cell + right + down * columns;
        if (x + right < 0 || x + right >= columns || y + down < 0 || y + down >= rows) place.atSides++;
        else if (!isSeen[next] && isIn(next)) {
          isSeen[next] = 1;
          place.cells.push(next);
        }
      }
    }
  }
  return places;
}

/** How far it is from each cell that is in to the nearest one that is not. Beyond the sides of the photo, all goes on. */
function depthsOf(isIn: (cell: number) => boolean, { columns, rows }: Cells): Float32Array {
  const depths = new Float32Array(columns * rows).map((_, cell) => (isIn(cell) ? Infinity : 0));
  const look = (cell: number, x: number, way: number) => {
    const [hasSide, hasRow] = [x - way >= 0 && x - way < columns, cell - way * columns >= 0 && cell - way * columns < depths.length];
    let depth = depths[cell]!;
    if (hasSide) depth = Math.min(depth, depths[cell - way]! + 1);
    if (hasRow) depth = Math.min(depth, depths[cell - way * columns]! + 1);
    if (hasRow && hasSide) depth = Math.min(depth, depths[cell - way * columns - way]! + 1.4);
    if (hasRow && x + way >= 0 && x + way < columns) depth = Math.min(depth, depths[cell - way * columns + way]! + 1.4);
    depths[cell] = depth;
  };
  // Once from the top left on, and once back.
  for (let cell = 0; cell < depths.length; cell++) if (depths[cell]! > 0) look(cell, cell % columns, 1);
  for (let cell = depths.length - 1; cell >= 0; cell--) if (depths[cell]! > 0) look(cell, cell % columns, -1);
  return depths;
}

/** Where a line across the photo or down it goes through a stroke. */
interface Cut {
  /** In pixels. */
  length: number;
  cell: number;
  ink: number[];
  /** The ink as parts of the ground beside it, which stay the same in the light and in a shadow. */
  share: number[];
}

/** Whatever is narrow and darker than the ground, along one line through each row and each column of cells. */
function cutsOf({ data, width, height }: ImageData, { size, columns }: Cells, ground: Colors): Cut[] {
  const bright = brightnessOf(ground);
  const cuts: Cut[] = [];
  const cellAt = (pixel: number) => Math.floor(Math.floor(pixel / width) / size) * columns + Math.floor((pixel % width) / size);
  const follow = (first: number, count: number, step: number) => {
    let [length, limit, beside, before] = [0, 0, 0, 0];
    for (let along = 0, pixel = first; along < count; along++, pixel += step) {
      const value = brightness(data, pixel * 4);
      if (length === 0) {
        beside = cellAt(pixel);
        limit = Math.min(0.66 * bright[beside]!, bright[beside]! - 20);
        // What begins in something dark is the end of that, and no stroke.
        if (value <= limit && before > limit) length = 1;
      } else if (value <= limit) length++;
      else {
        const middle = pixel - (1 + (length >> 1)) * step;
        const ink = CHANNELS.map((channel) => data[middle * 4 + channel]!);
        // A single pixel is noise.
        if (length > 1) cuts.push({ length, cell: cellAt(middle), ink, share: CHANNELS.map((channel) => ink[channel]! / Math.max(ground[channel][beside]!, bright[beside]! / 2)) });
        length = 0;
      }
      before = value;
    }
  };
  for (let y = size >> 1; y < height; y += size) follow(y * width, width, 1);
  for (let x = size >> 1; x < width; x += size) follow(x, height, width);
  return cuts;
}

const middleOf = (values: number[]): number => values.sort((one, other) => one - other)[values.length >> 1] ?? 0;
/** How wide the strokes of the pen are, in pixels. A signature is long, so most of the cuts go through it. */
const widthOf = (cuts: Cut[]): number => (cuts.length < 30 ? Infinity : middleOf(cuts.map(({ length }) => length)));

/**
 * The hand that holds the sheet, and the shadow of a hand or of the phone. They come in from a side of the photo, and are far
 * wider than the strokes of the pen. `bare` is how bright the photo is without these strokes.
 */
function comingIn(image: ImageData, cells: Cells, colors: Colors, light: Float32Array, around: Float32Array, widest: number) {
  const { size, columns, rows } = cells;
  const narrow = Math.min(widest, Math.max(2, widthOf(cutsOf(image, cells, [light, light, light])) / size));
  const ground = colors.map((channel) => withoutStrokes(channel, cells, narrow)) as Colors;
  const bare = brightnessOf(ground);
  // How much blue there is for its red, beside the brightest paper. Of a bright yellow, a camera may give none at all.
  const blueness = ground[2].map((blue, cell) => Math.max(1, blue) / Math.max(1, ground[0][cell]!));
  const brightest = bare.reduce((most, value) => Math.max(most, value), 0);
  const ofPaper = middleOf(Array.from(blueness).filter((_, cell) => bare[cell]! >= 0.8 * brightest));
  const cold = blueness.map((value) => value / ofPaper);

  const isDarker = (cell: number) => bare[cell]! < 0.9 * around[cell]!;
  const inDark = depthsOf(isDarker, cells);
  const toDark = depthsOf((cell) => !isDarker(cell), cells);
  // At the edge of a wide place, a corner of it can look like a stroke.
  const cuts = cutsOf(image, cells, ground).filter(({ cell }) => toDark[cell]! > 2 || inDark[cell]! > 3);
  // Those in the grain of a wooden table say nothing about the pen.
  const onPaper = cuts.filter(({ cell }) => cold[cell]! > WARM);
  const pen = onPaper.length < 30 ? cuts : onPaper;
  const penWidth = widthOf(pen);
  const penShare = CHANNELS.map((channel) => middleOf(pen.map(({ share }) => share[channel]!)));
  const penColor = CHANNELS.map((channel) => middleOf(pen.map(({ ink, cell }) => ink[channel]! / around[cell]!)));
  /** How many strokes of this pen there are in a place. */
  const strokesIn = (place: number[]) => {
    const isIn = new Set(place);
    return cuts.filter(({ length, cell, share }) => isIn.has(cell) && length < 2.5 * penWidth
      && share.every((value, channel) => Math.abs(value - penShare[channel]!) < 0.12)).length;
  };
  /** The places among these cells that come in from a side, and are far wider than the strokes of the pen, or wider and of another color. */
  const comeFromSide = (isIn: (cell: number) => boolean, depths: Float32Array) => placesOf(isIn, cells).filter(({ cells: place, atSides }) => {
    const depth = place.reduce((most, cell) => Math.max(most, depths[cell]!), 0);
    const times = (2 * depth * size) / penWidth;
    if (depth < 4 || times < 3 || atSides < depth) return false;
    const inner = place.filter((cell) => depths[cell]! > depth / 2);
    return times > 8 || CHANNELS.some((channel) =>
      Math.abs(inner.reduce((sum, cell) => sum + ground[channel][cell]! / around[cell]!, 0) / inner.length - penColor[channel]!) > 0.1);
  });

  // A dark strip along a side is an edge of the table.
  const darkPlaces = comeFromSide(isDarker, inDark).filter(({ cells: place, atSides }) => place.some((cell) => inDark[cell]! > atSides / 6));

  // Skin is warmer than paper, be it light or dark, and no shadow is as dark as the darkest skin. The light of a lamp is warmer
  // too, but that comes little by little. So it is looked for beside the brightest paper, and beside the paper around it.
  const isDarkest = (cell: number) => bare[cell]! < Math.max(0.3 * around[cell]!, 0.25 * brightest);
  const coldAround = brightnessAround(cold, columns, rows);
  const isHand = new Uint8Array(bare.length);
  for (const isSkin of [(cell: number) => cold[cell]! < WARM || isDarkest(cell), (cell: number) => cold[cell]! < WARM * coldAround[cell]!]) {
    // What shines on it is closed, and then all goes that is narrow.
    const toSkin = depthsOf((cell) => !isSkin(cell), cells);
    const inSkin = depthsOf((cell) => toSkin[cell]! <= 4, cells);
    const toCore = depthsOf((cell) => inSkin[cell]! <= 7, cells);
    const isIn = (cell: number) => toCore[cell]! < 3.5;
    const depths = depthsOf(isIn, cells);
    for (const { cells: place } of comeFromSide(isIn, depths)) {
      // With strokes of this pen on it, it is the sheet, in a light of another color. Where skin shines, something can look like a
      // stroke too, but seldom, and skin is not as even as paper.
      const inner = place.filter((cell) => depths[cell]! > 3);
      const shades = inner.map((cell) => bare[cell]! / around[cell]!).sort((one, other) => one - other);
      const [darker, middle, brighter] = [0.1, 0.5, 0.9].map((part) => shades[Math.floor(shades.length * part)]!);
      const isUneven = brighter! - darker! > 0.3 * middle!;
      if (strokesIn(inner) > Math.min(inner.length / 20, isUneven ? cuts.length / 3 : 6)) continue;
      for (const cell of place) isHand[cell] = 1;
    }
  }
  // The shadow that it throws goes with it, unless there is ink in that.
  for (const { cells: place } of darkPlaces) {
    const inner = place.filter((cell) => !isHand[cell] && inDark[cell]! > 2);
    if (place.some((cell) => isHand[cell]) && strokesIn(inner) < 4) for (const cell of inner) isHand[cell] = 1;
  }
  return { shadows: darkPlaces.map((place) => place.cells), isHand, bare };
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
