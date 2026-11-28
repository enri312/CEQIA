import { once } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function discardBrowserProfile(browser, artifacts) {
  try {
    if (browser.pid && browser.exitCode === null && browser.signalCode === null) {
      const closed = once(browser, 'close', { signal: AbortSignal.timeout(5000) });
      browser.kill();
      await closed;
    }
    const directory = await fs.realpath(artifacts);
    if (path.relative(path.resolve(artifacts), directory)) throw Error('Ruta de prueba redirigida');
    const profile = path.join(directory, 'profile');
    const stat = await fs.lstat(profile);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('Perfil de prueba inesperado');
    await fs.rm(profile, { recursive: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`Perfil temporal conservado en ${artifacts}: ${error.message}`);
  }
}
