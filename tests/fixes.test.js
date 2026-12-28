const test = require('node:test');
const assert = require('node:assert/strict');
const { MG, setToday, freshState, addHabit } = require('./helpers.js');
const { actions: A, gamification: G, calendar: C, storage: ST, schema: S } = MG;
const streak = (s) => G.currentStreak(G.activityDays(s), MG.dates.todayKey());

test('tarefa atrasada entra no resumo de hoje', () => {
  setToday('2026-12-27'); const s = freshState();
  A.createTask(s, { t: 'ontem', date: '2026-12-26' });
  assert.equal(C.summary(s, '2026-12-27', '2026-12-27').overdue.length, 1);
});
test('arquivar hábito mantém a sequência, inclusive após recarregar', () => {
  setToday('2026-12-27'); const s = freshState(), h = addHabit(s);
  A.toggleHabit(s, h.id, '2026-12-27'); A.archiveHabit(s, h.id);
  assert.equal(streak(s), 1);
  assert.equal(S.normalize(JSON.parse(JSON.stringify(s))).state.goals[0].archived, '2026-12-27');
});
test('editar nota não muda o dia da atividade', () => {
  setToday('2026-12-26'); const s = freshState(), n = A.newNote(); n.t = 'a'; A.saveNote(s, n);
  setToday('2026-12-27'); A.saveNote(s, { ...s.notes[0], b: 'x' });
  assert.deepEqual([...G.activityDays(s)], ['2026-12-26']);
});
test('v3 corrompido com v2 é marcado como dados antigos', () => {
  const v2 = JSON.stringify({ goals: [], e: {}, tasks: [], notes: [] });
  assert.equal(ST.load(ST.memoryAdapter({ 'mygoals-v2': v2, 'mygoals-v3': '{' })).status, 'stale');
});
test('hábito com início e fim só vale dentro do período', () => {
  setToday('2026-12-27'); const s = freshState();
  const h = addHabit(s);
  Object.assign(h, { start: '2026-12-28', end: '2026-12-30' });
  const on = (d) => C.dayItems(s, d, '2026-12-27').length;
  assert.deepEqual([on('2026-12-27'), on('2026-12-28'), on('2026-12-30'), on('2026-12-31')], [0, 1, 1, 0]);
  const r = A.createHabit(s, { name: 'x', type: 'check', start: '2026-12-10', end: '2026-12-01' });
  assert.equal(r.ok, false);
  assert.equal(S.normalize(JSON.parse(JSON.stringify(s))).state.goals[0].end, '2026-12-30');
});
test('JS-01: editar meta de hábito agendado para o futuro persiste após recarregar', () => {
  setToday('2026-12-28'); const s = freshState();
  const cr = A.createHabit(s, { name: 'Futuro', type: 'daily', target: 5, start: '2027-01-10' });
  assert.equal(cr.ok, true);
  const up = A.updateHabit(s, cr.goal.id, { target: 10 });
  assert.equal(up.ok, true);
  assert.deepEqual(cr.goal.targets, [{ from: '2027-01-10', target: 10 }]);
  const reloaded = S.normalize(JSON.parse(JSON.stringify(s))).state.goals[0];
  assert.equal(reloaded.target, 10);
  assert.deepEqual(reloaded.targets, [{ from: '2027-01-10', target: 10 }]);
});
test('JS-08: hábito arquivado para de decair em sequence(), stats() e heatmap', () => {
  setToday('2026-12-01'); const s = freshState();
  const h = addHabit(s, { name: 'Correr' });
  setToday('2026-12-28'); A.toggleHabit(s, h.id, '2026-12-28'); A.archiveHabit(s, h.id);
  const stAfter1 = MG.habits.stats(s, h, '2026-12-29');
  const stAfter14 = MG.habits.stats(s, h, '2027-01-10');
  assert.deepEqual(stAfter14, stAfter1);
  const hm1 = MG.heatmap.build(s, h, '3m', '2026-12-29');
  const hm14 = MG.heatmap.build(s, h, '3m', '2027-01-10');
  assert.equal(hm14.avail, hm1.avail);
  assert.equal(hm14.cells.find((c) => c.key === '2026-12-28').state, 'before');
});
test('JS-09: mapa de calor geral usa createdAt da nota (consistente com activityDays)', () => {
  setToday('2026-12-20'); const s = freshState();
  const n = A.newNote(); n.t = 'Criada dia 20'; A.saveNote(s, n);
  setToday('2026-12-28'); A.saveNote(s, { ...s.notes[0], b: 'Editada dia 28' });
  const counts = MG.heatmap.activityCounts(s, '2026-12-01', '2026-12-31');
  assert.deepEqual(counts, { '2026-12-20': 1 });
  assert.deepEqual([...G.activityDays(s)], ['2026-12-20']);
});
test('JS-11: validate() rejeita meta vazia, zero, negativa ou fracionária e indica o campo', () => {
  const base = { name: 'Água', type: 'daily', start: '2026-12-28' };
  for (const bad of ['', '   ', 0, -2, '0.5', 1.5, 'abc']) {
    const r = MG.habits.validate({ ...base, target: bad });
    assert.equal(r.ok, false, String(bad));
    assert.equal(r.field, 'f-target', String(bad));
  }
  assert.equal(MG.habits.validate({ ...base, name: '', target: 2 }).field, 'f-name');
  assert.equal(MG.habits.validate({ ...base, target: 2, end: '2026-12-20' }).field, 'f-end');
  assert.equal(MG.habits.validate({ ...base, target: '8' }).ok, true);
});
test('JS-24: history() desempata mesmo timestamp pelo mais recente; sampleState inclui createdAt; schema descarta end < start', () => {
  const game = S.emptyGame();
  game.ledger.push({ id: 'a1', key: 'k1', kind: 'award', src: 'task', amount: 15, label: 'Primeiro', date: '2026-12-28', at: 1000 });
  game.ledger.push({ id: 'a2', key: 'k2', kind: 'award', src: 'note', amount: 5, label: 'Segundo', date: '2026-12-28', at: 1000 });
  assert.deepEqual(G.history(game, 10).map((e) => e.id), ['a2', 'a1']);
  setToday('2026-12-28');
  const sample = A.sampleState('2026-12-28');
  assert.equal(sample.notes[0].createdAt, sample.notes[0].ts);
  const raw = freshState();
  raw.goals.push({ id: 'g1', name: 'Bad end', type: 'check', start: '2026-12-28', end: '2026-12-10' });
  assert.equal(S.normalize(raw).state.goals[0].end, undefined);
});
test('JS-01d: schema deduplica targets com mesmo from (mantendo o último) e update substitui todas as duplicatas', () => {
  const raw = freshState();
  raw.goals.push({
    id: 'g-dup', name: 'Água', type: 'daily', target: 15, unit: 'copos', start: '2026-12-01',
    targets: [
      { from: '2026-12-01', target: 10 },
      { from: '2026-12-05', target: 20 },
      { from: '2026-12-05', target: 15 }
    ]
  });
  const norm = S.normalize(raw).state;
  assert.deepEqual(norm.goals[0].targets, [
    { from: '2026-12-01', target: 10 },
    { from: '2026-12-05', target: 15 }
  ]);
  const up = MG.habits.update(norm, 'g-dup', { target: 30 }, '2026-12-05');
  assert.equal(up.ok, true);
  assert.equal(MG.habits.targetAt(up.goal, '2026-12-05'), 30);
  assert.deepEqual(up.goal.targets, [
    { from: '2026-12-01', target: 10 },
    { from: '2026-12-05', target: 30 }
  ]);

  // Também funciona se um objeto não-normalizado chegar diretamente em habits.update()
  const rawGoal = {
    id: 'g-raw', name: 'Ler', type: 'daily', target: 15, unit: 'pág', start: '2026-12-01',
    targets: [
      { from: '2026-12-01', target: 10 },
      { from: '2026-12-05', target: 20 },
      { from: '2026-12-05', target: 15 }
    ]
  };
  const s2 = freshState(); s2.goals.push(rawGoal); s2.e['g-raw'] = {};
  MG.habits.update(s2, 'g-raw', { target: 30 }, '2026-12-05');
  assert.equal(MG.habits.targetAt(rawGoal, '2026-12-05'), 30);
  assert.deepEqual(rawGoal.targets, [
    { from: '2026-12-01', target: 10 },
    { from: '2026-12-05', target: 30 }
  ]);
});
test('JS-01b: relógio atrasado compara meta contra targetAt(goal, todayKey) e não injeta entrada espúria', () => {
  const s = freshState();
  s.goals.push({
    id: 'g-clk', name: 'Correr', type: 'daily', target: 10, unit: 'km', start: '2026-01-01',
    targets: [
      { from: '2026-01-01', target: 5 },
      { from: '2026-06-01', target: 10 }
    ]
  });
  s.e['g-clk'] = {};
  // Renomear sem informar target não altera targets
  MG.habits.update(s, 'g-clk', { name: 'Correr manhã' }, '2026-03-01');
  assert.equal(s.goals[0].targets.length, 2);
  // Mudar para 8 em 2026-03-01 e depois para 10 (mesmo valor do target futuro!) deve atualizar 2026-03-01
  MG.habits.update(s, 'g-clk', { target: 8 }, '2026-03-01');
  assert.equal(MG.habits.targetAt(s.goals[0], '2026-03-01'), 8);
  MG.habits.update(s, 'g-clk', { target: 10 }, '2026-03-01');
  assert.equal(MG.habits.targetAt(s.goals[0], '2026-03-01'), 10);
  assert.deepEqual(s.goals[0].targets, [
    { from: '2026-01-01', target: 5 },
    { from: '2026-03-01', target: 10 },
    { from: '2026-06-01', target: 10 }
  ]);
});
test('JS-05b: unarchiveHabit retorna delta de XP e conquistas via withXp()', () => {
  setToday('2026-01-01');
  const s = freshState();
  const h = addHabit(s, { name: 'Disciplina' });
  for (let i = 0; i < 10; i++) {
    const k = MG.dates.addKey('2026-01-01', i);
    s.e[h.id][k] = 1;
  }
  setToday('2026-01-02');
  A.archiveHabit(s, h.id);
  setToday('2026-01-12');
  const r = A.unarchiveHabit(s, h.id);
  assert.equal(r.ok, true);
  assert.equal(s.goals[0].archived, undefined);
  assert.ok(r.delta > 0, 'esperado delta de XP > 0 ao desbloquear conquistas');
  assert.ok(r.achievements.length > 0, 'esperado conquistas desbloqueadas');
  assert.match(A.describe(r), /\+\d+ XP/);
  assert.equal(A.unarchiveHabit(s, 'inexistente').ok, false);
});
test('storage.hasSnapshot() valida JSON e schema', () => {
  assert.equal(ST.hasSnapshot(null), false);
  assert.equal(ST.hasSnapshot(ST.memoryAdapter({})), false);
  assert.equal(ST.hasSnapshot(ST.memoryAdapter({ 'mygoals-v3-snapshot': '' })), false);
  assert.equal(ST.hasSnapshot(ST.memoryAdapter({ 'mygoals-v3-snapshot': '{corrompido' })), false);
  assert.equal(ST.hasSnapshot(ST.memoryAdapter({ 'mygoals-v3-snapshot': '{"schemaVersion":99}' })), false);
  assert.equal(ST.hasSnapshot(ST.memoryAdapter({ 'mygoals-v3-snapshot': JSON.stringify(freshState()) })), true);
});
