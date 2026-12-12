# Copie la clé de signature Android (dossier signing/, hors Git) dans les secrets GitHub du dépôt.
# Usage : python -m pip install pynacl  puis  python scripts/set-android-secrets.py
import base64, json, os, subprocess, sys, urllib.request

try:
    from nacl import encoding, public
except ImportError:
    sys.exit("Installez d'abord pynacl : python -m pip install pynacl")

REPO = 'PrimeSyntaxTiktok/Onda'
SIGNING = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'signing')

cred = subprocess.run(['git', 'credential', 'fill'], input='protocol=https\nhost=github.com\n\n',
                      capture_output=True, text=True).stdout
token = next(l.split('=', 1)[1] for l in cred.splitlines() if l.startswith('password='))


def api(method, path, body=None):
    req = urllib.request.Request('https://api.github.com/repos/' + REPO + path, method=method,
                                 data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': 'Bearer ' + token,
                                          'Accept': 'application/vnd.github+json',
                                          'User-Agent': 'onda-release'})
    with urllib.request.urlopen(req) as r:
        return r.status, json.loads(r.read() or b'null')


_, pk = api('GET', '/actions/secrets/public-key')
box = public.SealedBox(public.PublicKey(pk['key'].encode(), encoding.Base64Encoder()))
values = {
    'ANDROID_KEYSTORE_B64': base64.b64encode(open(os.path.join(SIGNING, 'onda.p12'), 'rb').read()).decode(),
    'ANDROID_KEYSTORE_PASSWORD': open(os.path.join(SIGNING, 'password.txt')).read().strip(),
}
for name, value in values.items():
    sealed = base64.b64encode(box.encrypt(value.encode())).decode()
    status, _ = api('PUT', '/actions/secrets/' + name, {'encrypted_value': sealed, 'key_id': pk['key_id']})
    print(name, 'OK' if status in (201, 204) else status)
