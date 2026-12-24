// Rules of Nexora without any page: choosing questions, repeating, marking, searching notes, challenge codes.
(function (root) {
'use strict';
const DAY = 86400000;
const WAIT = [0, 1, 3, 7, 21]; // days until a question comes back, for each box

/** Random numbers that are the same for the same seed, so friends get the same test */
function random(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, next) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A question as it is shown: options in mixed order. In the data the first option is the right one. */
function prepare(question, next) {
  const options = shuffle(question.options, next);
  return { ...question, options, answer: options.indexOf(question.options[0]) };
}

/** The same number from each subject, as far as possible */
function pickTest(questions, count, seed) {
  const next = random(seed);
  const groups = shuffle([...new Set(questions.map((q) => q.subject))], next).map((s) => shuffle(questions.filter((q) => q.subject === s), next));
  const out = [];
  while (out.length < count && groups.some((g) => g.length)) for (const g of groups) if (g.length && out.length < count) out.push(g.pop());
  return shuffle(out, next).map((q) => prepare(q, next));
}

/** Practice: first what is due again, then what is new, then the rest by how long ago it was */
function pickPractice(questions, seen, count, now, next) {
  const rank = (q) => { const s = seen[q.id]; return !s ? 1 : s.due <= now ? 0 : 2; };
  const due = (q) => seen[q.id]?.due || 0;
  return shuffle(questions, next).sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? due(a) - due(b) : 0)).slice(0, count).map((q) => prepare(q, next));
}

/** A right answer moves the question one box up, a wrong one back to the first */
function remember(entry, right, now) {
  const old = entry || { box: 0, right: 0, wrong: 0 };
  const box = right ? Math.min(WAIT.length - 1, old.box + 1) : 0;
  return { box, right: old.right + (right ? 1 : 0), wrong: old.wrong + (right ? 0 : 1), due: now + WAIT[box] * DAY };
}

const dueList = (questions, seen, now) => questions.filter((q) => seen[q.id] && seen[q.id].due <= now);

/** answers[i] is the chosen option, or null */
function markTest(test, answers, plan) {
  const subjects = {};
  let right = 0, wrong = 0;
  test.forEach((q, i) => {
    const s = (subjects[q.subject] ||= { right: 0, total: 0 });
    s.total += 1;
    if (answers[i] == null) return;
    if (answers[i] === q.answer) { right += 1; s.right += 1; } else wrong += 1;
  });
  return { right, wrong, empty: test.length - right - wrong, marks: right * plan.right - wrong * plan.wrong, max: test.length * plan.right, subjects };
}

// --- SEARCH IN THE NOTES (BM25) ---
const SMALL = new Set('a an and are as at be but by can do does for from has have how i if in is it its me my not of on or please should so tell than that the their them then there these they this to was what when where which who why will with would you your about explain between difference'.split(' '));
function words(text) {
  return (text.toLowerCase().replace(/o\((.+?)\)/g, ' ').match(/[\p{L}\p{M}\p{N}+#]+/gu) || []).filter((w) => !SMALL.has(w))
    .map((w) => (w.length > 3 ? w.replace(/(?:ies)$/, 'y').replace(/([^s])s$/, '$1').replace(/(?:ing|ed)$/, (e, at) => (at > 3 ? '' : e)) : w));
}

/** Cuts long notes into parts of about 120 words, at the end of a sentence */
function cut(note, size = 120) {
  const parts = [];
  let part = [], n = 0;
  for (const sentence of sentences(note.text)) {
    part.push(sentence);
    n += sentence.split(/\s+/).length;
    if (n >= size) { parts.push(part.join(' ')); part = []; n = 0; }
  }
  if (part.length) parts.push(part.join(' '));
  return parts.map((text) => ({ id: note.id, title: note.title, subject: note.subject, text }));
}
const sentences = (text) => text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?]) (?=[\p{Lu}*\d(])/u).filter(Boolean);

function search(passages, question, count = 3) {
  const query = [...new Set(words(question))];
  if (!query.length) return [];
  const docs = passages.map((p) => { const title = words(p.title); return [...title, ...title, ...words(p.text)]; });
  const mean = docs.reduce((n, d) => n + d.length, 0) / docs.length;
  const inDocs = new Map(query.map((w) => [w, docs.filter((d) => d.includes(w)).length]));
  return passages.map((p, i) => {
    let score = 0, hits = 0;
    for (const w of query) {
      const f = docs[i].filter((x) => x === w).length;
      if (!f) continue;
      hits += 1;
      score += Math.log(1 + (docs.length - inDocs.get(w) + 0.5) / (inDocs.get(w) + 0.5)) * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * docs[i].length / mean));
    }
    return { ...p, score, share: hits / query.length };
  }).filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, count);
}

