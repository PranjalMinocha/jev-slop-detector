import { createHash } from 'node:crypto';
import { buildJevRequest } from '../src/classifier.js';

const windows = new Map();
export function allow(req, now = Date.now()) {
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || 'unknown').split(',')[0];
  const key = createHash('sha256').update(ip).digest('hex');
  for (const [key, value] of windows) if (now - value.start > 60_000) windows.delete(key);
  const entry = windows.get(key) || { start: now, count: 0 };
  entry.count++; windows.set(key, entry);
  if (windows.size > 2000) windows.delete(windows.keys().next().value);
  return entry.count <= 6;
}

export function mapClefResponse(data) {
  const score = data?.answers?.slop_score;
  const signal = data?.answers?.dominant_signal;
  const criteria = buildJevRequest('').questions.dominant_signal.criteria;
  if (!Number.isFinite(score?.score) || score.score < 0 || score.score > 5 || !Object.hasOwn(criteria, signal?.choice)) {
    throw new Error('Invalid model decisions.');
  }
  return {
    slop_score: Math.round(score.score * 20),
    short_reason: signal.choice === 'none' ? 'No dominant writing-style signal was identified.' : criteria[signal.choice],
    signal: signal.choice,
    model: 'clef-flash'
  };
}

export function createHandler({ env = process.env, fetcher = fetch, admit = allow } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const configured = Boolean(/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID || '') && env.CLOUDFLARE_API_TOKEN);
    if (req.method === 'GET') return res.status(200).json({ configured, model: 'clef-flash' });
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'Use POST.' }); }
    if (req.headers.origin) {
      try { if (new URL(req.headers.origin).host !== req.headers.host) return res.status(403).json({ error: 'Use the demo page.' }); }
      catch { return res.status(403).json({ error: 'Invalid origin.' }); }
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return res.status(415).json({ error: 'Send JSON.' });
    let text;
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (typeof body?.text !== 'string' || body.text.trim().length < 20 || body.text.length > 6000) throw Error();
      text = body.text.replace(/\s+/g, ' ').trim();
    } catch { return res.status(400).json({ error: 'Enter between 20 and 6,000 characters.' }); }
    if (!configured) return res.status(503).json({ error: 'Live scoring is not configured yet. Please try again later.' });
    if (!admit(req)) { res.setHeader('Retry-After', '60'); return res.status(429).json({ error: 'Please wait a minute before scoring more posts.' }); }
    try {
      const response = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/cloudflare/clef-flash`, {
        method: 'POST', signal: AbortSignal.timeout(20_000),
        headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(buildJevRequest(text, 'clef-flash'))
      });
      if (!response.ok) {
        if (response.status === 429) return res.status(429).json({ error: 'The model usage limit has been reached. Please try again later.' });
        return res.status(502).json({ error: 'The model service is unavailable. Please try again later.' });
      }
      const data = await response.json();
      if (data.success === false) return res.status(502).json({ error: 'The model could not score this post. Please try again later.' });
      return res.status(200).json(mapClefResponse(data.result || data));
    } catch (error) {
      return res.status(error?.name === 'TimeoutError' ? 504 : 502).json({ error: 'Scoring could not finish. Please try again.' });
    }
  };
}
