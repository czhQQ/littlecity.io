"""Keep the first phone-tested Little City bundle intact and add the TapTap H5 host."""

import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path, PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


HOST = Path(__file__).resolve().parent
DIST = HOST.parent / 'taptap-h5-dist'
BASELINE_SHA256 = 'c0e6fae49bd6344a311689692e2ea6b789ee0b1bb4e7d77f55b9406b05e5c60e'
COMPAT_SCRIPT = b'<script src="./compat.js" defer></script>'
BRIDGE_SCRIPT = b'<script src="./bridge.js" defer></script>'
CHANGED = {'index.html', 'compat.js', 'bridge.js'}


def original_files(source):
    blob = source.read_bytes()
    if sha256(blob).hexdigest() != BASELINE_SHA256:
        raise ValueError('The ZIP does not match the first successful Xiaohongshu phone preview.')
    with ZipFile(BytesIO(blob)) as archive:
        files = {entry.filename: archive.read(entry) for entry in archive.infolist() if not entry.is_dir()}
    return files


def add_bridge(original):
    site = original.copy()
    if site['index.html'].count(COMPAT_SCRIPT) != 1 or 'bridge.js' in site:
        raise ValueError('Unexpected baseline script order.')
    site['index.html'] = site['index.html'].replace(COMPAT_SCRIPT, COMPAT_SCRIPT + b'\n  ' + BRIDGE_SCRIPT)
    site['compat.js'] = site['compat.js'].replace('请更新小红书'.encode(), '请更新 TapTap'.encode())
    site['bridge.js'] = (HOST / 'bridge.js').read_bytes()
    return site


def package(site, original):
    DIST.mkdir(parents=True, exist_ok=True)
    candidate = DIST / 'game.pending.zip'
    result = DIST / 'game.zip'
    with ZipFile(candidate, 'w') as archive:
        for name, content in sorted(site.items()):
            entry = ZipInfo(str(PurePosixPath('game') / name))
            archive.writestr(entry, content, compress_type=ZIP_DEFLATED, compresslevel=6)
    with ZipFile(candidate) as archive:
        if archive.testzip() is not None or set(archive.namelist()) != {'game/' + name for name in site}:
            raise ValueError('Invalid TapTap H5 package.')
        for name in set(original) - CHANGED:
            if archive.read('game/' + name) != original[name]:
                raise ValueError(f'Original game file changed: {name}')
    candidate.replace(result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path, help='Original Little-City-XHS-local.zip used in the first phone preview')
    args = parser.parse_args()
    original = original_files(args.baseline)
    site = add_bridge(original)
    result = package(site, original)
    preview = DIST / 'preview'
    for name, content in site.items():
        destination = preview / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(content)
    print(f'{result} ({len(site)} files, {result.stat().st_size:,} bytes)')
    print(f'Original app.js SHA-256 {sha256(site["app.js"]).hexdigest()}')


if __name__ == '__main__':
    main()
