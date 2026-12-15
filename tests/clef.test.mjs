import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, mapClefResponse } from '../lib/clef.mjs';
const env = { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 'private-test-token' };
const decisions = { answers: { slop_score: { score: 3.75 }, dominant_signal: { choice: 'engagement_bait' } } };
async function invoke(handler, body = { text: 'A long enough example post to score.' }, method = 'POST', headers = {}) {
  const res = { code: 0, headers: {}, setHeader(k,v) { this.headers[k] = v; }, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ method, body, headers: { host: 'demo.test', 'content-type': 'application/json', ...headers } }, res);
  return res;
}
test('Clef migration preserves six-level score scaling and fixed rubric', async () => {
  let request;
  const handler = createHandler({ env, admit: () => true, fetcher: async (url, options) => {
    request = { url, options };
    return Response.json({ success: true, result: decisions });
  } });
  const response = await invoke(handler);
  assert.equal(response.code, 200); assert.equal(response.body.slop_score, 75);
  assert.match(request.url, /ai\/run\/@cf\/cloudflare\/clef-flash$/);
  assert.equal(request.options.headers.Authorization, 'Bearer private-test-token');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, 'clef-flash'); assert.equal(body.questions.slop_score.criteria.length, 6);
  assert.equal(JSON.stringify(response.body).includes(env.CLOUDFLARE_API_TOKEN), false);
});
test('configuration endpoint discloses no credentials', async () => {
  const response = await invoke(createHandler({ env }), null, 'GET');
  assert.deepEqual(response.body, { configured: true, model: 'clef-flash' });
  assert.equal((await invoke(createHandler({ env: {} }))).code, 503);
});
test('invalid input, cross-origin requests and throttling never reach provider', async () => {
  const handler = createHandler({ env, admit: () => false, fetcher: () => { throw Error('must not call'); } });
  assert.equal((await invoke(handler, { text: 'short' })).code, 400);
  assert.equal((await invoke(handler, { text: 'x'.repeat(6001) })).code, 400);
  assert.equal((await invoke(handler, undefined, 'POST', { origin: 'https://other.test' })).code, 403);
  assert.equal((await invoke(handler)).code, 429);
});
test('provider failures, quotas and malformed responses cannot become scores', async () => {
  for (const [upstream, expected] of [[new Response('', { status: 429 }),429], [new Response('', { status: 401 }),502], [Response.json({ success: false }),502], [Response.json({ result: { answers: {} } }),502]]) {
    const res = await invoke(createHandler({ env, admit: () => true, fetcher: async () => upstream }));
    assert.equal(res.code, expected); assert.equal(res.body.slop_score, undefined);
  }
  assert.throws(() => mapClefResponse({ answers: { slop_score: { score: 7 }, dominant_signal: { choice: 'none' } } }));
});
