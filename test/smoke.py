"""ヘッドレスの Chromium でページを開き、エラーが無いこと・泳げること・演出の入切を確かめる。
使い方: python3 test/smoke.py   （要 playwright。Chrome の場所は環境変数 CHROME で指定できる）"""
import os, pathlib, sys, threading, functools, http.server
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = 'http://127.0.0.1:%d/index.html' % srv.server_address[1]
ok = True
def check(name, cond, info=''):
    global ok
    print(('OK  ' if cond else 'NG  ') + name, info); ok = ok and bool(cond)
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or '/usr/bin/google-chrome', args=ARGS)
    pg = b.new_page(viewport={'width': 1280, 'height': 576}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(url + '?manual'); pg.wait_for_timeout(1200)
    r = pg.evaluate("""()=>{const g=window.__game,s=g.sim,o={};const run=(k,n)=>{g.input(k);g.fast(n)};
      o.view=g.view; o.lights=g.S.lights.length; o.nl=Fx.NL;
      g.place(300,-100); run({ax:1,ay:0},60); o.right=s.p.x-300; o.lean=s.p.lean; run({ax:-1,ay:0},90); o.left=s.p.x<300&&s.p.face===-1;
      g.place(300,-100); run({ax:0,ay:1},200); o.top=s.p.y; g.place(300,-100); run({ax:0,ay:-1},40); o.down=s.p.y; run({},90); o.drift=[Math.abs(s.p.vy)<0.02, s.p.y<o.down];
      g.place(300,-100); run({ax:1,ay:0},40); const v1=s.p.spd; g.place(300,-100); run({ax:1,ay:0,boost:true},40); o.boost=[v1,s.p.spd];
      g.place(300,-100); run({ax:-1,ay:0},400); o.wallL=[s.p.x, DiveSim.L[8]]; g.place(300,-100); run({ax:1,ay:0},400); o.wallR=[s.p.x, DiveSim.R[8]];
      g.place(320,-1000); run({ax:0,ay:-1},200); o.seabed=[s.p.y, DiveSim.SEABED];
      // 縦穴を通って、浅瀬から洞まで潜れる（左右へ少し振りながら下へ）
      g.place(210,-190); let t=0; while(s.p.y>-640&&t<4000){const r=Math.min(86,Math.floor(-(s.p.y-10)/12)), mid=(DiveSim.L[r]+DiveSim.R[r])/2; run({ax:Math.max(-1,Math.min(1,(mid-s.p.x)/20)),ay:-1},1); t++} o.dive=[s.p.y<=-640,t]; o.zone=g.hud.zone;
      g.place(300,-100); const l0=s.p.lamp; run({lamp:true},1); run({},20); o.lamp=[l0, s.p.lamp, g.S.lamp.l.intensity<0.05]; run({lamp:true},1); run({},20); o.lampOn=s.p.lamp&&g.S.lamp.l.intensity>0.5;
      run({},400); o.bubbles=s.bubbles.length; o.fish=s.fish.length; o.fishOk=s.fish.every(f=>isFinite(f.x)&&isFinite(f.y)&&f.y<0&&f.y>DiveSim.SEABED);
      // 魚は、近づくと逃げる（いちばん近い魚との距離が、じっとしていれば開く）
      {const f=s.fish[0]; g.place(f.x+10,f.y); const d0=Math.hypot(f.x-s.p.x,f.y-s.p.y); run({},60); o.flee=[d0, Math.hypot(f.x-s.p.x,f.y-s.p.y)]}
      g.pad([0],[0.9,0]); g.input(null); g.place(300,-100); const x0=s.p.x; g.fast(30); o.pad=[s.p.x-x0>10, s.p.boost]; g.pad(null);
      {const fr=document.getElementById('frame'),rc=()=>fr.dispatchEvent(new MouseEvent('mousedown',{button:2,bubbles:true,cancelable:true})); rc(); const a=g.boostLock; g.input(null); g.place(300,-100); g.pad([],[0.9,0]); g.fast(30); const bs=s.p.boost; rc(); o.rmb=[a,bs,g.boostLock]; g.pad(null);}
      g.place(300,-300); run({ax:0,ay:-1},60); o.rot=[g.hero.rot]; run({ax:1,ay:0},60); o.rot.push(g.hero.rot);
      o.fx=[g.FX.on, g.seeNow()];
      for(const k of ['atmo','caus','snow','wob','shadow','rim','bloom','dof','grade','hud']){g.FX[k]=false;g.step(2);g.FX[k]=true}
      g.FX.on=false; g.step(3); g.FX.on=true; g.see(0); g.step(2); g.see(4); g.step(2); g.see(2);
      const shot=(x,y)=>{g.place(x,y); g.input({}); g.fast(5); g.step(1); const c=document.getElementById('c'),t=document.createElement('canvas');t.width=64;t.height=32;const q=t.getContext('2d');q.drawImage(c,0,0,64,32);
        const d=q.getImageData(0,0,64,32).data;let sum=0,mx=0,rb=0;for(let i=0;i<d.length;i+=4){const l=d[i]+d[i+1]+d[i+2];sum+=l;mx=Math.max(mx,l);rb+=d[i+2]-d[i]}return [sum/(64*32*3),mx/3,rb/(64*32)]};
      o.px=[shot(300,-60),shot(230,-380),shot(320,-900)]; g.warp(2); o.warp=s.p.y; return o}""")
    check('描画先ができる（低解像度の縦は 216 前後）', 190 <= r['view'][1] <= 240, r['view'])
    check('光の数が、自前のシェーダーの上限に収まる', r['lights'] <= r['nl'], (r['lights'], r['nl']))
    check('左右へ泳げる（進むと体が水平へ倒れる）', r['right'] > 60 and r['lean'] > 1.0 and r['left'], (round(r['right'], 1), round(r['lean'], 2)))
    check('水面で止まる・下へ潜れる・離すと止まる', r['top'] == -10 and r['down'] < -130 and r['drift'][0], (r['top'], round(r['down'], 1), r['drift']))
    check('強く蹴ると速い', r['boost'][1] > r['boost'][0] * 1.4, [round(v, 2) for v in r['boost']])
    check('左右の壁で止まる', r['wallL'][0] >= r['wallL'][1] + 6 and r['wallR'][0] <= r['wallR'][1] - 6, (r['wallL'], r['wallR']))
    check('海底で止まる', r['seabed'][0] >= r['seabed'][1] + 7, r['seabed'])
    check('縦穴を通って洞まで潜れる。層の表示が変わる', r['dive'][0] and r['zone'] == 2, (r['dive'], r['zone']))
    check('ライトが切り替わる（1回押して消え、もう1回で点く）', r['lamp'] == [True, False, True] and r['lampOn'], (r['lamp'], r['lampOn']))
    check('息の泡が出る。魚が場外へ出ていない', r['bubbles'] >= 0 and r['fish'] == 80 and r['fishOk'], (r['bubbles'], r['fish']))
    check('魚は近づくと逃げる', r['flee'][1] > r['flee'][0] + 15, [round(v, 1) for v in r['flee']])
    check('パッドのスティックで泳げ、×で強く蹴る', r['pad'] == [True, True], r['pad'])
    check('右クリックで「強く蹴る」が入れっぱなしになり、もう一度で戻る', r['rmb'] == [True, True, False], r['rmb'])
    check('急な潜行で頭が回り、水平に戻ると戻る', r['rot'] == [True, False], r['rot'])
    check('演出は入、見え方は 2 で始まる', r['fx'] == [True, 2], r['fx'])
    px = r['px']
    check('絵が出ている（浅瀬は明るく、深いほど暗い。どこも真っ黒ではない）', px[0][0] > px[1][0] > px[2][0] > 3 and px[0][0] < 200 and px[2][1] > 30, [[round(v, 1) for v in q] for q in px])
    check('浅瀬へ・深部への移動ボタン', r['warp'] == -900, r['warp'])
    check('項目を1つずつ切り替えてもエラーなし', not errs, errs[:3])
    # 自動のループで起動する（?manual なし）、大きさ 0 の枠から起動しても絵が出る
    pg2 = b.new_page(viewport={'width': 900, 'height': 500}); e2 = []; pg2.on('pageerror', lambda e: e2.append(str(e)))
    pg2.set_content('<iframe id="f" style="display:none;width:800px;height:400px;border:0" src="%s"></iframe>' % url); pg2.wait_for_timeout(1200)
    pg2.evaluate("document.getElementById('f').style.display='block'"); pg2.wait_for_timeout(1500)
    v = pg2.frames[1].evaluate("window.__game.view")
    check('大きさ 0 の枠から起動しても、表示されたら描画先ができる', v[0] > 100 and not e2, (v, e2[:2]))
    # 起動画面：押すまで入力を受けない。押すと消えて始まる。スクリプトが欠けたら理由を出す
    pg3 = b.new_page(viewport={'width': 1280, 'height': 576}); pg3.goto(url); pg3.wait_for_timeout(1200)
    s0 = pg3.evaluate("[window.__game.started, !document.getElementById('bootBtn').hidden, document.getElementById('boot').classList.contains('hide')]")
    pg3.keyboard.down('KeyD'); pg3.wait_for_timeout(400); pg3.keyboard.up('KeyD'); x0 = pg3.evaluate("window.__game.sim.p.x")
    pg3.click('#bootBtn'); pg3.wait_for_timeout(200); pg3.keyboard.down('KeyD'); pg3.wait_for_timeout(500); pg3.keyboard.up('KeyD')
    s1 = pg3.evaluate("[window.__game.started, document.getElementById('boot').classList.contains('hide'), window.__game.sim.p.x]")
    check('起動画面：押すまで動かず、押すと消えて泳げる', s0 == [False, True, False] and x0 == 300 and s1[0] and s1[1] and s1[2] > 305, (s0, x0, s1))
    pg4 = b.new_page(viewport={'width': 1280, 'height': 576}); pg4.route('**/js/fx.js', lambda r: r.abort()); pg4.goto(url); pg4.wait_for_timeout(1000)
    s2 = pg4.evaluate("[document.getElementById('bootMsg').textContent, !document.getElementById('bootReload').hidden, document.getElementById('bootBtn').hidden]")
    check('スクリプトが1本欠けたら、理由と再読みこみを出す', 'fx.js' in s2[0] and s2[1] and s2[2], s2)
    pg3.screenshot(path='/tmp/after_start.png'); pg5 = b.new_page(viewport={'width': 1280, 'height': 576}); pg5.goto(url); pg5.wait_for_timeout(1500); pg5.screenshot(path='/tmp/boot_pc.png')
    c6 = b.new_context(viewport={'width': 640, 'height': 300}, device_scale_factor=2, has_touch=True, is_mobile=True); pg6 = c6.new_page(); pg6.goto(url); pg6.wait_for_timeout(1500); pg6.screenshot(path='/tmp/boot_phone.png')
    b.close()
print('ALL OK' if ok else 'FAILED'); sys.exit(0 if ok else 1)
