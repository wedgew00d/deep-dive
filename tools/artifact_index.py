"""アーティファクトに出すときの index.html を作る（three.js を lib/ ではなく cdnjs から読む版）。
使い方: python3 tools/artifact_index.py > /tmp/index.artifact.html
ほかのファイル（css/、js/）は、そのまま同じパスで公開する。"""
import pathlib
s = (pathlib.Path(__file__).resolve().parent.parent / 'index.html').read_text(encoding='utf-8')
a = '<script src="lib/three.min.js"></script>'
assert a in s
print(s.replace(a, '<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>'), end='')
