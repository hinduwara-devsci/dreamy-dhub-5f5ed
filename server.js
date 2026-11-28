const express = require('express'), http = require('http'), path = require('path'), os = require('os'), fs = require('fs');
const { Server } = require('socket.io');
const log = require('./src/logger'), yt = require('./src/ytdlp');
const { detect } = require('./src/platforms'), { JobQueue } = require('./src/queue'), { AppError } = require('./src/errors');

const PORT = +process.env.PORT || 3001;
const DL = path.join(__dirname, 'downloads');
fs.mkdirSync(DL, { recursive: true });

const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
const corsOrigin = (origin, cb) => { if (!origin || !allowedOrigins.length || allowedOrigins.includes(origin)) return cb(null, true); cb(new Error('Origin not allowed by CORS')); };
const app = express(), server = http.createServer(app), io = new Server(server, { cors: { origin: corsOrigin, methods: ['GET', 'POST', 'DELETE'] } });
const queue = new JobQueue({ dir: DL, concurrency: 2 });
queue.on('update', j => io.emit('job:update', j));
queue.on('remove', id => io.emit('job:remove', id));
io.on('connection', s => s.emit('jobs', queue.list()));

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!origin || !allowedOrigins.length || allowedOrigins.includes(origin)) {
    if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  } else if (req.method === 'OPTIONS') return res.sendStatus(403);
  next();
});
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));
const h = fn => (req, res) => fn(req, res).catch(e => {
  if (!(e instanceof AppError)) { log.error(req.method, req.path, e.stack || e); e = new AppError('INTERNAL', 'Something went wrong on the server.', 500); }
  res.status(e.status).json({ error: e.message, code: e.code });
});
const need = () => {
  if (!yt.tools.ytdlp) throw new AppError('NO_YTDLP', 'yt-dlp isn’t installed or isn’t on your PATH. See the README.', 500);
};

app.get('/api/status', (req, res) => res.json({ ...yt.tools, queue: queue.list().length }));

app.post('/api/info', h(async (req, res) => {
  const d = detect(req.body.url);
  need();
  log.info('info', d.platform, d.url);
  res.json({ ...(await yt.getInfo(d.url)), platform: d.platform, platformName: d.platformName, url: d.url });
}));

app.post('/api/download', h(async (req, res) => {
  const { url, mode, quality, title, thumbnail } = req.body;
  const d = detect(url);
  need();
  if (!['video', 'audio'].includes(mode)) throw new AppError('BAD_REQUEST', 'Choose video or audio.');
  const job = queue.add({
    url: d.url, platform: d.platform, mode, quality: String(quality || 'best').slice(0, 8),
    title: String(title || 'Untitled').slice(0, 200), thumbnail: /^https:\/\//.test(thumbnail || '') ? thumbnail : null
  });
  res.status(202).json(job);
}));

app.get('/api/jobs', h(async (req, res) => res.json(queue.list())));
app.delete('/api/jobs/:id', h(async (req, res) => {
  if (!queue.remove(req.params.id)) throw new AppError('NOT_FOUND', 'That item can’t be removed right now.', 404);
  res.json({ ok: true });
}));

app.get('/files/:name', (req, res) => {
  const name = path.basename(req.params.name), f = path.join(DL, name);
  if (!fs.existsSync(f)) return res.status(404).send('This file was deleted from the server.');
  res.download(f, queue.niceName(name));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  ✨ Dreamy DHub is running\n');
  console.log(`  This computer:  http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`  Wi-Fi / LAN:    http://${i.address}:${PORT}`);
  console.log(`\n  yt-dlp: ${yt.tools.ytdlp || 'NOT FOUND'}   ffmpeg: ${yt.tools.ffmpeg ? 'found' : 'not found (MP3 and 1080p+ merging disabled)'}\n`);
  log.info('listening on', PORT);
});
