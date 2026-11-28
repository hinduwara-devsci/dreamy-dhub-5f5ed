// Platform detection + strict URL validation (also acts as an allow-list / SSRF guard).
const { AppError } = require('./errors');
const P = [
  { id: 'youtube', name: 'YouTube', host: /^((www|m|music)\.)?(youtube\.com|youtu\.be)$/i,
    ok: u => /youtu\.be$/i.test(u.hostname) ? u.pathname.length > 1 : /^\/(watch|shorts\/|live\/)/.test(u.pathname) },
  { id: 'instagram', name: 'Instagram', host: /^(www\.)?instagram\.com$/i,
    ok: u => /^(\/[^/]+)?\/(reels?|p|tv)\/[^/]+/.test(u.pathname) },
  { id: 'tiktok', name: 'TikTok', host: /^((www|m|vm|vt)\.)?tiktok\.com$/i,
    ok: u => /^(vm|vt)\./i.test(u.hostname) ? u.pathname.length > 1 : /^\/(@[^/]+\/video\/|t\/|v\/)/.test(u.pathname) },
  { id: 'facebook', name: 'Facebook', host: /^((www|m|web)\.)?(facebook\.com|fb\.watch)$/i,
    ok: u => /fb\.watch$/i.test(u.hostname) ? u.pathname.length > 1
      : /^\/(share\/(v|r)\/|watch|reel\/|videos\/|video\.php|[^/]+\/videos\/)/.test(u.pathname) }
];

function detect(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw new AppError('INVALID_URL', 'That doesn’t look like a valid link.'); }
  if (!/^https?:$/.test(u.protocol)) throw new AppError('INVALID_URL', 'Only http and https links are supported.');
  const p = P.find(x => x.host.test(u.hostname));
  if (!p) throw new AppError('UNSUPPORTED', 'This site isn’t supported. Use YouTube, Instagram, TikTok or Facebook links.');
  if (!p.ok(u)) throw new AppError('UNSUPPORTED', `That ${p.name} link isn’t a video, Reel or Short link.`);
  return { platform: p.id, platformName: p.name, url: u.toString() };
}
module.exports = { detect };
