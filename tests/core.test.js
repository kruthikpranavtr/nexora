const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const C = require('../core.js');
const load = (n) => JSON.parse(fs.readFileSync(`${__dirname}/../data/${n}.json`));
const questions = load('questions');
const passages = load('notes').flatMap((n) => C.cut(n));

test('the question bank is complete', () => {
  assert.equal(questions.length, 90);
  for (const q of questions) { assert.equal(C.faultOf(q), ''); assert.ok(q.why && [1, 2, 3].includes(q.level)); }
});

test('the same code gives the same test, spread over the subjects', () => {
  const a = C.pickTest(questions, 30, 'NXABCDE');
  assert.deepEqual(a, C.pickTest(questions, 30, 'NXABCDE'));
  assert.notDeepEqual(a.map((q) => q.id), C.pickTest(questions, 30, 'NXABCDF').map((q) => q.id));
  assert.equal(new Set(a.map((q) => q.id)).size, 30);
  for (const s of new Set(questions.map((q) => q.subject))) assert.equal(a.filter((q) => q.subject === s).length, 5);
  for (const q of a) assert.equal(q.options[q.answer], questions.find((x) => x.id === q.id).options[0]);
  const places = [0, 0, 0, 0]; C.pickTest(questions, 90, 'x').forEach((q) => places[q.answer]++);
  assert.ok(places.every((n) => n > 10), String(places));
});

test('repeating: right goes up, wrong goes back, due questions come first', () => {
  let e = C.remember(undefined, true, 0);
  assert.deepEqual([e.box, e.due], [1, C.DAY]);
  e = C.remember(C.remember(e, true, 0), false, 5);
  assert.deepEqual([e.box, e.due, e.right, e.wrong], [0, 5, 2, 1]);
  const seen = { [questions[0].id]: { box: 1, due: 10 }, [questions[1].id]: { box: 2, due: 999 } };
  const list = C.pickPractice(questions.slice(0, 4), seen, 4, 100, C.random(1)).map((q) => q.id);
  assert.equal(list[0], questions[0].id);
  assert.equal(list[3], questions[1].id);
});

test('marking with and without minus marks', () => {
  const t = C.pickTest(questions, 10, 'a');
  const answers = t.map((q, i) => (i < 6 ? q.answer : i < 8 ? (q.answer + 1) % 4 : null));
  const r = C.markTest(t, answers, { right: 4, wrong: 1 });
  assert.deepEqual([r.right, r.wrong, r.empty, r.marks, r.max], [6, 2, 2, 22, 40]);
});

test('the tutor finds the right note, and says nothing about other things', () => {
  const ask = { 'What is overfitting?': 'Overfitting and validation', 'explain the 4 conditions of deadlock': 'Deadlock', 'difference between TCP and UDP': 'TCP and UDP', 'what is a foreign key': 'Keys and relationships', 'How does quicksort work': 'Sorting', 'What is RAG': 'Language models and RAG', 'stack vs queue': 'Stack and queue', 'list comprehension': 'Comprehensions and generators', '3NF': 'Normalisation', 'how many hosts in a subnet': 'IP addresses and subnets' };
  for (const [q, title] of Object.entries(ask)) {
    const found = C.search(passages, q);
    assert.equal(found[0]?.title, title, q);
    assert.ok(C.answerFrom(found, q).length, q);
  }
  for (const q of ['Who is the chief minister of Tamil Nadu?', 'best biryani in Coimbatore', '???']) assert.deepEqual(C.answerFrom(C.search(passages, q), q), [], q);
});

test('challenge and result codes', () => {
  const code = C.newChallenge(20);
  assert.equal(C.readChallenge(` ${code.toLowerCase()} `).code, code);
  for (const bad of ['', 'NX-20', 'NXABCDE-99', 'hello']) assert.equal(C.readChallenge(bad), null);
  const result = { challenge: code, name: 'கவின் K', right: 17, seconds: 300 };
  assert.deepEqual(C.readResult(C.resultCode(result)), result);
  const sent = C.resultCode(result);
  assert.equal(C.readResult(`x${sent}`), null);
  assert.equal(C.readResult(C.resultCode({ ...result, right: 21 })), null);
  assert.equal(C.readResult('abc'), null);
});

