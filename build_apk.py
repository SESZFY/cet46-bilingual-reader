import os, sys, zlib, struct, shutil, subprocess, zipfile, tempfile

PROJECT_DIR = os.path.dirname(os.path.abspath(__file__))
SDK_DIR = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or r'D:\大肥鱼的实验室\android-sdk'
BUILD_TOOLS = os.path.join(SDK_DIR, 'build-tools', '34.0.0')
ANDROID_JAR_SRC = os.path.join(SDK_DIR, 'platforms', 'android-34', 'android.jar')
JDK_BIN = os.path.join(os.environ.get('JAVA_HOME') or r'C:\Program Files\Eclipse Adoptium\jdk-17.0.18.8-hotspot', 'bin')

AAPT = os.path.join(BUILD_TOOLS, 'aapt.exe')
D8 = os.path.join(BUILD_TOOLS, 'd8.bat')
ZIPALIGN = os.path.join(BUILD_TOOLS, 'zipalign.exe')
APKSIGNER = os.path.join(BUILD_TOOLS, 'apksigner.bat')
JAVAC = os.path.join(JDK_BIN, 'javac.exe')
KEYTOOL = os.path.join(JDK_BIN, 'keytool.exe')

KEYSTORE_PERSIST = os.path.join(PROJECT_DIR, 'cet6-release.keystore')
KEYSTORE_PASS = os.environ.get('CET_KEYSTORE_PASS', 'cet6reader123')

def run(cmd, env=None, cwd=None):
    print('>>', ' '.join(cmd), flush=True)
    res = subprocess.run(cmd, env=env, cwd=cwd, capture_output=True, text=True)
    if res.stdout:
        print(res.stdout, flush=True)
    if res.returncode != 0:
        if res.stderr:
            print('STDERR:', res.stderr, flush=True)
        sys.exit(res.returncode)

def make_png_icon(path, size=192):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    raw = bytearray()
    cx, cy = size / 2.0, size / 2.0
    rad = size * 0.22
    for y in range(size):
        raw.append(0)
        for x in range(size):
            dx = max(0.0, abs(x - cx) - (size / 2.0 - rad))
            dy = max(0.0, abs(y - cy) - (size / 2.0 - rad))
            in_sq = (dx * dx + dy * dy) <= (rad * rad)
            if not in_sq:
                raw.extend((0, 0, 0, 0))
                continue
            r, g, b, a = (9, 60, 52, 255) if y > size * 0.52 else (14, 79, 68, 255)
            nx, ny = x / size, y / size
            if 0.22 <= nx <= 0.49 and 0.28 <= ny <= 0.70:
                r, g, b = 255, 254, 251
                if 0.28 <= nx <= 0.44 and (0.37 <= ny <= 0.40 or 0.46 <= ny <= 0.49 or 0.55 <= ny <= 0.58):
                    r, g, b = 8, 102, 87
            elif 0.51 <= nx <= 0.78 and 0.28 <= ny <= 0.70:
                r, g, b = 216, 238, 231
                if 0.56 <= nx <= 0.72 and (0.37 <= ny <= 0.40 or 0.46 <= ny <= 0.49):
                    r, g, b = 14, 67, 57
                if ((nx - 0.64) ** 2 + (ny - 0.58) ** 2) <= (0.06 ** 2):
                    r, g, b = 246, 220, 141
            raw.extend((r, g, b, a))

    def chunk(tag, data):
        c = tag + data
        return struct.pack('>I', len(data)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)

    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)

