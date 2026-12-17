import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countWords, parseRichInline, parseRichInstruction } from './text.js';

describe('Rich instruction parsing & word count', () => {
  it('parses inline bold and copyable tokens together', () => {
    assert.deepEqual(parseRichInline('Klik **Tambah Tugas** lalu ketik `Demo`.'), [
      { type: 'text', value: 'Klik ' },
      { type: 'bold', value: 'Tambah Tugas' },
      { type: 'text', value: ' lalu ketik ' },
      { type: 'copy', value: 'Demo' },
      { type: 'text', value: '.' },
    ]);
  });

  it('parses paragraphs, unordered bullets, and numbered bullets', () => {
    const blocks = parseRichInstruction(
      'Buka **Dashboard**:\n- Klik menu `Proyek`\n1. Tekan **Simpan**\n\nSelesai.',
    );
    assert.equal(blocks.length, 4);
    assert.equal(blocks[0].kind, 'paragraph');
    assert.equal(blocks[1].kind, 'bullet');
    assert.equal(blocks[1].marker, undefined);
    assert.deepEqual(blocks[1].tokens, [
      { type: 'text', value: 'Klik menu ' },
      { type: 'copy', value: 'Proyek' },
    ]);
    assert.equal(blocks[2].kind, 'bullet');
    assert.equal(blocks[2].marker, '1.');
    assert.deepEqual(blocks[2].tokens, [
      { type: 'text', value: 'Tekan ' },
      { type: 'bold', value: 'Simpan' },
    ]);
    assert.equal(blocks[3].kind, 'paragraph');
  });

  it('counts words cleanly without markdown or bullet markers', () => {
    assert.equal(countWords(''), 0);
    assert.equal(countWords('  - Klik **Masuk** dengan `demo@test.com` \n 1. Buka beranda'), 6);
  });
});
