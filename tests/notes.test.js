'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { MG } = require('./helpers');

test('nota: abrir e salvar sem mudanças preserva a data; editar atualiza', () => {
  let agora = new Date(2026, 11, 1, 10);
  MG.dates.setClock(() => agora);
  const s = MG.schema.emptyState();
  MG.actions.saveNote(s, { id: 'n1', t: 'a', b: '', c: 0, tags: [], pin: false });
  const ts = s.notes[0].ts;
  agora = new Date(2026, 11, 20, 10);
  MG.actions.saveNote(s, { ...s.notes[0] });
  assert.strictEqual(s.notes[0].ts, ts);
  MG.actions.saveNote(s, { ...s.notes[0], b: 'novo' });
  assert.ok(s.notes[0].ts > ts);
  MG.dates.setClock(null);
});
