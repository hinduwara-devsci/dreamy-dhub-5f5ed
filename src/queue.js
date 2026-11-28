const EventEmitter = require('events'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const yt = require('./ytdlp'), log = require('./logger');

class JobQueue extends EventEmitter {
  constructor({ dir, concurrency = 2 }) {
    super(); Object.assign(this, { dir, max: concurrency, jobs: new Map(), pending: [], running: 0 });
    this.file = path.join(__dirname, '..', 'data', 'history.json');
    try {
      for (const j of JSON.parse(fs.readFileSync(this.file, 'utf8'))) {
        if (j.status === 'completed' && !fs.existsSync(path.join(dir, j.fileName))) j.missing = true;
        this.jobs.set(j.id, j);
      }
    } catch { /* first run */ }
  }
  save() {
    const done = [...this.jobs.values()].filter(j => ['completed', 'failed'].includes(j.status));
    fs.writeFile(this.file, JSON.stringify(done, null, 1), e => e && log.error('history save failed:', e.message));
  }
  list() { return [...this.jobs.values()].sort((a, b) => b.createdAt - a.createdAt); }
  set(job, patch) { Object.assign(job, patch); this.emit('update', job); }
  add(d) {
    const job = { ...d, id: crypto.randomUUID(), status: 'queued', progress: 0, createdAt: Date.now() };
    this.jobs.set(job.id, job); this.pending.push(job); this.emit('update', job); this.next(); return job;
  }
  next() {
    while (this.running < this.max && this.pending.length) {
      const job = this.pending.shift(); this.running++;
      this.exec(job).finally(() => { this.running--; this.next(); });
    }
  }
  async exec(job) {
    this.set(job, { status: 'downloading' });
    log.info('start', job.platform, job.mode, job.quality, job.url);
    try {
      const fp = await yt.download(job, this.dir, p => this.set(job, { progress: Math.min(99, p.overall), speed: p.speed, eta: p.eta }));
      const fileName = path.basename(fp);
      this.set(job, { status: 'completed', progress: 100, fileName, size: fs.statSync(fp).size, speed: null, eta: null,
        downloadUrl: '/files/' + encodeURIComponent(fileName), finishedAt: Date.now() });
      log.info('done', fileName);
    } catch (e) {
      log.error('failed', job.url, e.message);
      this.set(job, { status: 'failed', error: e.message, speed: null, eta: null });
    }
    this.save();
  }
  remove(id) {
    const j = this.jobs.get(id);
    if (!j || ['queued', 'downloading'].includes(j.status)) return false;
    if (j.fileName) fs.rm(path.join(this.dir, j.fileName), { force: true }, () => {});
    this.jobs.delete(id); this.save(); this.emit('remove', id); return true;
  }
  niceName(fileName) {
    const j = [...this.jobs.values()].find(x => x.fileName === fileName);
    return j ? `${j.title.replace(/[\\/:*?"<>|\r\n]+/g, '').trim().slice(0, 80) || 'video'}${path.extname(fileName)}` : fileName;
  }
}
module.exports = { JobQueue };
