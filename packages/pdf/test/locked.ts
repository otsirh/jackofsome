import { createCipheriv, createHash, randomBytes } from 'node:crypto';

/** The ways to lock a PDF with a password, by the number that the file itself gives them. */
export const REVISIONS = [2, 3, 4, 5, 6] as const;
type Revision = (typeof REVISIONS)[number];

interface Lock {
  revision: Revision;
  /** The two passwords, as the bytes that some program made of them. Nothing in a file says how it did that. */
  user: Uint8Array;
  owner: Uint8Array;
  /** False when the description of the file is left open, which counts in the key. Revisions 2 and 3 cannot do that. */
  metadata?: boolean;
  /** True when the page has a description of its own, which is locked in any case. */
  described?: boolean;
  /** False when the file has no name of its own (`/ID`), which has to be there, and counts in the key of the older revisions. */
  named?: boolean;
  /** False when only the pages are locked, and the texts that the file says of itself are not. Revisions 2 and 3 cannot do that. */
  texts?: boolean;
  /** A title in UTF-16 and in round brackets, as most programs write it. Without it there is one in hex. */
  title?: string;
  /** Something more that the page, what it draws and the description of the file say of themselves. */
  more?: string;
  /** True when everything that the lock says is written in an object of its own. */
  inPieces?: boolean;
  /** True when the key has 40 bits. That is too short for revision 4, and pdf.js fills it up with zeros. */
  short?: boolean;
  /** The text in a later version of what the page draws. The list of contents leads to the one before it. */
  later?: string;
  /** The way in which what the page draws is locked, if that says so itself. Revisions 2 and 3 cannot do that. */
  way?: 'StdCF' | 'Identity';
  /** True when the title and the two passwords are in round brackets, and go on in the next line after every few letters. */
  broken?: boolean;
}

export const TEXT = 'Locked away';
export const TITLE = 'A locked title';
/** What the file says about itself for other programs. */
export const DESCRIPTION = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"></rdf:RDF></x:xmpmeta>';

/**
 * A file of one page, locked by hand the way ISO 32000-2 describes in 7.6. pdf-lib does not write
 * revision 5, and it makes the bytes of a password itself, always in the same way.
 */
