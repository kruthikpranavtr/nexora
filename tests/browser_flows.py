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

        # a teacher makes a test, two students take it
        go('class'); g.click('button:text-is("Make a test")'); g.click('button:text-is("Make the test")'); ck('title is needed', 'Write a title' in g.inner_text('#toast'))
        g.fill('#k-title', 'Unit 1 <i>'); g.fill('#k-min', '12'); g.select_option('#k-plan', 'minus')
        g.click('summary:has-text("DBMS")'); g.click('details[open] >> text=Choose 5 at random'); g.click('summary:has-text("DBMS")'); g.click('summary:has-text("Maths")'); g.locator('details[open] .pick input').first.check(); shot('class_form')
        ck('questions chosen', '6 questions chosen' in g.inner_text('form.zone')); g.click('button:text-is("Make the test")'); g.wait_for_selector('.copy')
        link = g.input_value('.copy'); ck('link', link.startswith(URL + '#take-') and len(link) < 700, link[:90])
        results = []
        for roll, who, right in (('21', 'Kavin', True), ('22', 'திவ்யா', False)):
            other = browser.new_context(viewport={'width': width, 'height': height}); s = other.new_page(); s.on('pageerror', lambda e: errors.append('student ' + str(e)[:200]))
            s.goto(link); s.wait_for_selector('#v-name'); s.fill('#v-name', who); s.fill('#v-roll', roll)
            if right and len(sys.argv) > 1: s.screenshot(path=f'{sys.argv[1]}/nx_{width}_take.png')
            s.click('button:text-is("Start")'); s.wait_for_selector('.testbar')
            for i in range(6):
                q = s.evaluate('() => { const q = testOf(S.running)[S.running.at]; return q.answer; }')
                s.locator('.option').nth(q if right else (q + 1) % 4).click()
                if i == 2: s.reload(); s.wait_for_selector('.testbar')
                if i < 5: s.click('button:text-is("Next")')
            s.locator('.testbar button').click(); s.click('#ask .main'); s.wait_for_selector('.big')
            ck(f'{who} result', s.inner_text('.big') == ('24 of 24' if right else '-6 of 24'), s.inner_text('.big'))
            results.append(s.input_value('.copy'))
            if right and len(sys.argv) > 1: s.screenshot(path=f'{sys.argv[1]}/nx_{width}_sent.png', full_page=True)
            s.goto(URL + '#scores'); s.wait_for_selector('h1'); ck('class test is not in the leaderboard', 'Take a mock test' in s.inner_text('main'))
            s.goto(link); s.wait_for_selector('text=You have taken this test'); other.close()
        g.fill('#k-paste', f'[24/12/26, 1:40 pm] Kavin: Unit 1\n{results[0]}\nsir sent\n{results[1]}\n{results[0]}'); g.click('button:text-is("Add the results")'); g.wait_for_selector('tbody')
        ck('table of the class', [x.split('\t')[:3] for x in g.locator('tbody tr').all_inner_texts()] == [['21', 'Kavin', '24/24'], ['22', 'திவ்யா', '-6/24']], g.locator('tbody tr').all_inner_texts())
        ck('average, and nothing twice', '9 of 24 on average' in g.inner_text('main') and '1 already here' in g.inner_text('#toast'), g.inner_text('#toast')); shot('class')
        with g.expect_download() as d: g.click('text=Download CSV')
        ck('CSV', '"22","திவ்யா","-6"' in pathlib.Path(d.value.path()).read_text())
        g.evaluate("location.hash = '#take-abcdefghijklmnop'"); g.wait_for_selector('text=cannot be opened'); ck('broken link is said', True)

        # a plan for an exam
        go('plan'); g.fill('#e-day', g.evaluate('dayKey(new Date(Core.addDays(Date.now(), 9)))')); g.select_option('#e-min', '30'); g.click('text=Make my plan'); g.wait_for_selector('.steps')
        ck('plan', '9 days until' in g.inner_text('h1') and g.locator('.days dt').count() == 6, g.inner_text('h1')); shot('plan')
        for _ in range(g.locator('.steps li').count()):
            first = g.locator('.steps button').first
            g.locator('.steps button.main').click(); g.wait_for_timeout(100)
            if g.locator('.testbar').count(): g.locator('.testbar button').click(); g.click('#ask .main')
            while g.locator('.option').count(): g.keyboard.press('a'); g.keyboard.press('Enter'); g.wait_for_timeout(20)
            g.click('text=Back to the plan'); g.wait_for_selector('.steps')
        ck('steps are ticked', 'Today is done' in g.inner_text('main') and g.locator('.steps .done').count() > 0); shot('plan_done')
        go('home'); ck('home shows the plan', 'Today’s plan is done' in g.inner_text('main')); shot('home2')

        # Gemini as an agent (a stand-in for the real one)
        asked = []
        def gemini(route):
            body = json.loads(route.request.post_data); asked.append(body); n = len(asked)
            call = lambda name, args: {'candidates': [{'content': {'role': 'model', 'parts': [{'functionCall': {'id': f'c{n}', 'name': name, 'args': args}, 'thoughtSignature': 'sig'}]}}]}
            reply = {1: call('get_progress', {}), 2: call('search_notes', {'query': 'normalisation'}), 3: call('offer_quiz', {'subject': 'DBMS'})}.get(n) or {'candidates': [{'content': {'role': 'model', 'parts': [{'text': 'Start with DBMS [1].'}]}}]}
            route.fulfill(json=reply)
        g.route('https://generativelanguage.googleapis.com/**', gemini)
        g.evaluate("localStorage.nexora_gemini = 'test-key'"); g.reload(); go('tutor'); g.click('text=What should I study today?'); g.wait_for_selector('.answer button')
        ck('agent uses its tools', len(asked) == 4 and asked[3]['contents'][-3]['parts'][0]['functionResponse']['response']['passages'][0]['title'] == 'Normalisation' and asked[1]['contents'][-2]['parts'][0]['thoughtSignature'] == 'sig' and 'Start with DBMS' in g.inner_text('.answer') and 'Normalisation' in g.inner_text('.sources'), [len(asked), g.inner_text('.answer')]); shot('agent')
        g.locator('.answer button').click(); g.wait_for_selector('.option'); ck('agent offers a quiz', 'DBMS' in g.inner_text('.quiz'))
        g.unroute('https://generativelanguage.googleapis.com/**'); g.evaluate("localStorage.removeItem('nexora_gemini')")

        for name in ('home', 'practice', 'mock', 'code', 'tutor', 'plan', 'scores', 'class', 'questions'):
            go(name)
            if wide() > 0: ck(f'{name} fits', False, wide())
        g.click('text=Delete all my data'); g.click('#ask .main'); g.wait_for_selector('.map'); ck('all deleted', saved()['seen'] == {} and saved()['own'] == [])
        ck('no errors', not errors, errors)
        context.close()
    browser.close()
print('problems:', bad)
sys.exit(bool(bad))
