"""Goes through every page as a student would. Needs playwright and Chrome: python tests/browser_flows.py"""
import functools, http.server, json, pathlib, sys, threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).parent.parent
problems = json.loads((ROOT / 'data/problems.json').read_text())
sys.path.insert(0, str(ROOT / 'tools'))
from problems import P
solutions = {p['id']: p['solution'] for p in P}

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript', '.wasm': 'application/wasm'}
    def log_message(self, *a): pass

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/'
bad = 0
def ck(name, good, info=''):
    global bad
    bad += not good
    print('  ', 'ok ' if good else 'BAD', name, '' if good else info)

with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', args=['--no-sandbox'])
    for width, height in ((375, 740), (1280, 800)):
        print(width)
        context = browser.new_context(viewport={'width': width, 'height': height})
        context.grant_permissions(['clipboard-read', 'clipboard-write'], origin=URL)
        g = context.new_page()
        errors = []
        g.on('pageerror', lambda e: errors.append(str(e)[:200]))
        g.on('console', lambda m: m.type == 'error' and errors.append(m.text[:200]))
        wide = lambda: g.evaluate('document.documentElement.scrollWidth - innerWidth')
        shot = lambda n: len(sys.argv) > 1 and g.screenshot(path=f'{sys.argv[1]}/nx_{width}_{n}.png', full_page=True)
        go = lambda name: (g.click(f'nav a[href="#{name}"]'), g.wait_for_timeout(150))
        saved = lambda: json.loads(g.evaluate('localStorage.nexora'))
        g.goto(URL); g.wait_for_selector('.map'); shot('home0')
        ck('map shows 90 questions', g.locator('.cells i').count() == 90)

        g.click('text=Start 10 questions'); g.wait_for_selector('.option')
        for i in range(10):
            g.keyboard.press('abcd'[i % 4])
            if i == 0: shot('question')
            g.keyboard.press('Enter'); g.wait_for_timeout(30)
        ck('practice result', 'of 10' in g.inner_text('.big'))
        wrong = 10 - int(g.inner_text('.big').split()[0])
        if wrong:
            g.click('text=Repeat the wrong ones'); ck('wrong ones again', f'1 of {wrong}' in g.inner_text('.quiz'), g.inner_text('.quiz')[:80])
        go('home'); ck('home knows it', 'What you know so far' in g.inner_text('h1') and g.locator('.cells .wrong').count() == wrong); shot('home1')

        go('mock'); g.select_option('#m-count', '10'); g.select_option('#m-plan', 'minus'); g.click('text=Start the test')
        g.locator('.option').first.click(); g.click('text=Mark for later'); g.click('button:text-is("Next")'); g.locator('.option').nth(1).click(); shot('test')
        g.reload(); g.wait_for_selector('.testbar'); ck('test goes on after reload', g.locator('.numbers .done').count() == 2 and g.locator('.numbers .flag').count() == 1)
        g.locator('.testbar button').click(); ck('asks before the end', '8 questions without' in g.inner_text('#ask-text')); g.click('#ask .main')
        ck('test result', '8 without an answer' in g.inner_text('.lead') and '-0' not in g.inner_text('.big'), g.inner_text('.lead'))
        g.click('text=See the'); shot('result')
        g.fill('#s-name', 'Kavin'); mine = g.input_value('.copy'); ck('result code', len(mine) > 20)
        code = saved()['tests'][0]['code']
        friend = g.evaluate('c => Core.resultCode({ challenge: c, name: "Divya <b>", right: 9, seconds: 200 })', code)
        go('scores'); g.fill('#f-code', 'nonsense'); g.click('button:text-is("Add")'); ck('wrong code said', 'not a complete result' in g.inner_text('#toast'))
        g.fill('#f-code', friend); g.click('button:text-is("Add")'); g.wait_for_timeout(100)
        ck('leaderboard', [x.split('\t')[1] for x in g.locator('tbody tr').all_inner_texts()] == ['Divya <b>', 'Kavin'], g.locator('tbody tr').all_inner_texts()); shot('scores')

        # the time runs out
        go('mock'); g.fill('#m-code', code.lower()); g.click('text=Start with this code'); g.wait_for_selector('.testbar')
        g.evaluate("() => { const s = JSON.parse(localStorage.nexora); s.running.end = Date.now() + 700; localStorage.nexora = JSON.stringify(s); }"); g.reload(); g.wait_for_selector('.big', timeout=5000)
        ck('test ends by itself', '10 without an answer' in g.inner_text('.lead') and saved()['running'] is None)

        go('code'); ck('12 problems', g.locator('.problems a').count() == 12); shot('code')
        g.click('text=Sum of the even numbers'); g.wait_for_selector('.editor')
        g.locator('.editor').press('End'); g.keyboard.press('Control+End')
        g.keyboard.type('total = 0\nfor n in nums:\nif n % 2 == 0:\ntotal += n\nprint("hi")')
        g.wait_for_timeout(100); ck('indent is kept', '        if n % 2 == 0:\n            total += n' in g.input_value('.editor'), g.input_value('.editor'))
        g.click('text=Run the tests'); g.wait_for_selector('.case', timeout=60000)
        ck('None is wrong', '0 of 4' in g.inner_text('.workbench') and 'Printed' in g.inner_text('.workbench')); shot('problem')
        for q in problems:
            g.goto(f'{URL}#code-{q["id"]}'); g.wait_for_function('t => document.querySelector("h1").textContent === t', arg=q['title'])
            g.fill('.editor', solutions[q['id']]); g.keyboard.press('Control+Enter')
            g.wait_for_function('document.querySelector(".workbench").innerText.includes("tests passed")', timeout=60000)
            if 'All tests passed' not in g.inner_text('.workbench'): ck(q['id'], False, g.inner_text('.workbench')[-300:])
        ck('all model solutions pass', len(saved()['solved']) == 12)
        g.fill('.editor', 'def fewest_coins(:'); g.click('text=Run the tests'); g.wait_for_selector('pre:has-text("SyntaxError")'); ck('error is shown', True)
        g.fill('.editor', 'while True: pass'); g.click('text=Run the tests'); g.wait_for_selector('text=Stopped after 8 seconds', timeout=15000)
        g.fill('.editor', solutions['coins']); g.click('text=Run the tests'); g.wait_for_selector('text=All tests passed', timeout=60000); ck('endless loop is stopped, then it works again', True)

        go('tutor'); g.click('button:text-is("What is overfitting?")'); g.wait_for_selector('.answer .sources'); ck('tutor answers', 'learns the training data too closely' in g.inner_text('.answer')); shot('tutor')
        g.fill('#t-ask', 'who won the cricket match'); g.keyboard.press('Enter'); g.wait_for_timeout(100); ck('says when it does not know', 'do not answer this' in g.locator('.answer').nth(1).inner_text())
        g.click('summary:text-is("Add a note")'); g.fill('#n-title', 'Lab rules'); g.fill('#n-text', 'The ML lab record must be handed in on Friday. Bring the lab coat <img src=x onerror=alert(1)>.'); g.click('button:text-is("Add")')
        g.fill('#t-ask', 'when must the lab record be handed in'); g.keyboard.press('Enter'); g.wait_for_timeout(100); ck('own note is used', 'on Friday' in g.locator('.answer').last.inner_text())
        g.fill('#t-ask', 'quiz me on DBMS'); g.keyboard.press('Enter'); g.wait_for_timeout(100); g.locator('.answer').last.locator('button').click(); g.wait_for_selector('.option'); ck('tutor starts a quiz', 'DBMS' in g.inner_text('.quiz'))

        go('questions'); g.click('button:text-is("Save")'); ck('empty question refused', 'subject is missing' in g.inner_text('#toast'))
        for i, t in (('#q-subject', 'Maths'), ('#q-text', 'What is 6 x 7?'), ('#q-o0', '42'), ('#q-o1', '41'), ('#q-o2', '48'), ('#q-o3', '36'), ('#q-why', '6 x 7 = 42')): g.fill(i, t)
        g.click('button:text-is("Save")'); g.fill('#q-csv', 'Maths,1,What is 2 + 2?,4,3,5,6,Count\nMaths,1,Bad row,1'); g.click('text=Add from the text'); g.wait_for_timeout(100)
        ck('own questions', len(saved()['own']) == 2 and 'Row 2' in g.inner_text('#toast')); shot('questions')
        go('practice'); g.select_option('#p-subject', 'Maths'); g.click('button:text-is("Start")'); ck('own subject in practice', '1 of 2' in g.inner_text('.quiz'))
        for name in ('home', 'practice', 'mock', 'code', 'tutor', 'scores', 'questions'):
            go(name)
            if wide() > 0: ck(f'{name} fits', False, wide())
        g.click('text=Delete all my data'); g.click('#ask .main'); g.wait_for_selector('.map'); ck('all deleted', saved()['seen'] == {} and saved()['own'] == [])
        ck('no errors', not errors, errors)
        context.close()
    browser.close()
print('problems:', bad)
sys.exit(bool(bad))
