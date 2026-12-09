"""確認用：ダイバーの姿勢を並べて拡大する。使い方: python3 tools/poses.py 出力.png"""
import os, sys, pathlib, threading, functools, http.server
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = 'http://127.0.0.1:%d/index.html?manual' % srv.server_address[1]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1280, 'height': 576}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(url); pg.wait_for_timeout(1200)
    data = pg.evaluate("""()=>{const g=window.__game,out=document.createElement('canvas'),S=8,N=8;out.width=128*S*4;out.height=128*S*2;const x=out.getContext('2d');x.fillStyle='#0c3048';x.fillRect(0,0,out.width,out.height);x.imageSmoothingEnabled=false;
      const INP=[{},{ax:1,ay:0},{ax:1,ay:1},{ax:0,ay:1},{ax:1,ay:-1},{ax:0,ay:-1},{ax:-1,ay:0},{ax:1,ay:0,boost:true}];
      INP.forEach((k,i)=>{g.place(300,-120);g.input(k);for(let j=0;j<70+i*3;j++)g.sim&&DiveSim.step(g.sim,k),Diver.step(g.hero,g.sim.p);const o=Diver.render(g.hero,g.sim.p);
        const c=document.createElement('canvas');c.width=c.height=128;const cx=c.getContext('2d'),im=cx.createImageData(128,128);for(let q=0;q<128*128*4;q+=4){im.data[q]=o.a[q];im.data[q+1]=o.a[q+1];im.data[q+2]=o.a[q+2];im.data[q+3]=o.a[q+3]?255:0}cx.putImageData(im,0,0);
        x.drawImage(c,24,24,80,80,(i%4)*128*S*0.625*1.6,Math.floor(i/4)*128*S,80*S,80*S)});return out.toDataURL()}""")
    import base64; open(sys.argv[1], 'wb').write(base64.b64decode(data.split(',')[1])); print(errs[:3])
