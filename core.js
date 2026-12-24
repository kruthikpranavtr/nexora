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

const api = { DAY, WAIT, random, shuffle, prepare, pickTest, pickPractice, remember, dueList, markTest, words, cut, search, answerFrom, newChallenge, readChallenge, resultCode, readResult, faultOf, readQuestions, writeQuestions };
if (typeof module !== 'undefined') module.exports = api;
else root.Core = api;
})(this);
