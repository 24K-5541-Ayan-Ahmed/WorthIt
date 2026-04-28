/** Middleware: require authenticated session */
function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();
  return res.status(401).json({ error: 'Unauthorized' });
}

/** Attach user to res.locals for convenience in route handlers */
function attachUser(req, res, next) {
  res.locals.user = req.session?.user || null;
  next();
}

module.exports = { requireAuth, attachUser };
