import { createApp } from './app.js';

const { app, config, logger } = createApp();

app.listen(config.port, () => {
  logger.info('SERVER_STARTED', {
    storeName: config.storeName,
    url: `http://localhost:${config.port}`,
    mockAdminToken: config.adminToken,
    mode: 'offline-local-mock',
  });
});
