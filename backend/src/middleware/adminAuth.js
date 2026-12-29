export function createAdminAuthMiddleware({ config, logger }) {
  return function requireAdminAuth(req, res, next) {
    const providedToken = req.header('x-admin-token');

    if (!providedToken || providedToken !== config.adminToken) {
      logger.warn('UNAUTHORIZED_ACCESS_ATTEMPT', {
        method: req.method,
        path: req.originalUrl,
        hasTokenHeader: Boolean(providedToken),
      });
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Valid x-admin-token header is required for admin approval actions.',
      });
    }

    next();
  };
}
