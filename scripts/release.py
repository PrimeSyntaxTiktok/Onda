# -*- coding: utf-8 -*-
"""Publie une nouvelle version d’Onda.
Usage : python scripts/release.py 1.0.1
  1. met à jour la version (package.json, app, Android) ;
  2. vérifie que release-notes/v1.0.1.md existe ;
  3. commit, tag v1.0.1 et push → GitHub Actions compile Windows + Android et publie la release.
Les applications installées se mettent ensuite à jour toutes seules."""
import json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

if len(sys.argv) != 2 or not re.fullmatch(r'\d+\.\d+\.\d+', sys.argv[1]):
    sys.exit('Usage : python scripts/release.py X.Y.Z')
v = sys.argv[1]
notes = os.path.join('release-notes', f'v{v}.md')
if not os.path.exists(notes):
    sys.exit(f'Écris d\'abord {notes} (notes de version en français).')

pkg_path = 'package.json'
pkg = open(pkg_path, encoding='utf-8').read()
pkg = re.sub(r'"version":\s*"[^"]+"', f'"version": "{v}"', pkg, count=1)
open(pkg_path, 'w', encoding='utf-8').write(pkg)

def run(*cmd):
    print('>', ' '.join(cmd))
    subprocess.run(cmd, check=True, shell=(os.name == 'nt' and cmd[0] in ('npm', 'npx')))

run('node', 'scripts/sync-version.js')
run('git', 'add', '-A')
run('git', '-c', 'user.name=PrimeSyntaxTiktok', '-c', 'user.email=PrimeSyntaxTiktok@users.noreply.github.com', 'commit', '-m', f'Onda v{v}' + chr(10) * 2 + 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>')
run('git', 'tag', f'v{v}')
run('git', 'push', 'origin', 'main')
run('git', 'push', 'origin', f'v{v}')
print(f'\nv{v} poussée : suis la compilation sur https://github.com/PrimeSyntaxTiktok/Onda/actions')
