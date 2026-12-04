#!/usr/bin/env bash
# Run only on a trusted signing host. Never put signing keys in artifacts.
set -Eeuo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."
fail(){ echo "ERROR: $*" >&2; exit 1; }
[[ $# == 1 ]] || fail "Usage: bash tools/prepare_pilot_release.sh /absolute/private/output-directory"
out="$1"
[[ "$out" == /* && ! -e "$out" ]] || fail "Output must be an unused absolute directory"
for v in TRAKSOS_MINI_KEYSTORE TRAKSOS_MINI_STORE_PASSWORD TRAKSOS_MINI_KEY_ALIAS TRAKSOS_MINI_KEY_PASSWORD TRAKSOS_MINI_VERSION_CODE TRAKSOS_MINI_VERSION_NAME TRAKSOS_MINI_REPAIR_PUBLIC_KEY TRAKSOS_MINI_FOUNDER_PUBLIC_KEY TRAKSOS_MINI_SIGNER_SHA256; do
  [[ -n "${!v:-}" ]] || fail "Missing $v"
done
[[ "$TRAKSOS_MINI_SIGNER_SHA256" =~ ^[0-9a-f]{64}$ ]] || fail "Pin the persistent signer first"
[[ "$TRAKSOS_MINI_VERSION_CODE" =~ ^[1-9][0-9]{0,9}$ ]] || fail "Bad versionCode"
(( TRAKSOS_MINI_VERSION_CODE >= 3 && TRAKSOS_MINI_VERSION_CODE <= 2147483647 )) || fail "Bad versionCode"
[[ "$TRAKSOS_MINI_VERSION_NAME" =~ ^[A-Za-z0-9._-]{1,48}$ ]] || fail "Bad versionName"
[[ -f "$TRAKSOS_MINI_KEYSTORE" && "$TRAKSOS_MINI_KEYSTORE" == /* ]] || fail "Use absolute existing private keystore path"
for cmd in apksigner aapt python3; do command -v "$cmd" >/dev/null || fail "Missing Android tool $cmd"; done
export TRAKSOS_MINI_PILOT_BUILD=true
# The owner-only permanent pilot must never be shipped without activation.
export TRAKSOS_MINI_FOUNDER_REQUIRED=true
export TRAKSOS_MINI_API_URL=https://traksos.ru
gradle_cmd=gradle
[[ ! -x ./gradlew ]] || gradle_cmd=./gradlew
"$gradle_cmd" --no-daemon :app:testDebugUnitTest :app:assembleRelease
apk=app/build/outputs/apk/release/app-release.apk
[[ -s "$apk" ]] || fail "Signed release APK missing"
python3 tools/apk_security_review.py "$apk" --expected-signer-sha256 "$TRAKSOS_MINI_SIGNER_SHA256"
python3 tools/verify_source_manifest.py "$apk"
# Unlicensed third-party reference photographs belong to debug review only.
# Reject any named module photo asset accidentally included in the release.
python3 - "$apk" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as apk:
    if any(n.startswith("res/") and n.rsplit("/",1)[-1].startswith("module_") and n.endswith(".webp") for n in apk.namelist()):
        raise SystemExit("Internal reference photo included in signed release")
PY
python3 - "$apk" "$out" <<'PY'
import os,sys,subprocess,re,hashlib,json,pathlib,shutil
apk,out=map(pathlib.Path,sys.argv[1:])
badging=subprocess.check_output(['aapt','dump','badging',str(apk)],text=True)
line=next((x for x in badging.splitlines() if x.startswith('package: ')),'')
code=os.environ['TRAKSOS_MINI_VERSION_CODE'];name=os.environ['TRAKSOS_MINI_VERSION_NAME']
for key,value in [('name','ru.traksos.minidiagnostic'),('versionCode',code),('versionName',name)]:
    if not re.search(r"\b"+key+r"='"+re.escape(value)+r"'",line): raise SystemExit('APK package/version mismatch')
if 'application-debuggable' in badging: raise SystemExit('Debuggable APK rejected')
size=apk.stat().st_size
if not 1<=size<=200*1024*1024: raise SystemExit('APK size invalid')
digest=hashlib.sha256(apk.read_bytes()).hexdigest()
manifest=dict(available=True,channel='pilot',versionCode=int(code),versionName=name,packageName='ru.traksos.minidiagnostic',
              path=f'/downloads/mini/pilot/{code}/traksos-mini.apk',sha256=digest,signerSha256=os.environ['TRAKSOS_MINI_SIGNER_SHA256'],size=size)
out.mkdir(mode=0o700,parents=False,exist_ok=False)
shutil.copyfile(apk,out/'traksos-mini.apk')
(out/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=True)+'\n')
print('Prepared signed pilot package; not published.')
PY
