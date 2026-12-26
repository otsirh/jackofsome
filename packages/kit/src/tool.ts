import type { ComponentType } from 'react';
import type { Localized, Messages } from './i18n.ts';

/**
 * The contract between the shell and a tool. The shell knows nothing else
 * about a tool, and a tool knows nothing about the shell or other tools.
 */
export interface ToolManifest {
  /** Stable id: the URL (`/<id>`), the storage namespace and the asset folder. */
  id: string;
  name: Localized<string>;
  description: Localized<string>;
  /** Path data for a 24×24 stroked icon. */
  icon: string;
  /** Accent colour, `#rrggbb`, exposed to the tool as `--accent`. White has to be readable on it. */
  accent: string;
  /** MIME types the tool can open. Files dropped on the home page are routed by these. */
  accepts: string[];
  /** The same for several files dropped together, if the tool can take them. */
  acceptsMany?: string[];
  /** How many files that can be, where it is not any number. */
  atMost?: number;
  /**
   * Loaded only when the tool is opened, so tools do not weigh on each other. `messages` are its texts, together with those
   * that they bring along: whoever comes to the address of the tool gets them at the same time as the texts of the shell.
   */
  load: () => Promise<{ default: ComponentType<ToolProps>; messages: Messages<unknown> }>;
}

export interface ToolProps {
  /** Set when there was a file before there was the tool: dropped on the home page, or while the tool was loading. */
  initialFile: File | null;
  /** All of them. More than one only for tools with `acceptsMany`. */
  initialFiles: File[];
}

export function defineTool(manifest: ToolManifest): ToolManifest {
  return manifest;
}

/** URL of a static asset that a tool or a package, named by its folder, declared under `jackofsome.assets` in its package.json. */
export function toolAssetUrl(owner: string, path: string): string {
  // Which folder that is comes from `toolAssets` in apps/web/vite-plugins.ts.
  return new URL(`${import.meta.env.BASE_URL}${import.meta.env.TOOL_ASSETS}/${owner}/${path}`, document.baseURI).href;
}
