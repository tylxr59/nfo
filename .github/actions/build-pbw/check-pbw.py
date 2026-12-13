"""Check the actual release payload, including the resource table overhead."""
import json
import zipfile
from pathlib import Path

package = json.loads(Path('package.json').read_text())
with zipfile.ZipFile('build/nfo.pbw') as pbw:
    info = json.loads(pbw.read('appinfo.json'))
    if (info['versionLabel'] != package['version'] or
            info['uuid'] != package['pebble']['uuid'] or
            info['targetPlatforms'] != ['emery'] or not info['watchapp']['watchface']):
        raise SystemExit('Unexpected PBW metadata')
    if set(info['messageKeys']) != set(package['pebble']['messageKeys']):
        raise SystemExit('Stale AppMessage keys. Run npm run clean before rebuilding.')
    if pbw.testzip():
        raise SystemExit('Invalid PBW archive')
    size = pbw.getinfo('emery/app_resources.pbpack').file_size
    print(f'{size} of 262144 resource bytes used')
    if size > 256 * 1024:
        raise SystemExit('Appstore resource ceiling exceeded')