def main():
    env = os.environ.copy()
    env['JAVA_HOME'] = os.path.dirname(JDK_BIN)
    env['PATH'] = JDK_BIN + os.pathsep + env.get('PATH', '')

    # Ensure fallback PNG icon exists in project
    make_png_icon(os.path.join(PROJECT_DIR, 'res', 'mipmap-xxxhdpi', 'ic_launcher.png'), 192)

    # Use pure ASCII staging dir because Windows aapt2.exe dislikes non-ASCII paths
    stage = os.path.join(tempfile.gettempdir(), 'cet6_apk_build')
    if os.path.exists(stage):
        shutil.rmtree(stage)
    os.makedirs(stage, exist_ok=True)

    shutil.copytree(os.path.join(PROJECT_DIR, 'res'), os.path.join(stage, 'res'))
    shutil.copytree(os.path.join(PROJECT_DIR, 'assets'), os.path.join(stage, 'assets'))
    shutil.copytree(os.path.join(PROJECT_DIR, 'src'), os.path.join(stage, 'src'))
    shutil.copy2(os.path.join(PROJECT_DIR, 'AndroidManifest.xml'), os.path.join(stage, 'AndroidManifest.xml'))
    android_jar = os.path.join(stage, 'android.jar')
    shutil.copy2(ANDROID_JAR_SRC, android_jar)

    out_dir = os.path.join(stage, 'out')
    gen_dir = os.path.join(out_dir, 'gen')
    cls_dir = os.path.join(out_dir, 'classes')
    dex_dir = os.path.join(out_dir, 'dex')
    for d in (out_dir, gen_dir, cls_dir, dex_dir):
        os.makedirs(d, exist_ok=True)

    # 1. Package resources + assets into base APK with aapt (-0 webm keeps audio uncompressed for AssetFileDescriptor!)
    unaligned_apk = os.path.join(out_dir, 'app-unaligned.apk')
    run([
        AAPT, 'package', '-f', '-m',
        '-0', 'webm',
        '-J', gen_dir,
        '-M', os.path.join(stage, 'AndroidManifest.xml'),
        '-S', os.path.join(stage, 'res'),
        '-A', os.path.join(stage, 'assets'),
        '-I', android_jar,
        '-F', unaligned_apk
    ], env=env, cwd=stage)

    # 3. Compile Java sources
    java_files = [os.path.join(stage, 'src', 'com', 'cet6', 'reader', 'MainActivity.java')]
    r_java = os.path.join(gen_dir, 'com', 'cet6', 'reader', 'R.java')
    if os.path.exists(r_java):
        java_files.append(r_java)
    run([
        JAVAC,
        '--release', '11',
        '-encoding', 'UTF-8',
        '-classpath', android_jar,
        '-d', cls_dir,
        *java_files
    ], env=env, cwd=stage)

    # 4. Dex classes with d8
    class_files = []
    for root, _, files in os.walk(cls_dir):
        for fn in files:
            if fn.endswith('.class'):
                class_files.append(os.path.join(root, fn))
    run([
        D8,
        '--min-api', '23',
        '--lib', android_jar,
        '--output', dex_dir,
        *class_files
    ], env=env, cwd=stage)

    # 5. Add classes.dex to APK
    dex_path = os.path.join(dex_dir, 'classes.dex')
    with zipfile.ZipFile(unaligned_apk, 'a', compression=zipfile.ZIP_DEFLATED) as zf:
        zf.write(dex_path, 'classes.dex')

    # 6. Zipalign
    aligned_apk = os.path.join(out_dir, 'app-aligned.apk')
    run([ZIPALIGN, '-f', '-p', '4', unaligned_apk, aligned_apk], env=env, cwd=stage)

    # 7. Keystore (ASCII temp copy -> persist back)
    stage_ks = os.path.join(stage, 'cet6-release.keystore')
    if os.path.exists(KEYSTORE_PERSIST):
        shutil.copy2(KEYSTORE_PERSIST, stage_ks)
    else:
        run([
            KEYTOOL, '-genkeypair', '-v',
            '-keystore', stage_ks,
            '-alias', 'cet6reader',
            '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
            '-storepass', KEYSTORE_PASS, '-keypass', KEYSTORE_PASS,
            '-dname', 'CN=CET6 Reader, OU=Mobile, O=Offline, L=Beijing, ST=Beijing, C=CN'
        ], env=env, cwd=stage)
        shutil.copy2(stage_ks, KEYSTORE_PERSIST)

    signed_stage_apk = os.path.join(out_dir, 'cet6_reader_signed.apk')
    run([
        APKSIGNER, 'sign',
        '--ks', stage_ks,
        '--ks-key-alias', 'cet6reader',
        '--ks-pass', 'pass:' + KEYSTORE_PASS,
        '--key-pass', 'pass:' + KEYSTORE_PASS,
        '--out', signed_stage_apk,
        aligned_apk
    ], env=env, cwd=stage)

    # 8. Verify signature & APK contents
    run([APKSIGNER, 'verify', '--verbose', signed_stage_apk], env=env, cwd=stage)

    # Copy signed APK to workspace (and Desktop if writable)
    dest_ws = os.path.join(PROJECT_DIR, '四六级双语点词阅读.apk')
    dest_root = r'e:\哈基米\四六级双语点词阅读.apk'
    dest_desk = r'c:\Users\HL\Desktop\四六级双语点词阅读.apk'
    for dst in (dest_ws, dest_root):
        shutil.copy2(signed_stage_apk, dst)
    try:
        shutil.copy2(signed_stage_apk, dest_desk)
    except OSError:
        pass
    # Remove old v1 filename so Desktop/workspace stay clean
    for old_p in (
        os.path.join(PROJECT_DIR, 'CET6_双语点词阅读.apk'),
        r'e:\哈基米\CET6_双语点词阅读.apk',
        r'c:\Users\HL\Desktop\CET6_双语点词阅读.apk',
        r'e:\哈基米\CET6_双语点词阅读_全内置离线版.html',
    ):
        if os.path.exists(old_p):
            os.remove(old_p)

    # Inspect APK entries
    with zipfile.ZipFile(signed_stage_apk, 'r') as zf:
        entries = zf.namelist()
        print(f'\nAPK entries ({len(entries)}):', entries)

    sz_mb = os.path.getsize(dest_desk) / 1024 / 1024
    print(f'\nSUCCESS! Signed APK delivered ({sz_mb:.2f} MB):')
    print('  -', dest_desk)
    print('  -', dest_root)

if __name__ == '__main__':
    main()
