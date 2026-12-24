# Nexora

**Live site:** https://kruthikpranavtr.github.io/nexora/

A learning site for computer science students: quizzes, timed mock tests, Python coding problems and a tutor. It runs completely in the browser, without a server or an account.

- **Practice:** 90 questions in Python, data structures, DBMS, networks, operating systems and machine learning, each with an explanation. Wrong questions come back soon, right ones after 1, 3, 7 and 21 days.
- **Mock test:** 10, 20 or 30 questions against the clock, with or without minus marks, and a result for each subject. A test survives a reload.
- **Code:** 12 problems. Python runs in the page (Pyodide, in a worker) and is checked with tests. Endless loops are stopped.
- **Tutor (RAG):** finds the best passages in the notes with BM25 and answers from them, with the source. Add your own notes. With your own Gemini key it becomes an agent: it searches the notes itself, looks at your progress when you ask what to study, and offers a quiz.
- **Plan:** give the day of the exam and your time for each day. Weak subjects come first, and every question is planned again before you forget it. The plan is made again each day.
- **Class:** a teacher chooses questions and sends a link. Students send back a result code, and the teacher gets a table of marks, a CSV file and the hardest questions. The test travels inside the link, so there is no server.
- **Scores:** a challenge code gives friends the same test. Result codes make a leaderboard without a server.
- **Questions:** add questions one by one or as CSV.

## Run it

```bash
python -m http.server 8000     # then open http://localhost:8000
node --test tests/core.test.js
python tests/browser_flows.py  # needs playwright and Chrome
```

## Change the content

Edit `tools/questions.txt`, `tools/notes.txt` or `tools/problems.py` and run `python tools/build_data.py`. It checks every question and runs the model solution of every problem.

| File | What it does |
| --- | --- |
| `core.js` | rules: choosing questions, repeating, marks, search in the notes, class tests, study plan, codes |
| `app.js` | the pages |
| `runner.js`, `python/` | runs Python (Pyodide, MPL-2.0) |
| `data/` | questions, notes and problems |

What you do is saved only in your browser. The answers can be read from a class link and a result code can be faked by someone with enough skill, so use both for practice, not for marks that count.
