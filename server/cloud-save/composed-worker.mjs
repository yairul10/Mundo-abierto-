import guestWorker from './guest-light-backup-worker.mjs';
import playGamesWorker from './play-games-identity-worker.mjs';

// Both services share the deployed Worker. Privacy routes must reach the
// identity service as well; unrecognized paths retain the existing fallback.
export default {
 fetch(request, env, ctx) {
  const path = new URL(request.url).pathname;
  const identityRoute = path.startsWith('/v1/play-games/') ||
   path.startsWith('/v1/gifts/') || path.startsWith('/v1/privacy/');
  return (identityRoute ? playGamesWorker : guestWorker).fetch(request, env, ctx);
 }
};
