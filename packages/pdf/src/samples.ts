/** What pdf.js reads a picture with. `internal`: what comes of it goes no further, so there is no need for a copy. */
interface Picture {
  /** Whether its samples are reversed, or stretched in some other way. */
  needsDecode: boolean;
  getImageBytes(length: number, how?: { internal?: boolean }): Promise<Uint8Array>;
}

/**
 * Runs in the worker, behind pdf.js. It goes there as text, so it can use nothing from outside.
 *
 * Samples that are reversed pdf.js turns round right where they lie. If a picture is not packed, they lie in the file itself.
 * Then it is a negative the next time that it is drawn, be it on another page or on the same one in another size, and right again
 * the time after that. So pdf.js gets a copy of them. Packed ones are in memory of their own already.
 */
export function copySamples({ prototype: picture }: { prototype: Picture }): void {
  const { getImageBytes } = picture;
  picture.getImageBytes = function (length, how) {
    return getImageBytes.call(this, length, this.needsDecode ? { ...how, internal: false } : how);
  };
}
