#!/usr/bin/env python3
"""Read-only public HTTPS acceptance for the pilot release. No credentials or upload."""
import argparse,hashlib,json,re,subprocess,tempfile,urllib.request
from pathlib import Path
ORIGIN='https://traksos.ru'
MAX=200*1024*1024
HEX=re.compile(r'[a-f0-9]{64}\Z')
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
def fetch(path):
    if not path.startswith('/') or path.startswith('//'): raise ValueError('Unsafe path')
    request=urllib.request.Request(ORIGIN+path,headers={'Accept-Encoding':'identity','User-Agent':'TrakSOS pilot acceptance/1'})
    return urllib.request.build_opener(NoRedirect()).open(request,timeout=30)
def check(version,signer):
    if not HEX.fullmatch(signer): raise ValueError('Expected signer pin required')
    with fetch('/api/mini/pilot-release') as r:
        raw=r.read(4097)
        if len(raw)>4096: raise ValueError('Manifest too large')
        m=json.loads(raw)
    if m.get('available') is not True or m.get('channel')!='pilot' or m.get('packageName')!='ru.traksos.minidiagnostic' or m.get('versionCode')!=version or m.get('signerSha256')!=signer:
        raise ValueError('Published version or signer differs')
    path=f'/downloads/mini/pilot/{version}/traksos-mini.apk'
    size=m.get('size');sha=m.get('sha256');name=m.get('versionName')
    if m.get('path')!=path or type(size) is not int or not 1<=size<=MAX or not isinstance(sha,str) or not HEX.fullmatch(sha) or not isinstance(name,str) or not re.fullmatch(r'[A-Za-z0-9._-]{1,48}',name): raise ValueError('Invalid manifest')
    with tempfile.TemporaryDirectory(prefix='mini-public-acceptance-') as tmp:
        apk=Path(tmp)/'candidate.apk';h=hashlib.sha256();count=0
        with fetch(path) as r, apk.open('wb') as f:
            if r.headers.get_content_type()!='application/vnd.android.package-archive': raise ValueError('Not an APK response')
            if r.headers.get('Content-Length')!=str(size): raise ValueError('Content length mismatch')
            while chunk:=r.read(65536):
                count+=len(chunk)
                if count>size: raise ValueError('APK exceeds manifest size')
                h.update(chunk);f.write(chunk)
        if count!=size or h.hexdigest()!=sha: raise ValueError('Public APK hash mismatch')
        cert=subprocess.check_output(['apksigner','verify','--print-certs',str(apk)],text=True,stderr=subprocess.STDOUT)
        digests=re.findall(r'^Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$',cert,re.M)
        if len(digests)!=1 or digests[0].lower()!=signer: raise ValueError('Downloaded signer mismatch')
        badging=subprocess.check_output(['aapt','dump','badging',str(apk)],text=True)
        line=next((x for x in badging.splitlines() if x.startswith('package: ')),'')
        for k,v in [('name','ru.traksos.minidiagnostic'),('versionCode',str(version)),('versionName',name)]:
            if not re.search(r'\b'+k+"='"+re.escape(v)+"'",line): raise ValueError('Downloaded identity mismatch')
        if 'application-debuggable' in badging: raise ValueError('Debuggable APK')
    return {'versionCode':version,'versionName':name,'sha256':sha,'signerSha256':signer,'size':size,'downloadUrl':ORIGIN+path,'verified':True}
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--version',type=int,required=True)
    p.add_argument('--expected-signer',required=True)
    a=p.parse_args()
    if not 3<=a.version<=2147483647: p.error('Invalid version')
    print(json.dumps(check(a.version,a.expected_signer),indent=2))
