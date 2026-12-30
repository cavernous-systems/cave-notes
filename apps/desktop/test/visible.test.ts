import { describe, expect, it } from 'vitest';
import { visible } from '../src/shared/visible';

describe('text to decide about', () => {
  it('writes out what turns text round or cannot be seen', () => {
    expect(visible('a\u202Eb\u202C\u2066c\u200Bd\u0007\r')).toBe('a⟨U+202E⟩b⟨U+202C⟩⟨U+2066⟩c⟨U+200B⟩d⟨U+0007⟩⟨U+000D⟩');
    expect(visible('\u{E0041}\u3164')).toBe('⟨U+E0041⟩⟨U+3164⟩');
  });
  it('leaves ordinary text of any language, tabs and lines alone', () => {
    for (const t of ['if (a) {\n\treturn "é שלום مرحبا 日本 🎉";\n}', '']) expect(visible(t)).toBe(t);
    expect(visible('a\r\nb')).toBe('a\nb');
  });
});
