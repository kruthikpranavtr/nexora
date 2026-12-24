// Runs Python in a worker, so a program that never ends can be stopped.
import { loadPyodide } from './python/pyodide.mjs';

const ready = loadPyodide({ indexURL: new URL('./python/', import.meta.url).href }).then((py) => {
  py.runPython(`
import io, sys, traceback
def _nexora_run(code, calls):
    out, results, space = io.StringIO(), [], {'__name__': '__main__'}
    old, sys.stdout = sys.stdout, out
    try:
        exec(compile(code, 'your code', 'exec'), space)
        for call in calls:
            try:
                results.append(['value', repr(eval(call, space))])
            except Exception as e:
                results.append(['error', type(e).__name__ + ': ' + str(e)])
        error = ''
    except BaseException as e:
        lines = traceback.format_exception(e)
        error = ''.join(l for l in lines if '_nexora_run' not in l and '<exec>' not in l)
    finally:
        sys.stdout = old
    return [out.getvalue()[:20000], results, error]
`);
  return py;
});
ready.then(() => postMessage({ ready: true }), (e) => postMessage({ failed: String(e) }));

onmessage = async ({ data }) => {
  const py = await ready;
  const run = py.globals.get('_nexora_run');
  const calls = py.toPy(data.calls);
  const answer = run(data.code, calls);
  const [output, results, error] = answer.toJs();
  answer.destroy(); calls.destroy();
  postMessage({ id: data.id, output, results, error });
};