export function locked({ revision, user, owner, metadata = true, described = false, named = true, texts = true, title, more = '', inPieces = false, short = false, later, way, broken = false }: Lock): Uint8Array {
  const id = randomBytes(named ? 16 : 0);
  const permissions = Buffer.from('c4faffff', 'hex');
  const { key, entries } = revision < 5
    ? oldLock(revision, user, owner, metadata, permissions, id, revision === 2 || short ? 5 : 16)
    : newLock(revision, user.subarray(0, 127), owner.subarray(0, 127), metadata, permissions);

  const seal = (object: number, text: Buffer) => {
    if (revision >= 5) return aes(key, text);
    const whole = revision === 4 ? Buffer.concat([key, Buffer.alloc(16)]).subarray(0, 16) : key;
    const own = hash('md5', whole, Buffer.from([object, 0, 0, 0, 0]), Buffer.from(revision === 4 ? 'sAlT' : '')).subarray(0, Math.min(whole.length + 5, 16));
    return revision === 4 ? aes(own, text) : rc4(own, text);
  };
  const drawing = (text: string) => {
    const plain = Buffer.from(`BT /F1 18 Tf 60 750 Td (${text}) Tj ET`);
    const content = way === 'Identity' ? plain : seal(4, plain);
    const says = way ? `/Filter [/Crypt] /DecodeParms [<< /Name /${way} >>]` : '';
    return `<< /Length ${content.length} ${says} ${more} >>\nstream\n${content.toString('latin1')}\nendstream`;
  };
  const inBrackets = (text: Buffer) => {
    const inOneLine = text.toString('latin1').replace(/[\\()]/g, '\\$&').replaceAll('\r', '\\r');
    return `(${broken ? inOneLine.replace(/(?:\\.|[^\\]){5}/gs, '$&\\\r\n') : inOneLine})`;
  };
  const inHex = (text: Buffer) => `<${text.toString('hex')}>`;
  const sealedTitle = title === undefined
    ? (broken ? inBrackets : inHex)(texts ? seal(6, Buffer.from(TITLE)) : Buffer.from(TITLE))
    : inBrackets(seal(6, Buffer.from(`\ufeff${title}`, 'utf16le').swap16()));
  const description = (number: number, isSealed: boolean) => {
    const content = isSealed ? seal(number, Buffer.from(DESCRIPTION)) : Buffer.from(DESCRIPTION);
    return `<< /Type /Metadata /Subtype /XML /Length ${content.length} >>\nstream\n${content.toString('latin1')}\nendstream`;
  };
  const pieces: string[] = described ? [description(9, true)] : [];
  const say = (what: string) => (inPieces ? `${8 + pieces.push(what)} 0 R` : what);
  const filter = () => {
    const way = say(`<< /CFM ${say(revision === 4 ? '/AESV2' : '/AESV3')} /AuthEvent /DocOpen /Length ${key.length} >>`);
    return `/CF ${say(`<< /StdCF ${way} >>`)} /StmF ${say('/StdCF')} /StrF ${say(texts ? '/StdCF' : '/Identity')}`;
  };
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Metadata 7 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R ${described ? '/Metadata 9 0 R' : ''} ${more} >>`,
    drawing(TEXT),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Title ${sealedTitle} ${more} >>`,
    description(7, metadata || revision < 4),
    [
      `<< /Filter ${say('/Standard')} /V ${say(String({ 2: 1, 3: 2, 4: 4, 5: 5, 6: 5 }[revision]))} /R ${say(String(revision))}`,
      `/Length ${say(String(key.length * 8))} /P ${say(String(permissions.readInt32LE()))}`,
      ...Object.entries(entries).map(([name, value]) => `/${name} ${say((broken ? inBrackets : inHex)(value))}`),
      revision >= 4 ? filter() : '', metadata ? '' : `/EncryptMetadata ${say('false')}`, '>>',
    ].join(' '),
  ];
  objects.push(...pieces);

  let file = '%PDF-1.7\n';
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  if (later) file += `4 0 obj\n${drawing(later)}\nendobj\n`;
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}`;
  const name = named ? `/ID [<${id.toString('hex')}> <${id.toString('hex')}>]` : '';
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R /Encrypt 8 0 R ${name} >>\nstartxref\n${start}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(file, 'latin1'));
}

interface Keys {
  /** What everything in the file is locked with. */
  key: Buffer;
  /** What the file says about the passwords. */
  entries: Record<string, Buffer>;
}

const PADDING = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');

/** Revisions 2 to 4: the key comes out of the password itself. From the third on, every step is done many times. */
function oldLock(revision: Revision, user: Uint8Array, owner: Uint8Array, metadata: boolean, permissions: Buffer, id: Buffer, length: number): Keys {
  const filled = (password: Uint8Array) => Buffer.concat([password, PADDING]).subarray(0, 32);
  const toKey = (...parts: Uint8Array[]) => {
    let key = hash('md5', ...parts).subarray(0, length);
    if (revision > 2) for (let time = 0; time < 50; time++) key = hash('md5', key).subarray(0, length);
    return key;
  };
  const mix = (key: Buffer, data: Buffer) => {
    for (let time = 0; time < (revision > 2 ? 20 : 1); time++) data = rc4(key.map((byte) => byte ^ time), data);
    return data;
  };
  const O = mix(toKey(filled(owner)), filled(user));
  const key = toKey(filled(user), O, permissions, id, Buffer.from(revision === 4 && !metadata ? 'ffffffff' : '', 'hex'));
  const U = revision === 2 ? mix(key, PADDING) : Buffer.concat([mix(key, hash('md5', PADDING, id)), Buffer.alloc(16)]);
  return { key, entries: { O, U } };
}

/** Revisions 5 and 6: the key is drawn by lot and kept in the file twice, locked with each of the passwords. */
function newLock(revision: Revision, user: Uint8Array, owner: Uint8Array, metadata: boolean, permissions: Buffer): Keys {
  const key = randomBytes(32);
  const digest = revision === 5 ? (...parts: Uint8Array[]) => hash('sha256', ...parts) : slowHash;
  const keep = (password: Uint8Array, other: Uint8Array = new Uint8Array()) => {
    const [salt, keySalt] = [randomBytes(8), randomBytes(8)];
    return [
      Buffer.concat([digest(password, salt, other), salt, keySalt]),
      cipher('aes-256-cbc', digest(password, keySalt, other), Buffer.alloc(16), key),
    ] as const;
  };
  const [U, UE] = keep(user);
  const [O, OE] = keep(owner, U);
  const Perms = cipher('aes-256-ecb', key, null, Buffer.concat([permissions, Buffer.from('ffffffff', 'hex'), Buffer.from(metadata ? 'Tadb' : 'Fadb'), randomBytes(4)]));
  return { key, entries: { O, U, OE, UE, Perms } };
}

/** What revision 6 has in place of a plain SHA-256: algorithm 2.B of the standard. */
function slowHash(password: Uint8Array, salt: Uint8Array, other: Uint8Array): Buffer {
  let digest = hash('sha256', password, salt, other);
  for (let round = 1, last = 0; round <= 64 || last > round - 33; round++) {
    const mixed = cipher('aes-128-cbc', digest.subarray(0, 16), digest.subarray(16, 32), Buffer.concat(Array(64).fill([password, digest, other]).flat()));
    digest = hash(['sha256', 'sha384', 'sha512'][mixed.subarray(0, 16).reduce((sum, byte) => sum + byte) % 3]!, mixed);
    last = mixed.at(-1)!;
  }
  return digest.subarray(0, 32);
}

const hash = (name: string, ...parts: Uint8Array[]): Buffer => createHash(name).update(Buffer.concat(parts)).digest();

function cipher(name: string, key: Uint8Array, start: Uint8Array | null, data: Uint8Array): Buffer {
  const made = createCipheriv(name, key, start).setAutoPadding(false);
  return Buffer.concat([made.update(data), made.final()]);
}

/** Strings and streams: filled up to whole blocks, with the random start written in front. */
function aes(key: Buffer, data: Buffer): Buffer {
  const start = randomBytes(16);
  const missing = 16 - (data.length % 16);
  return Buffer.concat([start, cipher(`aes-${key.length * 8}-cbc`, key, start, Buffer.concat([data, Buffer.alloc(missing, missing)]))]);
}

/** Node leaves RC4 out, because nothing new should be locked with it. */
function rc4(key: Uint8Array, data: Uint8Array): Buffer {
  const state = Array.from({ length: 256 }, (_, index) => index);
  const swap = (a: number, b: number) => ([state[a], state[b]] = [state[b]!, state[a]!]);
  for (let i = 0, j = 0; i < 256; i++) swap(i, (j = (j + state[i]! + key[i % key.length]!) & 255));
  let i = 0;
  let j = 0;
  return Buffer.from(data.map((byte) => {
    i = (i + 1) & 255;
    j = (j + state[i]!) & 255;
    swap(i, j);
    return byte ^ state[(state[i]! + state[j]!) & 255]!;
  }));
}
