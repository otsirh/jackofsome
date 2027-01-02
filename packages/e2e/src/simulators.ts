import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';

const MINUTE = 60_000;
/** A new iPhone is up after one to five minutes. On a computer where it takes longer than this it does not come up at all. */
const PATIENCE = 15;

async function simctl(args: string[], signal = AbortSignal.timeout(5 * MINUTE)): Promise<string> {
  const { stdout } = await promisify(execFile)('xcrun', ['simctl', ...args], { signal, maxBuffer: 2 ** 26 });
  return stdout.trim();
}

/** A version of iOS that the Xcode of this Mac has. */
export interface Ios {
  identifier: string;
  /** Such as `iOS 26.5`. */
  name: string;
  isAvailable: boolean;
  supportedDeviceTypes: { identifier: string; name: string }[];
}

export async function findIos(): Promise<Ios[]> {
  const { runtimes } = JSON.parse(await simctl(['list', 'runtimes', '-j'])) as { runtimes: Ios[] };
  return runtimes.filter(({ name, isAvailable }) => isAvailable && name.startsWith('iOS'));
}

/** The newest plain iPhone that this iOS is for. The one that folds has an iOS of its own, which is for no other. */
export function iphoneFor({ supportedDeviceTypes }: Pick<Ios, 'supportedDeviceTypes'>): { identifier: string; name: string } {
  const numberOf = (name: string) => Number(/^iPhone (\d+)$/.exec(name)?.[1] ?? 0);
  // One Xcode begins with the oldest, and another with the newest.
  return supportedDeviceTypes.filter(({ name }) => name.startsWith('iPhone')).toSorted((one, other) => numberOf(other.name) - numberOf(one.name))[0]!;
}

/** An iPhone that Xcode plays on a Mac, with the Safari of its iOS. */
export class Simulator {
  // Node runs this file as it is, and does not know a field that only the constructor names.
  readonly id: string;

  constructor(id: string) {
    this.id = id;
  }

  /** A new one, turned on, whose Safari has opened a page. That takes minutes, and throws if nothing comes of it. */
  static async start(ios: Ios): Promise<Simulator> {
    const iphone = new Simulator(await simctl(['create', 'jackofsome', iphoneFor(ios).identifier, ios.identifier]));
    const late = AbortSignal.timeout(PATIENCE * MINUTE);
    try {
      await simctl(['boot', iphone.id], late);
      await simctl(['bootstatus', iphone.id, '-b'], late);
      await iphone.openFirst();
      return iphone;
    } catch (error) {
      await iphone.end();
      throw late.aborted ? new Error(`It was not there after ${PATIENCE} minutes`) : error;
    }
  }

  /** Safari is the last thing to be ready. Until then it takes an address and shows nothing, or does not even take it. */
  private async openFirst(): Promise<void> {
    let isAsked = () => {};
    const asked = new Promise<true>((resolve) => (isAsked = () => resolve(true)));
    const server = createServer((_, response) => void response.end('Here', isAsked)).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      for (let attempt = 1; attempt <= 6; attempt++) {
        await this.open(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
        if (await Promise.race([asked, new Promise((later) => setTimeout(later, MINUTE / 2, false))])) return;
      }
      throw new Error('Its Safari opens no page');
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }

  /** In another tab of Safari. Whoever needs the page sees whether it comes: what this says of it is not to be relied on. */
  async open(address: string): Promise<void> {
    await simctl(['openurl', this.id, address], AbortSignal.timeout(MINUTE)).catch(() => {});
  }

  async picture(path: string): Promise<void> {
    try {
      await simctl(['io', this.id, 'screenshot', path]);
    } catch (error) {
      // The iPhone that folds has two screens, and one of them is dark. It names them, and wants to be told which one.
      const screens = [...String(error).matchAll(/--display=(\d+)/g)].map(([, screen]) => screen!);
      if (screens.length === 0) throw error;
      for (const screen of screens) await simctl(['io', this.id, 'screenshot', `--display=${screen}`, path.replace(/(?=\.\w+$)/, `-${screen}`)]);
    }
  }

  async end(): Promise<void> {
    await simctl(['shutdown', this.id]).catch(() => {});
    await simctl(['delete', this.id]).catch(() => {});
  }
}
