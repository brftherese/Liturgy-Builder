// The site answers from two machines (the Precision and the NUC replica behind the same tunnel). Saved
// translations must live in one place, so on the replica (PRIMARY_ORIGIN set) the two calls that write them
// go to the primary, and so do chat edits (AI runs through the Precision's infinity). If the primary doesn't answer, the replica handles the call itself; the hourly NUC
// deploy then brings the primary's data/translations.json back over it.
const TIMEOUT_MS = 20_000;

export function forwardWrites(primaryOrigin) {
  return async (req, res, next) => {
    if (!primaryOrigin) return next();
    const writes = (req.method === 'POST' && (req.path === '/api/translate' || req.path === '/api/edit')) || (req.method === 'PUT' && req.path.startsWith('/api/translations/'));
    if (!writes) return next();
    try {
      const answer = await fetch(primaryOrigin + req.originalUrl, {
        method: req.method,
        headers: { 'content-type': 'application/json', origin: req.headers.origin || 'https://liturgy.saintignatius.us', 'cf-connecting-ip': req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '' },
        body: JSON.stringify(req.body ?? {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      res.status(answer.status).type('application/json').send(await answer.text());
    } catch (err) {
      console.error(`[primary] ${req.method} ${req.path} handled here: ${err.message}`);
      next();
    }
  };
}
