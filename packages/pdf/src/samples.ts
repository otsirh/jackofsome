/** What pdf.js reads a picture with. `internal`: what comes of it goes no further, so there is no need for a copy. */
interface Picture {
  getImageBytes(length: number, how?: { internal?: boolean }): Promise<Uint8Array>;
}

/**
 * Runs in the worker, behind pdf.js. It goes there as text, so it can use nothing from outside.
 *
 * Some samples pdf.js changes right where they lie. Reversed ones it turns round, and in a picture that is too large for a canvas
 * it takes the red ones for the blue ones and back. If a picture is not packed, they lie in the file itself. Then it is a negative
 * the next time that it is drawn, be it on another page or on the same one in another size, and right again the time after
 * that. So it always gets a copy of such samples. Others are in memory of their own already.
 */
export function copySamples({ prototype: picture }: { prototype: Picture }): void {
  const { getImageBytes } = picture;
  picture.getImageBytes = function (length, how) {
    return getImageBytes.call(this, length, { ...how, internal: false });
  };
}
