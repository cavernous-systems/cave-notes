import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES, themesFromConfig } from '../src/index';

// the themes as a plugin file (the “Presentation themes” plugin of the store) must read back as the built-in ones
describe('the presentation themes as a file', () => {
  it('read back as the built-in themes', () => {
    const file = new URL('../../../apps/desktop/test/fixtures/plugins/Presentation themes/styles/presentation-themes.yaml', import.meta.url);
    const doc = YAML.parse(readFileSync(file, 'utf8')) as { 'presentation-themes': Record<string, unknown> };
    const read = themesFromConfig(doc['presentation-themes']);
    for (const t of BUILTIN_THEMES) {
      const r = read.find((x) => x.name === t.name)!;
      expect(r, t.name).toBeTruthy();
      expect(r.layouts).toEqual(t.layouts);
      expect({ ...r, layouts: 0 }).toEqual({ ...t, layouts: 0 });
    }
  });
});