test('own questions as CSV', () => {
  const q = { subject: 'Maths', level: 2, text: 'What is 2, "two" or 3?\nChoose', options: ['a', 'b,c', 'd', 'e'], why: 'So' };
  const { good, bad } = C.readQuestions(`${C.writeQuestions([q])}\nMaths,1,Half a question,a,b\n`);
  assert.deepEqual(good, [q]);
  assert.deepEqual(bad, ['Row 3: Four options are needed']);
});

test('a class test in a link, and the results of the students', async () => {
  const own = { id: 'own-1', own: true, subject: 'Maths', level: 2, text: 'ஆறு x ஏழு <b>?', options: ['42', '41', '48', '36'], why: 'Because' };
  const code = await C.packTest({ title: 'Unit 1', minutes: 15, plan: 'minus', review: false, questions: [questions[3], own, questions[40]] });
  const t = await C.readTest(`https://example.com/nexora/#take-${code}`, questions);
  assert.deepEqual([t.title, t.minutes, t.plan, t.review, t.questions.length, t.questions[1].text], ['Unit 1', 15, 'minus', false, 3, own.text]);
  assert.equal((await C.readTest(code, questions)).id, t.id);
  for (const bad of ['', 'hello', code.slice(0, -8), `${code}xx!`]) assert.equal(await C.readTest(bad, questions), null, bad);
  assert.equal(await C.readTest(code, questions.slice(10)), null);

  const asked = C.orderFor(t, 'Kavin 21');
  assert.deepEqual(C.orderFor(t, 'kavin 21'), asked);
  const answers = asked.map((q) => (q.at === 0 ? q.answer : q.at === 1 ? (q.answer + 1) % 4 : null));
  const one = C.classResult({ test: t, name: 'Kavin', roll: '21', seconds: 200, asked, answers });
  const all = C.classResult({ test: t, name: 'திவ்யா', roll: '22', seconds: 300, asked, answers: asked.map((q) => q.answer) });
  const other = C.classResult({ test: { ...t, id: 'x' }, name: 'A', roll: '', seconds: 1, asked, answers });
  const { good, other: others, broken } = C.readClassResults(`[24/12, 1:20 pm] Kavin: ${one}\nhi sir\n${all} ${other} ${one.replace('NXR.W', 'NXR.X')}`, t);
  assert.deepEqual([good.length, others, broken], [2, 1, 1]);
  const table = C.classTable(t, good, { right: 4, wrong: 1 });
  assert.deepEqual(table.rows.map((r) => [r.name, r.marks]), [['திவ்யா', 12], ['Kavin', 3]]);
  assert.equal(table.mean, 7.5);
  assert.equal(table.hard.at(-1).q.id, questions[3].id);
  assert.equal(C.tableCsv([['=1+1', -1, 'a "b"']]), `"'=1+1","-1","a ""b"""`);
});

test('the study plan covers everything in time and repeats it', () => {
  const now = new Date(2026, 11, 24, 13, 0).getTime();
  const problems = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
  const make = (days, minutes, seen = {}) => C.studyPlan({ questions, seen, problems, exam: C.addDays(now, days), minutes, now });
  const plan = make(20, 45);
  assert.equal(plan.length, 20);
  const steps = plan.flatMap((d) => d.steps);
  assert.equal(steps.filter((s) => s.kind === 'learn').reduce((n, s) => n + s.count, 0), 90);
  assert.equal(steps.filter((s) => s.kind === 'code').length, 2);
  assert.ok(plan[1].steps.some((s) => s.kind === 'repeat'));
  assert.equal(plan.at(-1).steps[0].kind, 'mock');
  for (const d of plan) assert.ok(d.steps.reduce((n, s) => n + s.minutes, 0) <= 47, JSON.stringify(d));
  // what is weak comes first
  const seen = Object.fromEntries(questions.filter((q) => q.subject !== 'DBMS').slice(0, 60).map((q) => [q.id, { box: 2, right: 2, wrong: 0, due: now + 9e9 }]));
  assert.ok(['DBMS', 'Machine learning'].includes(make(5, 30, seen)[0].steps[0].subject));
  assert.deepEqual(make(0, 30), []);
  assert.ok(make(1, 15)[0].steps.length);
  assert.equal(make(400, 60).length, 60);
});
