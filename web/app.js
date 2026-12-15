const $ = id => document.getElementById(id);
const samples = {
  specific: 'We reduced our API p95 latency from 420 ms to 180 ms by replacing three sequential database lookups with one indexed query. The test used 12,000 requests against a staging copy. Memory use increased by 8 MB. Next week we will repeat the test under production traffic before rolling it out.',
  formula: "I was rejected 100 times. Then I learned ONE thing. Success isn't about working harder. It's about unlocking your potential. In today's rapidly evolving landscape, this revolutionary mindset is a game-changer. Read that again. The future is here. Agree? Comment YES below and repost to inspire your network!"
};
let controller;
$('post').value = samples.specific;
document.querySelectorAll('[data-sample]').forEach(button => button.onclick = () => { $('post').value = samples[button.dataset.sample]; });
$('reveal').onclick = () => { $('warning').hidden = true; };
$('cancel').onclick = () => controller?.abort();
document.addEventListener('visibilitychange', () => { if (document.hidden) controller?.abort(); });
$('form').onsubmit = async event => {
  event.preventDefault();
  const text = $('post').value.trim();
  if (text.length < 20) { $('status').textContent = 'Enter at least 20 characters.'; return; }
  controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  $('submit').disabled = true; $('cancel').hidden = false; $('result').hidden = true;
  $('status').textContent = 'Scoring with Clef-flash…';
  try {
    const response = await fetch('/api/classify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: controller.signal });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Scoring failed. Please retry.');
    if (!Number.isInteger(data.slop_score) || data.slop_score < 0 || data.slop_score > 100 || typeof data.short_reason !== 'string') throw Error('Invalid model result. Please retry.');
    $('preview').textContent = text;
    $('score').textContent = `SLOP ${data.slop_score} / 100`;
    $('score').dataset.level = data.slop_score >= 70 ? 'high' : data.slop_score >= 35 ? 'medium' : 'low';
    $('reason').textContent = data.short_reason;
    $('warning-score').textContent = `SLOP ${data.slop_score}`;
    $('warning-reason').textContent = data.short_reason;
    $('warning').hidden = data.slop_score < 70;
    $('result').hidden = false; $('status').textContent = 'Scored by Clef-flash.';
  } catch (error) { $('status').textContent = error.name === 'AbortError' ? 'Scoring stopped. You can try again.' : error.message; }
  finally { clearTimeout(timeout); controller = null; $('submit').disabled = false; $('cancel').hidden = true; }
};
try {
  const response = await fetch('/api/classify', { signal: AbortSignal.timeout(10000) });
  const data = await response.json();
  $('status').textContent = data.configured ? 'Ready · Clef-flash' : 'Live scoring is not configured yet.';
} catch { $('status').textContent = 'Could not check the connection. You can still try scoring a post.'; }
