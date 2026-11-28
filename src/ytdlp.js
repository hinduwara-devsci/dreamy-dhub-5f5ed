// Media engine: wraps yt-dlp (+ ffmpeg for merging/MP3). Arguments are passed as an array – never via a shell.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { AppError } = require('./errors');
const BIN = process.env.YTDLP_PATH || 'yt-dlp';

function probe(bin, arg) {
  const r = spawnSync(bin, [arg], { encoding: 'utf8' });
  return !r.error && r.status === 0 ? String(r.stdout).split('\n')[0] : null;
}
const tools = { ytdlp: probe(BIN, '--version'), ffmpeg: probe('ffmpeg', '-version') };

const ERR = [
  [/private|members[- ]only|login required|sign in|log in|cookies|age[- ]restricted|confirm your age/i, 'PRIVATE', 'This video is private, restricted, or needs a login, so it can’t be downloaded.'],
  [/unavailable|removed|deleted|does not exist|not found|404|no longer|been terminated/i, 'UNAVAILABLE', 'This video was deleted or is no longer available.'],
  [/not available in your country|geo/i, 'GEO', 'This video is blocked in your region.'],
  [/unsupported url/i, 'UNSUPPORTED', 'This link isn’t supported.'],
  [/requested format is not available/i, 'FORMAT', 'That quality isn’t available for this video. Pick another one.'],
  [/ffmpeg/i, 'NO_FFMPEG', 'ffmpeg is required for this option. See the README.']
];
function mapError(stderr) {
  const s = String(stderr).slice(-2000);
  for (const [re, code, msg] of ERR) if (re.test(s)) return new AppError(code, msg, code === 'UNAVAILABLE' ? 404 : 422);
  return new AppError('FAILED', 'The platform didn’t return this video. It may have changed; try updating yt-dlp.', 502);
}

function run(args, { onLine, timeout } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(BIN, args, { windowsHide: true });
    let out = '', err = '', buf = '';
    const t = timeout && setTimeout(() => { p.kill('SIGKILL'); reject(new AppError('TIMEOUT', 'The platform took too long to respond.', 504)); }, timeout);
    p.stdout.on('data', d => {
      if (!onLine) return void (out += d);
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
    });
    p.stderr.on('data', d => (err += d));
    p.on('error', () => { clearTimeout(t); reject(new AppError('NO_YTDLP', 'yt-dlp isn’t installed or isn’t on your PATH. See the README.', 500)); });
    p.on('close', c => { clearTimeout(t); c === 0 ? resolve(out) : reject(mapError(err)); });
  });
}

async function getInfo(url) {
  const out = await run(['-J', '--no-playlist', '--no-warnings', '--', url], { timeout: 60000 });
  let d; try { d = JSON.parse(out); } catch { throw new AppError('PARSE', 'Couldn’t read this video’s details.', 502); }
  if (d.is_live) throw new AppError('LIVE', 'Live streams can’t be downloaded.');
  const fm = d.formats || [];
  const audioSize = Math.max(0, ...fm.filter(f => f.vcodec === 'none' && f.acodec !== 'none').map(f => f.filesize || f.filesize_approx || 0));
  const byH = new Map();
  for (const f of fm.filter(f => f.vcodec && f.vcodec !== 'none' && f.height)) {
    const s = f.filesize || f.filesize_approx || 0;
    byH.set(f.height, Math.max(s, byH.get(f.height) || 0));
  }
  let video = [...byH].sort((a, b) => b[0] - a[0]).map(([h, s]) => ({ id: String(h), label: h + 'p', size: s ? s + audioSize : null }));
  if (!video.length && fm.some(f => f.vcodec !== 'none')) video = [{ id: 'best', label: 'Best available', size: d.filesize || d.filesize_approx || null }];
  const hasAudio = fm.some(f => f.acodec && f.acodec !== 'none');
  return {
    id: d.id, title: d.title || 'Untitled', uploader: d.uploader || d.channel || '', duration: d.duration || null,
    thumbnail: d.thumbnail || (d.thumbnails || []).slice(-1)[0]?.url || null,
    video, audio: hasAudio ? { label: tools.ffmpeg ? 'MP3' : 'Best audio (M4A/WebM)' } : null,
    ffmpeg: !!tools.ffmpeg
  };
}

function download(job, dir, onProgress) {
  const { id, url, mode, quality } = job;
  const q = /^\d{3,4}$/.test(quality) ? quality : null;
  const args = ['--no-playlist', '--no-warnings', '--no-simulate', '--progress', '--newline',
    '--progress-template', 'DL|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s',
    '--print', 'after_move:FP|%(filepath)s', '-o', path.join(dir, id + '.%(ext)s')];
  let streams = 1;
  if (mode === 'audio') args.push(...(tools.ffmpeg ? ['-x', '--audio-format', 'mp3', '--audio-quality', '0'] : ['-f', 'ba[ext=m4a]/ba']));
  else if (tools.ffmpeg) { streams = 2; args.push('-f', q ? `bv*[height<=${q}]+ba/b[height<=${q}]/b` : 'bv*+ba/b', '--merge-output-format', 'mp4'); }
  else args.push('-f', q ? `b[height<=${q}]/b` : 'b');
  args.push('--', url);

  let fp = null, stage = 0, last = 0;
  const num = v => (v === 'NA' || v === 'None' || v === '' ? NaN : Number(v));
  return run(args, { onLine: line => {
    if (line.startsWith('FP|')) fp = line.slice(3);
    else if (line.startsWith('DL|')) {
      const [, dl, tot, est, spd, eta] = line.split('|');
      const done = num(dl), total = num(tot) || num(est);
      if (done < last) stage = Math.min(stage + 1, streams - 1);
      last = done;
      if (!total) return;
      onProgress({ overall: ((stage + Math.min(done / total, 1)) / streams) * 100, speed: num(spd) || null, eta: num(eta) || null });
    }
  } }).then(() => {
    if (!fp || !fs.existsSync(fp)) fp = fs.readdirSync(dir).filter(f => f.startsWith(id + '.')).map(f => path.join(dir, f))[0];
    if (!fp) throw new AppError('FAILED', 'Download finished but the file wasn’t found.', 500);
    return fp;
  });
}
module.exports = { tools, getInfo, download };
