#!/usr/bin/env python3
"""Local VPS operator command. Verify a signed pilot package, then atomically switch the feed.
Requires Android SDK build-tools (apksigner/aapt) on the trusted publisher.
No private key, DB mutation, Git change, service restart or public upload.
"""
import argparse,fcntl,hashlib,json,os,re,shutil,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parent/'mini-pilot-releases'
HEX=re.compile(r'[a-f0-9]{64}\Z')
MAX=200*1024*1024
def verify(package):
    source=package/'manifest.json'; apk=package/'traksos-mini.apk'
    if source.stat().st_size>4096: raise ValueError('Manifest too large')
    m=json.loads(source.read_text())
    if set(m)!={'available','channel','versionCode','versionName','packageName','path','sha256','signerSha256','size'}: raise ValueError('Manifest fields')
    v=m['versionCode']; name=m['versionName']; size=m['size']
    if type(v) is not int or not 3<=v<=2147483647 or type(size) is not int or not 1<=size<=MAX: raise ValueError('Version/size')
    if m['available'] is not True or m['channel']!='pilot' or m['packageName']!='ru.traksos.minidiagnostic' or m['path']!=f'/downloads/mini/pilot/{v}/traksos-mini.apk' or not re.fullmatch(r'[A-Za-z0-9._-]{1,48}',name): raise ValueError('Manifest identity')
    if not HEX.fullmatch(m['sha256']) or not HEX.fullmatch(m['signerSha256']): raise ValueError('Digest')
    if apk.is_symlink() or not apk.is_file() or apk.stat().st_size!=size or hashlib.sha256(apk.read_bytes()).hexdigest()!=m['sha256']: raise ValueError('APK changed')
    cert=subprocess.check_output(['apksigner','verify','--print-certs',str(apk)],text=True,stderr=subprocess.STDOUT)
    signers=re.findall(r'^Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$',cert,re.M)
    if len(signers)!=1 or signers[0].lower()!=m['signerSha256']: raise ValueError('Signer mismatch')
    info=subprocess.check_output(['aapt','dump','badging',str(apk)],text=True)
    line=next((x for x in info.splitlines() if x.startswith('package: ')),'')
    for key,value in [('name',m['packageName']),('versionCode',str(v)),('versionName',name)]:
        if not re.search(r'\b'+key+"='"+re.escape(value)+"'",line): raise ValueError('Package/version mismatch')
    if 'application-debuggable' in info: raise ValueError('Debuggable APK')
    return m
def atomic_write(path,data):
    fd,tmp=tempfile.mkstemp(prefix='.publish-',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as f:
            f.write(data);f.flush();os.fsync(f.fileno());os.fchmod(f.fileno(),0o644)
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
def main():
    p=argparse.ArgumentParser()
    p.add_argument('package',type=Path)
    p.add_argument('--expected-signer',required=True,help='Persistent certificate SHA-256, independently verified')
    p.add_argument('--publish',action='store_true',help='Explicitly switch the update channel')
    a=p.parse_args()
    if not HEX.fullmatch(a.expected_signer): raise ValueError('Bad signer pin')
    m=verify(a.package)
    if m['signerSha256']!=a.expected_signer: raise ValueError('Unexpected signer')
    if not a.publish:
        print('Verification passed; no publication requested.');return
    ROOT.mkdir(mode=0o755,exist_ok=True)
    with (ROOT/'.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        pin=ROOT/'signer.sha256';current=ROOT/'current.json';dest=ROOT/str(m['versionCode'])
        if pin.exists() and pin.read_text().strip()!=a.expected_signer: raise ValueError('Persistent signer cannot change')
        if current.exists() and json.loads(current.read_text())['versionCode']>=m['versionCode']: raise ValueError('Version must increase')
        if dest.exists(): raise ValueError('Immutable release directory already exists')
        with tempfile.TemporaryDirectory(prefix='.staging-',dir=ROOT) as temp:
            staging=Path(temp)/'version';staging.mkdir(mode=0o755)
            shutil.copyfile(a.package/'traksos-mini.apk',staging/'traksos-mini.apk')
            shutil.copyfile(a.package/'manifest.json',staging/'manifest.json')
            for path in staging.iterdir(): path.chmod(0o644)
            if verify(staging)!=m: raise ValueError('Staged package mismatch')
            os.rename(staging,dest)
        if not pin.exists(): atomic_write(pin,(a.expected_signer+'\n').encode())
        atomic_write(current,(json.dumps(m,separators=(',',':'))+'\n').encode())
        print('Pilot channel published locally; verify public HTTPS before distribution.')
if __name__=='__main__': main()
