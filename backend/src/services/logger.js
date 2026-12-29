export function createLogger({ silent = false, maxInMemoryLogs = 250 } = {}) {
  const logs = [];

  function write(level, event, context = {}) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      event,
      ...context,
    };

    logs.unshift(entry);
    if (logs.length > maxInMemoryLogs) {
      logs.length = maxInMemoryLogs;
    }

    if (!silent) {
      console.log(JSON.stringify(entry));
    }

    return entry;
  }

  return {
    info: (event, context) => write('INFO', event, context),
    warn: (event, context) => write('WARN', event, context),
    error: (event, context) => write('ERROR', event, context),
    getLogs: ({ requestId, orderId, limit = 100 } = {}) => {
      let filtered = logs;
      if (requestId) filtered = filtered.filter((l) => l.requestId === requestId);
      if (orderId) filtered = filtered.filter((l) => l.orderId === orderId);
      return filtered.slice(0, limit);
    },
    reset: () => {
      logs.length = 0;
    },
  };
}
