import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/cloud-save/composed-worker.mjs';

test('shared Worker routes backup, identity, gifts and privacy requests', async () => {
 const request = path => worker.fetch(new Request('https://example.test' + path), {}, {});
 const guest = await request('/v1/light-backup-test');
 assert.equal(guest.status, 401);
 assert.equal((await guest.json()).error, 'unauthorized');
 for (const path of ['/v1/play-games/me', '/v1/gifts/claims', '/v1/privacy/deletion-request']) {
  const response = await request(path);
  assert.equal(response.status, 503, path);
  assert.equal((await response.json()).error, 'not_configured', path);
 }
 const web = await request('/v1/privacy/web/start');
 assert.equal(web.status, 503);
 assert.match(await web.text(), /verificación web aún no está disponible/);
 assert.equal((await request('/unknown')).status, 404);
});
