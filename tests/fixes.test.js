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
