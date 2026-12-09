// Windows only lets administrators create folder links. Capacitor's iOS sync needs one, so on Windows
// this swaps it for a "junction", which needs no special rights. On a Mac this file does nothing.
if (process.platform === 'win32') {
  const fs = require('fs');
  const path = require('path');
  const fix = (target, link, type) => (type === 'dir' ? [path.resolve(path.dirname(link), target), 'junction'] : [target, type]);
  const { symlink, symlinkSync } = fs;
  fs.symlink = (target, link, type, cb) => { if (typeof type === 'function') { cb = type; type = undefined; } const [t, k] = fix(target, link, type); return symlink.call(fs, t, link, k, cb); };
  fs.symlinkSync = (target, link, type) => { const [t, k] = fix(target, link, type); return symlinkSync.call(fs, t, link, k); };
  const p = fs.promises.symlink;
  fs.promises.symlink = (target, link, type) => { const [t, k] = fix(target, link, type); return p.call(fs.promises, t, link, k); };
}