/** The sentences of the found passages that say most about the question. Empty when the notes do not cover it. */
function answerFrom(found, question) {
  if (!found.length || found[0].share < 0.5) return [];
  const query = new Set(words(question));
  const best = found.filter((p) => p.score >= found[0].score * 0.6 && p.share >= 0.5);
  const list = best.flatMap((p, source) => {
    const inTitle = words(p.title).some((w) => query.has(w));
    return sentences(p.text).map((text, at) => ({ text, source, at, hits: new Set(words(text).filter((w) => query.has(w))).size + (inTitle && at < 2 ? 0.5 : 0) }));
  }).filter((s) => s.hits > 0);
  const top = list.sort((a, b) => b.hits - a.hits || a.source - b.source || a.at - b.at).slice(0, 4);
  return top.sort((a, b) => a.source - b.source || a.at - b.at);
}

// --- CHALLENGES ---
const toCode = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromCode = (code) => new TextDecoder().decode(Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
const check = (text) => Math.floor(random(text)() * 1e6).toString(36);

const newChallenge = (count, next = Math.random) => `NX${Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(next() * 31)]).join('')}-${count}`;
function readChallenge(text) {
  const match = /^\s*(NX[A-Z2-9]{5})-(\d{1,2})\s*$/i.exec(text);
  const count = match && Number(match[2]);
  return match && [10, 20, 30].includes(count) ? { code: `${match[1].toUpperCase()}-${count}`, count } : null;
}
/** A result that can be sent to a friend. The check finds typing mistakes; it does not stop cheating. */
function resultCode({ challenge, name, right, seconds }) {
  const text = JSON.stringify([challenge, name.slice(0, 30), right, seconds]);
  return `${toCode(text)}.${check(text)}`;
}
function readResult(code) {
  try {
    const [body, sum] = code.trim().split('.');
    const text = fromCode(body);
    const [challenge, name, right, seconds] = JSON.parse(text);
    const info = readChallenge(challenge);
    if (check(text) !== sum || !info || typeof name !== 'string' || !name.trim() || !Number.isInteger(right) || right < 0 || right > info.count || !(seconds >= 0)) return null;
    return { challenge: info.code, name: name.slice(0, 30), right, seconds: Math.round(seconds) };
  } catch (_e) {
    return null;
  }
}

// --- OWN QUESTIONS ---
function splitCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell); rows.push([]); cell = ''; } else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

/** Returns the fault of a question, or '' */
function faultOf(q) {
  if (!q.subject) return 'The subject is missing';
  if (!q.text) return 'The question is missing';
  if (q.options.length !== 4 || q.options.some((o) => !o)) return 'Four options are needed';
  if (new Set(q.options).size !== 4) return 'Two options are the same';
  return '';
}

/** CSV: subject, level, question, right answer, three wrong answers, explanation */
function readQuestions(text) {
  const good = [], bad = [];
  splitCsv(text.replace(/^\ufeff/, '')).forEach((r, i) => {
    if (i === 0 && /^subject$/i.test(r[0])) return;
    const q = { subject: r[0] || '', level: Math.min(3, Math.max(1, Number(r[1]) || 1)), text: r[2] || '', options: r.slice(3, 7), why: r[7] || '' };
    const fault = faultOf(q);
    if (fault) bad.push(`Row ${i + 1}: ${fault}`); else good.push(q);
  });
  return { good, bad };
}
function writeQuestions(list) {
  const cell = (v) => `"${String(v).replaceAll('"', '""')}"`;
  return [['subject', 'level', 'question', 'right answer', 'wrong 1', 'wrong 2', 'wrong 3', 'explanation'], ...list.map((q) => [q.subject, q.level, q.text, ...q.options, q.why])].map((r) => r.map(cell).join(',')).join('\n');
}

