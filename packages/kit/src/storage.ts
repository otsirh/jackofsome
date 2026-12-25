/** Per-tool localStorage. Never throws: storage can be full or blocked. */
export function toolStorage(toolId: string) {
  const key = (name: string) => `jackofsome:${toolId}:${name}`;
  return {
    get(name: string): string | null {
      try {
        return localStorage.getItem(key(name));
      } catch {
        return null;
      }
    },
    set(name: string, value: string): boolean {
      try {
        localStorage.setItem(key(name), value);
        return true;
      } catch {
        return false;
      }
    },
    remove(name: string): void {
      try {
        localStorage.removeItem(key(name));
      } catch {
        // Nothing stored, nothing to remove.
      }
    },
  };
}
