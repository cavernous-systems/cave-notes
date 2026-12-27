/** The plugin store as the desktop's main process reads it (see packages/service/src/pluginStore.ts). */
import { createHash } from 'node:crypto';
import { PluginStore as Store } from '@cave-notes/service/pluginStore';
import { readPluginBytes } from './pluginSource';

export { readEntry, STORE_URL } from '@cave-notes/service/pluginStore';

export class PluginStore extends Store {
  constructor(d: Omit<ConstructorParameters<typeof Store>[0], 'sha256' | 'unpack'>) {
    super({ ...d, sha256: (b) => createHash('sha256').update(b).digest('hex'), unpack: readPluginBytes });
  }
}
