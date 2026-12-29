/*
 * Reproducible Capacitor sync for hosts where the CLI's os.userInfo lookup
 * fails with uv_os_get_passwd/ENOMEM. It runs the existing narrow workaround
 * and verifies the generated native configuration, plugin modules and copied
 * Android assets before returning success.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const androidRoot = path.join(root, 'android');
const distRoot = path.join(root, 'dist-android');
const copiedRoot = path.join(androidRoot, 'app', 'src', 'main', 'assets', 'public');

const fail = (message) => {
  console.error(`[cap-sync-verified] ${message}`);
  process.exitCode = 1;
};

const sha256 = (filePath) => crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
const read = (filePath) => fs.readFileSync(filePath, 'utf8');
const requireFile = (filePath) => {
  if (!fs.existsSync(filePath)) throw new Error(`Missing generated file: ${path.relative(root, filePath)}`);
  return filePath;
};

const result = spawnSync(process.execPath, [path.join(__dirname, 'cap-sync-safe.cjs'), 'sync', 'android'], {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);

try {
  const marker = requireFile(path.join(copiedRoot, 'vrs-android-build-mode.txt'));
  if (read(marker).trim() !== 'vrs-android-production-api-v2') throw new Error('Android build marker is stale or incorrect');

  const distIndex = requireFile(path.join(distRoot, 'index.html'));
  const copiedIndex = requireFile(path.join(copiedRoot, 'index.html'));
  if (sha256(distIndex) !== sha256(copiedIndex)) throw new Error('Copied Android index.html does not match dist-android');

  const capacitorConfig = JSON.parse(read(requireFile(path.join(androidRoot, 'app', 'src', 'main', 'assets', 'capacitor.config.json'))));
  if (capacitorConfig.appId !== 'com.vrindavansarthi.app' || capacitorConfig.webDir !== 'dist-android') {
    throw new Error('Generated Capacitor config has an unexpected appId or webDir');
  }

  const settings = read(requireFile(path.join(androidRoot, 'capacitor.settings.gradle')));
  const requiredModules = [
    ':aparajita-capacitor-secure-storage',
    ':capacitor-app',
    ':capacitor-browser',
    ':capacitor-push-notifications',
  ];
  const missingModules = requiredModules.filter((moduleName) => !settings.includes(`include '${moduleName}'`));
  if (missingModules.length) throw new Error(`Native plugin modules missing after sync: ${missingModules.join(', ')}`);

  console.log(JSON.stringify({
    ok: true,
    workflow: 'cap-sync-safe + post-sync verification',
    appId: capacitorConfig.appId,
    webDir: capacitorConfig.webDir,
    marker: read(marker).trim(),
    copiedIndexSha256: sha256(copiedIndex),
    verifiedPlugins: requiredModules,
  }, null, 2));
} catch (error) {
  fail(error.message || String(error));
}
