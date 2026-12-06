#!/usr/bin/env python3
"""Scan an APK's dex for framework classes/methods newer than the camera's API level.

Lint's NewApi check only covers our own sources; this also covers bundled libraries
(NanoHTTPD, OpenMemories-Framework), which would otherwise crash on the camera with
NoSuchMethodError / NoClassDefFoundError.

usage: check-api-level.py <apk> [min_api=10]
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile

if os.name == 'nt':
    default_sdk = os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Android', 'Sdk')
else:
    default_sdk = os.path.expanduser('~/Library/Android/sdk')
sdk = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or default_sdk
apk = sys.argv[1]
min_api = int(sys.argv[2]) if len(sys.argv) > 2 else 10

def version_key(name):
    return [int(x) for x in re.findall(r'\d+', name)]

# Numeric order (so 36.0.0 > 9.0.0), and only plain "android-NN" platforms ("android-36.1" or
# code-named previews would otherwise break int())
build_tools = sorted(os.listdir(os.path.join(sdk, 'build-tools')), key=version_key)[-1]
platform = sorted((p for p in os.listdir(os.path.join(sdk, 'platforms')) if re.match(r'android-\d+$', p)),
                  key=version_key)[-1]
dexdump = os.path.join(sdk, 'build-tools', build_tools, 'dexdump' + ('.exe' if os.name == 'nt' else ''))
api_xml = os.path.join(sdk, 'platforms', platform, 'data', 'api-versions.xml')

classes, methods, fields = {}, {}, {}
for c in ET.parse(api_xml).getroot().iter('class'):
    cname = c.get('name')
    since = int(c.get('since', '1'))
    classes[cname] = since
    for m in c.iter('method'):
        methods[(cname, m.get('name'))] = int(m.get('since', since))
    for f in c.iter('field'):
        fields[(cname, f.get('name'))] = int(f.get('since', since))

# Dump the .dex files extracted from the APK: on Windows dexdump cannot read an APK
# directly (mmap error) and printed nothing, which used to pass as "0 references".
tmp = tempfile.mkdtemp(prefix='check-api-level-')
try:
    with zipfile.ZipFile(apk) as z:
        dex_names = [n for n in z.namelist() if re.match(r'classes\d*\.dex$', n)]
        for n in dex_names:
            z.extract(n, tmp)
    if not dex_names:
        sys.exit('no classes.dex in %s' % apk)
    parts = []
    for n in dex_names:
        r = subprocess.run([dexdump, '-d', os.path.join(tmp, n)], capture_output=True,
                           encoding='utf-8', errors='replace')
        if r.returncode != 0 or not r.stdout.strip():
            sys.exit('dexdump failed on %s (exit %d): %s' % (n, r.returncode, r.stderr.strip()[-500:]))
        parts.append(r.stdout)
    out = '\n'.join(parts)
finally:
    shutil.rmtree(tmp, ignore_errors=True)

# invoke-*/sget/iget lines end with e.g. "Ljava/nio/charset/StandardCharsets;.UTF_8:Ljava/nio/charset/Charset;"
# or "Ljava/lang/String;.isEmpty:()Z"
ref = re.compile(r'(?:invoke-\S+|[si]get\S*|[si]put\S*|new-instance|const-class|check-cast|instance-of)\s.*?\b(L[\w/$]+;)(?:\.([\w<>$]+):(\S+))?')
problems = {}
checked = 0
for line in out.splitlines():
    m = ref.search(line)
    if not m:
        continue
    cls = m.group(1)[1:-1]
    if not (cls.startswith('java/') or cls.startswith('javax/') or cls.startswith('android/')
            or cls.startswith('org/json/') or cls.startswith('org/xml/') or cls.startswith('org/w3c/')):
        continue
    checked += 1
    if cls not in classes:
        problems[cls] = 'unknown class'
        continue
    level = classes[cls]
    what = cls
    name, sig = m.group(2), m.group(3)
    if name:
        key = (cls, name + sig) if sig.startswith('(') else (cls, name)
        table = methods if sig.startswith('(') else fields
        # method may be inherited; only judge the ones declared on this class
        if key in table:
            level = table[key]
            what = cls + '.' + key[1]
    if level > min_api:
        problems[what] = 'API %d' % level

# Any real app calls the framework thousands of times; none means the dump was not read.
if checked == 0:
    sys.exit('no framework references found in the dex dump: the check did not run')

for what, why in sorted(problems.items()):
    print('%-10s %s' % (why, what))
print('%d framework reference(s) checked, %d above API %d' % (checked, len(problems), min_api), file=sys.stderr)
sys.exit(1 if problems else 0)
