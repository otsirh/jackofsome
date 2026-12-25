import type { ToolManifest } from '@jackofsome/kit';

/** Every folder in /tools with a manifest.ts is a tool. Nothing else to register. */
const modules = import.meta.glob<{ default: ToolManifest }>('../../../tools/*/manifest.ts', { eager: true });

export const tools: ToolManifest[] = Object.entries(modules).map(([path, module]) => {
  const folder = path.split('/').at(-2);
  // Assets are collected by folder name, so the two must agree.
  if (module.default.id !== folder) throw new Error(`Tool id "${module.default.id}" must match its folder "${folder}"`);
  return module.default;
});
