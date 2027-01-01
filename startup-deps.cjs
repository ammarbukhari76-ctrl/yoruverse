'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');

// Do not run npm again if the declared direct dependencies are installed.
function missingDependencies(dir) {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(dir, 'package.json'), 'utf8')
  );

  return Object.keys(manifest.dependencies || {}).filter(name => {
    let current = dir;

    while (true) {
      const packagePath = path.join(
        current, 'node_modules', name, 'package.json'
      );

      if (fs.existsSync(packagePath)) return false;

      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }

    return true;
  });
}
function npmInstallCommand(dir, platform = process.platform, env = process.env) {
  const clean = !fs.existsSync(path.join(dir, 'node_modules')) &&
    fs.existsSync(path.join(dir, 'package-lock.json'));
  const args = [clean ? 'ci' : 'install', '--prefer-offline', '--no-audit', '--no-fund',
    '--progress=false', '--fetch-retries=1', '--fetch-timeout=30000',
    '--fetch-retry-mintimeout=1000', '--fetch-retry-maxtimeout=5000'];
  return platform === 'win32'
    ? { command: env.ComSpec || 'cmd.exe', args: ['/d', '/c', 'npm.cmd', ...args] }
    : { command: 'npm', args };
}

async function ensureDependencies(dir, {log = console.log, onChild = () => {}, spawnChild = spawn, logStream = null} = {}) {
  const missing = missingDependencies(dir);
  if (!missing.length) {
    log('Dependencies ready: ' + path.basename(dir) + ' (using existing installation).');
    return false;
  }
  log('Installing dependencies for ' + path.basename(dir) + ' (' + missing.length + ' missing). First-time downloads can take a while.');
  const started = Date.now();
  const {command, args} = npmInstallCommand(dir);
  await new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnChild(command, args, {cwd: dir, stdio: logStream ? ['inherit','pipe','pipe'] : 'inherit', windowsHide: true});
      if (logStream) for (const stream of [child.stdout, child.stderr]) {
        stream.pipe(process.stdout, {end: false});
        stream.pipe(logStream, {end: false});
      }
      onChild(child);
    } catch (err) { reject(err); return; }
    const heartbeat = setInterval(() => {
      log('Still installing ' + path.basename(dir) + ' (' + Math.floor((Date.now() - started) / 1000) + 's elapsed)...');
    }, 10000);
    let finished = false;
    function finish(err) {
      if (finished) return;
      finished = true;
      clearInterval(heartbeat);
      onChild(null);
      if (err) reject(err); else resolve();
    }
    child.once('error', finish);
    child.once('close', (code, signal) => finish(code === 0 ? null :
      new Error('npm exited with ' + (signal || 'code ' + code) + ' in ' + path.basename(dir))));
  });
  const remaining = missingDependencies(dir);
  if (remaining.length) throw Error('npm completed but dependencies are missing: ' + remaining.join(', '));
  log('Dependencies installed: ' + path.basename(dir) + '.');
  return true;
}
module.exports = {missingDependencies, npmInstallCommand, ensureDependencies};
