# -*- coding: utf-8 -*-
"""Première publication d'Onda sur GitHub (à lancer une seule fois, par toi) :
  1. crée le dépôt public PrimeSyntaxTiktok/Onda s'il n'existe pas ;
  2. pousse la branche main ;
  3. copie la clé de signature Android (signing/) dans les secrets du dépôt ;
  4. active GitHub Pages (branche main, racine) pour la page web ;
  5. pousse le tag v1.0.0 → GitHub Actions compile l'installateur Windows et l'APK et publie la release.
Prérequis : python -m pip install pynacl
Usage : python scripts/premiere-publication.py"""
import base64, json, os, subprocess, sys, urllib.error, urllib.request

try:
    from nacl import encoding, public
except ImportError:
    sys.exit("Installe d'abord pynacl : python -m pip install pynacl")

OWNER, NAME = 'PrimeSyntaxTiktok', 'Onda'
REPO = f'{OWNER}/{NAME}'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

cred = subprocess.run(['git', 'credential', 'fill'], input='protocol=https\nhost=github.com\n\n', capture_output=True, text=True).stdout
token = next((l.split('=', 1)[1] for l in cred.splitlines() if l.startswith('password=')), None)
if not token:
    sys.exit('Aucun identifiant GitHub enregistré dans Git. Fais d’abord un git push sur un autre projet pour te connecter.')


def api(method, path, body=None):
    req = urllib.request.Request('https://api.github.com' + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + token, 'Accept': 'application/vnd.github+json', 'User-Agent': 'onda-release'})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw or b'null')
        except ValueError:
            return e.code, raw.decode('utf-8', 'replace')


def run(*cmd):
    print('>', ' '.join(cmd))
    subprocess.run(cmd, check=True)


# 1. Dépôt
st, _ = api('GET', f'/repos/{REPO}')
if st == 404:
    st, r = api('POST', '/user/repos', {'name': NAME, 'private': False, 'has_wiki': False, 'has_projects': False,
                                        'description': 'Télécommande audio pour les lives TikTok : micro, volume du PC, musique et applis depuis Android, le PC ou le web.'})
    if st != 201:
        sys.exit(f'Création du dépôt impossible ({st}) : {r}')
    print('Dépôt créé :', r['html_url'])
else:
    print('Dépôt déjà présent.')

# 2. Code
remotes = subprocess.run(['git', 'remote'], capture_output=True, text=True).stdout.split()
if 'origin' not in remotes:
    run('git', 'remote', 'add', 'origin', f'https://github.com/{REPO}.git')
run('git', 'push', '-u', 'origin', 'main')

# 3. Secrets Android
_, pk = api('GET', f'/repos/{REPO}/actions/secrets/public-key')
box = public.SealedBox(public.PublicKey(pk['key'].encode(), encoding.Base64Encoder()))
values = {
    'ANDROID_KEYSTORE_B64': base64.b64encode(open(os.path.join('signing', 'onda.p12'), 'rb').read()).decode(),
    'ANDROID_KEYSTORE_PASSWORD': open(os.path.join('signing', 'password.txt')).read().strip(),
}
for name, value in values.items():
    sealed = base64.b64encode(box.encrypt(value.encode())).decode()
    st, _ = api('PUT', f'/repos/{REPO}/actions/secrets/{name}', {'encrypted_value': sealed, 'key_id': pk['key_id']})
    print(name, 'OK' if st in (201, 204) else st)

# 4. Page web (GitHub Pages depuis main, racine → redirige vers app/)
st, _ = api('GET', f'/repos/{REPO}/pages')
if st == 404:
    st, r = api('POST', f'/repos/{REPO}/pages', {'source': {'branch': 'main', 'path': '/'}})
    print('GitHub Pages :', 'activé' if st in (201, 204) else f'{st} {r}')

# 5. Release 1.0.0
version = json.load(open('package.json', encoding='utf-8'))['version']
tags = subprocess.run(['git', 'tag'], capture_output=True, text=True).stdout.split()
if f'v{version}' not in tags:
    run('git', 'tag', f'v{version}')
run('git', 'push', 'origin', f'v{version}')
print(f'\nC’est parti : suis la compilation sur https://github.com/{REPO}/actions')
print(f'La release apparaîtra sur https://github.com/{REPO}/releases (environ 10 minutes).')