// --- CLASS TESTS ---
// A teacher's test travels inside its link: built-in questions by id, own questions in full. There is no server.
const MARKS = ['plain', 'minus'];
async function squeeze(bytes, Kind, way) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new Kind(way))).arrayBuffer());
}
const toBase = (bytes) => { let t = ''; for (const b of bytes) t += String.fromCharCode(b); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromBase = (code) => Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** { title, minutes, plan, review, questions } becomes the code in the link */
async function packTest(test) {
  const items = test.questions.map((q) => (q.own ? [q.subject, q.level, q.text, ...q.options, q.why || ''] : q.id));
  const text = JSON.stringify([test.title, test.minutes, MARKS.indexOf(test.plan), test.review ? 1 : 0, items]);
  return toBase(await squeeze(new TextEncoder().encode(text), CompressionStream, 'deflate-raw'));
}

/** Reads the code, or a whole link with it. Null when something is missing or wrong. */
async function readTest(code, bank) {
  try {
    const body = /(?:^|#take-)([\w-]{10,})\s*$/.exec(code.trim())[1];
    const text = new TextDecoder().decode(await squeeze(fromBase(body), DecompressionStream, 'deflate-raw'));
    const [title, minutes, plan, review, items] = JSON.parse(text);
    if (typeof title !== 'string' || !title.trim() || !Number.isInteger(minutes) || minutes < 1 || minutes > 300 || !MARKS[plan] || !items.length || items.length > 100) return null;
    const questions = items.map((x, i) => (typeof x === 'string' ? bank.find((q) => q.id === x) : { id: `class-${i}`, own: true, subject: String(x[0]), level: [1, 2, 3].includes(x[1]) ? x[1] : 1, text: String(x[2]), options: x.slice(3, 7).map(String), why: String(x[7] || '') }));
    if (questions.some((q) => !q || faultOf(q))) return null;
    return { id: check(text) + check(`${text}#`), title: title.slice(0, 80), minutes, plan: MARKS[plan], review: review === 1, questions };
  } catch (_e) {
    return null;
  }
}

/** Every student gets another order of questions and options, but always the same one */
function orderFor(test, student) {
  const next = random(`${test.id}|${student.toLowerCase()}`);
  return shuffle(test.questions.map((q, at) => ({ ...q, at })), next).map((q) => prepare(q, next));
}

/** What the student sends back: for each question 0 for the right option, 1 to 3 for a wrong one, - for none */
function classResult({ test, name, roll, seconds, asked, answers }) {
  const line = Array(test.questions.length).fill('-');
  asked.forEach((q, i) => { if (answers[i] != null) line[q.at] = String(test.questions[q.at].options.indexOf(q.options[answers[i]])); });
  const text = JSON.stringify([test.id, name.slice(0, 40), roll.slice(0, 20), seconds, line.join('')]);
  return `NXR.${toCode(text)}.${check(text)}`;
}

/** Finds all results for this test in pasted text, for example in a copied chat */
function readClassResults(text, test) {
  const good = [];
  let other = 0, broken = 0;
  for (const [, body, sum] of text.matchAll(/NXR\.([\w-]+)\.(\w+)/g)) {
    try {
      const plain = fromCode(body);
      const [id, name, roll, seconds, line] = JSON.parse(plain);
      if (check(plain) !== sum) throw new Error();
      if (id !== test.id) { other += 1; continue; }
      if (typeof name !== 'string' || typeof roll !== 'string' || !(seconds >= 0) || !/^[0-3-]+$/.test(line) || line.length !== test.questions.length) throw new Error();
      good.push({ name, roll, seconds: Math.round(seconds), line });
    } catch (_e) { broken += 1; }
  }
  return { good, other, broken };
}

/** The table of the class, best first, and how many got each question right */
function classTable(test, results, plan) {
  const rows = results.map((r) => {
    const right = [...r.line].filter((c) => c === '0').length;
    const empty = [...r.line].filter((c) => c === '-').length;
    const wrong = r.line.length - right - empty;
    return { ...r, right, wrong, empty, marks: right * plan.right - wrong * plan.wrong };
  }).sort((a, b) => b.marks - a.marks || a.seconds - b.seconds);
  const hard = test.questions.map((q, i) => ({ q, right: results.filter((r) => r.line[i] === '0').length })).sort((a, b) => a.right - b.right);
  return { rows, hard, max: test.questions.length * plan.right, mean: rows.length ? rows.reduce((n, r) => n + r.marks, 0) / rows.length : 0 };
}
const csvCell = (v) => { const t = String(v); return `"${(/^[=+\-@\t]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t) ? `'${t}` : t).replaceAll('"', '""')}"`; };
const tableCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n');

// --- STUDY PLAN ---
const startOf = (time) => new Date(time).setHours(0, 0, 0, 0);
const addDays = (time, n) => { const d = new Date(startOf(time)); d.setDate(d.getDate() + n); return d.getTime(); };
const daysTo = (from, to) => Math.round((startOf(to) - startOf(from)) / DAY);
const PER_QUESTION = 1.5; // minutes

/**
 * What to do on each day until the exam. It looks at what is due, what is weak and what is new,
 * and thinks ahead: a question learned on Monday is planned again for Tuesday and Friday.
 */
function studyPlan({ questions, seen, problems, exam, minutes, now }) {
  const days = Math.min(60, daysTo(now, exam));
  if (days < 1 || !questions.length) return [];
  const state = structuredClone(seen);
  const open = [...problems];
  const fresh = {};
  for (const q of questions) if (!state[q.id]) (fresh[q.subject] ||= []).push(q);
  const known = (s) => { const list = questions.filter((q) => q.subject === s); return list.filter((q) => state[q.id]?.box > 0).length / list.length; };
  const subjectsOf = [...new Set(questions.map((q) => q.subject))];
  const out = [];
  let turn = '';
  for (let day = 0; day < days; day++) {
    const from = day ? addDays(now, day) : now;
    const until = addDays(now, day + 1) - 1;
    const steps = [];
    let left = minutes;
    const learn = (q) => { state[q.id] = remember(state[q.id], true, from); };
    const testSize = [30, 20, 10].find((n) => n <= Math.min(left * 0.9, questions.length)) || 0;
    if (testSize && (day === days - 1 || day % 5 === 4)) { steps.push({ kind: 'mock', count: testSize, minutes: testSize }); left -= testSize; }
    const due = questions.filter((q) => state[q.id] && state[q.id].due <= until).sort((a, b) => state[a.id].due - state[b.id].due).slice(0, Math.floor(left * (steps.length ? 1 : 0.6) / PER_QUESTION));
    if (due.length) { due.forEach(learn); const m = Math.ceil(due.length * PER_QUESTION); steps.push({ kind: 'repeat', count: due.length, minutes: m }); left -= m; }
    if (open.length && left >= 30 && day % 2 === 1) { const p = open.shift(); steps.push({ kind: 'code', id: p.id, title: p.title, count: 1, minutes: 20 }); left -= 20; }
    const last = day === days - 1 && days > 1; // nothing new on the day before the exam
    for (let k = 0; k < 2 && !last; k++) {
      const count = Math.min(10, Math.floor(left / PER_QUESTION));
      if (count < 3) break;
      const subject = subjectsOf.filter((s) => fresh[s]?.length && s !== turn).sort((a, b) => known(a) - known(b))[0] || (fresh[turn]?.length ? turn : '');
      if (!subject) break;
      const list = fresh[subject].splice(0, count);
      list.forEach(learn);
      turn = subject;
      const m = Math.ceil(list.length * PER_QUESTION);
      steps.push({ kind: 'learn', subject, count: list.length, minutes: m });
      left -= m;
    }
    if (!steps.length) steps.push({ kind: 'free', count: Math.max(5, Math.min(10, Math.floor(minutes / PER_QUESTION))), minutes: Math.min(15, minutes) });
    out.push({ date: startOf(from), steps });
  }
  return out;
}

const api = { DAY, WAIT, random, shuffle, prepare, pickTest, pickPractice, remember, dueList, markTest, words, cut, search, answerFrom, newChallenge, readChallenge, resultCode, readResult, faultOf, readQuestions, writeQuestions, packTest, readTest, orderFor, classResult, readClassResults, classTable, tableCsv, studyPlan, daysTo, addDays };
if (typeof module !== 'undefined') module.exports = api;
else root.Core = api;
})(this);
