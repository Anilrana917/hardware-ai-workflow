export function createIdempotencyStore() {
  const store = new Map();

  return {
    get: (key) => store.get(key) || null,
    has: (key) => store.has(key),
    set: (key, response) => {
      store.set(key, {
        response,
        cachedAt: new Date().toISOString(),
      });
    },
    size: () => store.size,
    reset: () => store.clear(),
  };
}
