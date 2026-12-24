# Nexora

A learning site for computer science students: quizzes, timed mock tests, Python coding problems and a tutor. It runs completely in the browser, without a server or an account.

- **Practice:** 90 questions in Python, data structures, DBMS, networks, operating systems and machine learning, each with an explanation. Wrong questions come back soon, right ones after 1, 3, 7 and 21 days.
- **Mock test:** 10, 20 or 30 questions against the clock, with or without minus marks, and a result for each subject. A test survives a reload.
- **Code:** 12 problems. Python runs in the page (Pyodide, in a worker) and is checked with tests. Endless loops are stopped.
- **Tutor (RAG):** finds the best passages in the notes with BM25 and answers from them, with the source. Add your own notes. With your own Gemini key, Gemini writes the answer from those passages.
- **Scores:** a challenge code gives friends the same test. Result codes make a leaderboard without a server.
- **My questions:** add questions one by one or as CSV.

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
| `core.js` | rules: choosing questions, repeating, marks, search in the notes, codes |
| `app.js` | the pages |
| `runner.js`, `python/` | runs Python (Pyodide, MPL-2.0) |
| `data/` | questions, notes and problems |

What you do is saved only in your browser. A result code can be faked, so it is for friends, not for exams.
