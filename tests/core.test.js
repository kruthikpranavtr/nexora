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
