/** Per-tool localStorage. Never throws: storage can be full or blocked. */
export function toolStorage(toolId: string) {
  const key = (name: string) => `jackofsome:${toolId}:${name}`;
  const get = (name: string): string | null => {
    try {
      return localStorage.getItem(key(name));
    } catch {
      return null;
    }
  };
  return {
    get,
    /**
     * What has been kept as an object in JSON. What lies there can be damaged, or something else may have put it there: then
     * there are no fields, and those that there are can still be anything.
     */
    getFields<T extends object>(name: string): { [Field in keyof T]?: unknown } {
      try {
        // Nothing is left of null here, and it has no fields to ask for.
        return { ...(JSON.parse(get(name) ?? '{}') as T) };
      } catch {
        return {};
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
    /** Calls `act` with what is kept under this name whenever another tab has changed or removed it. Returns how to stop that. */
    watch(name: string, act: (value: string | null) => void): () => void {
      // Without a key, all that the site keeps was cleared at once.
      const onStorage = (event: StorageEvent) => (event.key === null || event.key === key(name)) && act(get(name));
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },
  };
}
