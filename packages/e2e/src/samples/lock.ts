import { createCipheriv, createHash } from 'node:crypto';
import { joinBytes } from './bytes.ts';

/**
 * The standard security handler, written out by hand: the ways a PDF has been locked over the years, among them
 * those that no program writes any more and people still have files in.
 */
export interface LockOptions {
  /** 2 is RC4 with a key of 40 bits, 3 is RC4 with 128, 4 is AES with 128, and 5 the first AES with 256. */
  revision: 2 | 3 | 4 | 5;
  /** What opens the file. Empty means that it opens without a password, and is locked only against changes. */
  user: string | Uint8Array;
  /** What allows changes. */
  owner?: string | Uint8Array;
  /** False leaves the description of the file unlocked, which goes into the key. */
  metadata?: boolean;
  /** True locks only the files that are attached, and the pages open for everybody. Revisions 2 and 3 cannot do that. */
  onlyFiles?: boolean;
}

interface Lock {
  /** The object that says how the file is locked. */
  dictionary: string;
  /** The part of the trailer that the key is made with. */
  id: string;
  seal: (object: number, bytes: Uint8Array) => Uint8Array;
}

/** Fills a password up to 32 bytes. */
const PADDING = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
/** Printing allowed, changes not. */
const PERMISSIONS = -1340;

const md5 = (...parts: Uint8Array[]) => createHash('md5').update(Buffer.concat(parts)).digest();
const sha256 = (...parts: Uint8Array[]) => createHash('sha256').update(Buffer.concat(parts)).digest();
const pad = (password: Uint8Array) => Buffer.concat([password, PADDING]).subarray(0, 32);
const asBytes = (password: string | Uint8Array) => Buffer.from(typeof password === 'string' ? Buffer.from(password, 'utf8') : password);

/** Bytes that look random and are the same every time. */
const made = (name: string, length: number) => sha256(Buffer.from(name)).subarray(0, length);

function rc4(key: Uint8Array, data: Uint8Array): Buffer {
  const state = Array.from({ length: 256 }, (_, index) => index);
  const swap = (a: number, b: number) => ([state[a], state[b]] = [state[b]!, state[a]!]);
  for (let index = 0, other = 0; index < 256; index++) {
    other = (other + state[index]! + key[index % key.length]!) & 255;
    swap(index, other);
  }
  let first = 0;
  let second = 0;
  return Buffer.from(data.map((byte) => {
    first = (first + 1) & 255;
    second = (second + state[first]!) & 255;
    swap(first, second);
    return byte ^ state[(state[first]! + state[second]!) & 255]!;
  }));
}

/** What is encrypted starts with the vector it was encrypted with. */
function aes(key: Uint8Array, data: Uint8Array): Buffer {
  const vector = made('vector', 16);
  const cipher = createCipheriv(`aes-${key.length * 8}-cbc`, key, vector);
  return Buffer.concat([vector, cipher.update(data), cipher.final()]);
}

function aesBare(mode: 'cbc' | 'ecb', key: Uint8Array, data: Uint8Array): Buffer {
  const cipher = createCipheriv(`aes-256-${mode}`, key, mode === 'cbc' ? Buffer.alloc(16) : null);
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(data), cipher.final()]);
}

export function makeLock({ revision, user, owner = 'owner', metadata = true, onlyFiles = false }: LockOptions): Lock {
  const id = made('id', 16);
  const permissions = Buffer.alloc(4);
  permissions.writeInt32LE(PERMISSIONS);
  const hex = (bytes: Uint8Array) => `<${Buffer.from(bytes).toString('hex')}>`;
  const { key, entries } = revision === 5 ? newKey(asBytes(user), asBytes(owner), permissions, metadata) : oldKey(revision, asBytes(user), asBytes(owner), permissions, id, metadata);

  const method = revision === 4 ? '/AESV2 /Length 16' : '/AESV3 /Length 32';
  const [event, locked] = onlyFiles ? ['/EFOpen', '/StmF /Identity /StrF /Identity /EFF /StdCF'] : ['/DocOpen', '/StmF /StdCF /StrF /StdCF'];
  const filters = `/CF << /StdCF << /CFM ${method} /AuthEvent ${event} >> >> ${locked}${metadata ? '' : ' /EncryptMetadata false'}`;
  return {
    dictionary: `<< /Filter /Standard /V ${{ 2: 1, 3: 2, 4: 4, 5: 5 }[revision]} /R ${revision} /Length ${key.length * 8} /P ${PERMISSIONS} ${Object.entries(entries).map(([name, value]) => `/${name} ${hex(value)}`).join(' ')}${revision >= 4 ? ` ${filters}` : ''} >>`,
    id: `/ID [${hex(id)} ${hex(id)}]`,
    seal(object, bytes) {
      if (revision === 5) return aes(key, bytes);
      // Every object has a key of its own, made from its number.
      const own = md5(key, Buffer.from([object & 255, (object >> 8) & 255, (object >> 16) & 255, 0, 0]), ...(revision === 4 ? [Buffer.from('sAlT')] : []));
      const short = own.subarray(0, Math.min(16, key.length + 5));
      return revision === 4 ? aes(short, bytes) : rc4(short, bytes);
    },
  };
}

interface Key {
  key: Buffer;
  /** What the file keeps, to tell a right password from a wrong one. */
  entries: Record<string, Uint8Array>;
}

/** Revisions 2 to 4: the key is made from the password itself. */
function oldKey(revision: 2 | 3 | 4, user: Buffer, owner: Buffer, permissions: Buffer, id: Buffer, metadata: boolean): Key {
  const length = revision === 2 ? 5 : 16;
  const again = (hash: Buffer) => {
    if (revision >= 3) for (let time = 0; time < 50; time++) hash = md5(hash.subarray(0, length));
    return hash.subarray(0, length);
  };
  const over = (key: Buffer, data: Buffer) => {
    for (let time = 0; time <= (revision >= 3 ? 19 : 0); time++) data = rc4(key.map((byte) => byte ^ time), data);
    return data;
  };
  const O = over(again(md5(pad(owner.length > 0 ? owner : user))), pad(user));
  const key = again(md5(pad(user), O, permissions, id, ...(revision === 4 && !metadata ? [Buffer.alloc(4, 0xff)] : [])));
  const U = revision === 2 ? over(key, PADDING) : Buffer.concat([over(key, md5(PADDING, id)), Buffer.alloc(16)]);
  return { key, entries: { O, U } };
}

/** Revision 5: the key is random, and is kept in the file encrypted with each of the passwords. */
function newKey(user: Buffer, owner: Buffer, permissions: Buffer, metadata: boolean): Key {
  const key = made('key', 32);
  const [userCheck, userSalt, ownerCheck, ownerSalt] = ['user check', 'user salt', 'owner check', 'owner salt'].map((name) => made(name, 8)) as [Buffer, Buffer, Buffer, Buffer];
  const U = Buffer.concat([sha256(user, userCheck), userCheck, userSalt]);
  const O = Buffer.concat([sha256(owner, ownerCheck, U), ownerCheck, ownerSalt]);
  const UE = aesBare('cbc', sha256(user, userSalt), key);
  const OE = aesBare('cbc', sha256(owner, ownerSalt, U), key);
  const Perms = aesBare('ecb', key, joinBytes(permissions, Buffer.alloc(4, 0xff), Buffer.from(metadata ? 'Tadb' : 'Fadb'), made('filler', 4)));
  return { key, entries: { O, U, OE, UE, Perms } };
}
