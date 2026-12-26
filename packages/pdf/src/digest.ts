const FLOAT = new Float64Array(1);
const WORDS = new Int32Array(FLOAT.buffer);

const turned = (word: number, by: number): number => (word << by) | (word >>> (32 - by));
// Two of the kind that is called MurmurHash3, with 32 bits each: what they come to, once they have taken in one more word.
const oneWith = (one: number, word: number): number =>
  (Math.imul(turned(one ^ Math.imul(turned(Math.imul(word, 0xcc9e2d51), 15), 0x1b873593), 13), 5) + 0xe6546b64) | 0;
const twoWith = (two: number, word: number): number =>
  (Math.imul(turned(two ^ Math.imul(turned(Math.imul(word, 0x239b961b), 16), 0xab0e9789), 15), 5) + 0x561ccd1b) | 0;

/**
 * Takes in one value after the other and keeps none of them. What it comes to is short, and the same for the same values.
 * For any others it is another one: 64 bits, so that this fails once in more tries than there will ever be. It is no
 * secret how it is made, and nothing here may depend on that.
 */
export class Digest {
  private one = 0x6a09e667 | 0;
  private two = 0xbb67ae85 | 0;

  /** A number of 32 bits. */
  word(word: number): void {
    this.one = oneWith(this.one, word);
    this.two = twoWith(this.two, word);
  }

  number(number: number): void {
    // There is a zero below zero, and pdf-lib writes it as any other.
    FLOAT[0] = number + 0;
    this.word(WORDS[0]!);
    this.word(WORDS[1]!);
  }

  text(text: string): void {
    this.word(text.length);
    for (let at = 0; at < text.length; at++) this.word(text.charCodeAt(at));
  }

  bytes(bytes: Uint8Array | Uint8ClampedArray): void {
    this.word(bytes.length);
    // Four at a time, and they can only be read like that from a place that is a multiple of four.
    const { buffer, byteOffset } = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
    const words = new Int32Array(buffer, byteOffset, bytes.length >> 2);
    // There may be a hundred million, and in the two fields each step would take ten times as long.
    let { one, two } = this;
    for (let at = 0; at < words.length; at++) {
      one = oneWith(one, words[at]!);
      two = twoWith(two, words[at]!);
    }
    this.one = one;
    this.two = two;
    for (let at = words.length * 4; at < bytes.length; at++) this.word(bytes[at]!);
  }

  /** All that another one has taken in. */
  digest({ one, two }: Digest): void {
    this.word(one);
    this.word(two);
  }

  toString(): string {
    return [this.one, this.two].map((word) => {
      // Until here the last values have not yet reached every bit.
      const half = Math.imul(word ^ (word >>> 16), 0x85ebca6b);
      const whole = Math.imul(half ^ (half >>> 13), 0xc2b2ae35);
      return ((whole ^ (whole >>> 16)) >>> 0).toString(16).padStart(8, '0');
    }).join('');
  }
}
