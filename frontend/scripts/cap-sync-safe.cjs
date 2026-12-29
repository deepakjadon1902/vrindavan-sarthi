/*
 * Capacitor CLI host workaround.
 *
 * Some locked-down Windows hosts return ENOMEM from Node's os.userInfo()
 * before Capacitor begins syncing. Keep the normal lookup whenever it works;
 * provide only the terminal fields Capacitor needs when that host lookup fails.
 */
const os = require('node:os');

try {
  os.userInfo();
} catch (error) {
  if (error?.code !== 'ERR_SYSTEM_ERROR' || error?.syscall !== 'uv_os_get_passwd') {
    throw error;
  }

  os.userInfo = () => ({
    username: process.env.USERNAME || process.env.USER || 'android-build',
    uid: -1,
    gid: -1,
    shell: process.env.ComSpec || 'cmd.exe',
    homedir: process.env.USERPROFILE || process.cwd(),
  });
}

require('../node_modules/@capacitor/cli/bin/capacitor');
