import guestWorker from './guest-light-backup-worker.mjs';
import playGamesWorker from './play-games-identity-worker.mjs';
// Keep both the guest backup and Google Play routes on the existing service.
export default {fetch(request,env,ctx){const path=new URL(request.url).pathname;return (path.startsWith('/v1/play-games/')||path.startsWith('/v1/gifts/'))?playGamesWorker.fetch(request,env,ctx):guestWorker.fetch(request,env,ctx)}};
