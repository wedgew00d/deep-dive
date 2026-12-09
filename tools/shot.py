"""確認用：ヘッドレスの Chrome で場面を作って撮る。使い方: python3 tools/shot.py 出力先 [幅 高さ] 'x,y[,frames[,js]]' ..."""
import os, sys, pathlib, threading, functools, http.server
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = 'http://127.0.0.1:%d/index.html?manual' % srv.server_address[1]
out = pathlib.Path(sys.argv[1]); args = sys.argv[2:]
vw, vh = 1280, 576
if len(args) >= 2 and args[0].isdigit(): vw, vh = int(args[0]), int(args[1]); args = args[2:]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or '/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': vw, 'height': vh}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') else None)
    pg.goto(url); pg.wait_for_timeout(1500)
    for i, a in enumerate(args):
        q = a.split(',', 3); x, y = float(q[0]), float(q[1]); n = int(q[2]) if len(q) > 2 and q[2] else 30; js = q[3] if len(q) > 3 else ''
        pg.evaluate("([x,y,n,js])=>{const g=window.__game; g.place(x,y); if(js) (new Function('g',js))(g); g.fast(n); g.step(1);}", [x, y, n, js])
        pg.screenshot(path=str(out / ('s%02d.png' % i)))
    print('errors:', errs[:6]); print('view', pg.evaluate('window.__game && window.__game.view'))
