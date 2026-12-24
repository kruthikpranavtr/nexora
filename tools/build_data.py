"""Turns tools/questions.txt, notes.txt and problems.py into the files in data/, and checks them."""
import json, pathlib, sys
here = pathlib.Path(__file__).parent
data = here.parent / 'data'
sys.path.insert(0, str(here))
from problems import P

def slug(text):
    return ''.join(c if c.isalnum() else '-' for c in text.lower()).strip('-')

questions, count = [], {}
for line in (here / 'questions.txt').read_text().splitlines():
    if not line.strip() or line.startswith('#'):
        continue
    parts = [p.strip() for p in line.split(' | ')]
    assert len(parts) == 8, line
    subject, level, text, *options, why = parts
    assert len(set(options)) == 4, line
    count[subject] = count.get(subject, 0) + 1
    questions.append(dict(id=f'{slug(subject)}-{count[subject]}', subject=subject, level=int(level), text=text, options=options, why=why))
assert len({q['text'] for q in questions}) == len(questions)

notes = []
for block in (here / 'notes.txt').read_text().split('\n# '):
    head, body = block.lstrip('# ').split('\n', 1)
    subject, title = head.split(' | ')
    notes.append(dict(id=slug(title), subject=subject, title=title, text=body.strip()))

problems = []
for p in P:
    space = {}
    exec(p['solution'], space)
    tests = [dict(call=t, expect=repr(eval(t, space))) for t in p['tests']]
    problems.append({**{k: v for k, v in p.items() if k not in ('tests', 'solution')}, 'tests': tests})

for name, rows in (('questions', questions), ('notes', notes), ('problems', problems)):
    (data / f'{name}.json').write_text('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in rows) + '\n]\n')
print(count, len(notes), 'notes', len(problems), 'problems')
