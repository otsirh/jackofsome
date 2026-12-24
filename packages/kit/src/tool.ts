import type { ComponentType } from 'react';
import type { Localized } from './i18n.ts';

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
  /** Accent colour, exposed to the tool as `--accent`. */
  accent: string;
  /** MIME types the tool can open. Files dropped on the home page are routed by these. */
  accepts: string[];
  /** Loaded only when the tool is opened, so tools do not weigh on each other. */
  load: () => Promise<{ default: ComponentType<ToolProps> }>;
}

export interface ToolProps {
  /** Set when the user arrived by dropping a file on the home page. */
  initialFile: File | null;
}

export function defineTool(manifest: ToolManifest): ToolManifest {
  return manifest;
}

/** URL of a static asset a tool declared under `handy.assets` in its package.json. */
export function toolAssetUrl(toolId: string, path: string): string {
  return new URL(`${import.meta.env.BASE_URL}tool-assets/${toolId}/${path}`, document.baseURI).href;
}
