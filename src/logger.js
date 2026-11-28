const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'logs');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'app.log');
const w = (lvl, ...a) => {
  const line = `${new Date().toISOString()} [${lvl}] ${a.join(' ')}`;
  (lvl === 'ERROR' ? console.error : console.log)(line);
  fs.appendFile(file, line + '\n', () => {});
};
module.exports = { info: (...a) => w('INFO', ...a), warn: (...a) => w('WARN', ...a), error: (...a) => w('ERROR', ...a) };
