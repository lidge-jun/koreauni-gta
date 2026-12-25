"""Encodes the rendered WAV files to Ogg Opus and writes the manifest.
blender -b --python src/audio/synth/encode.py -- <wav dir> <public/assets/audio>"""
import aud, hashlib, json, os, shutil, sys

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
for old in os.listdir(out):
    os.remove(os.path.join(out, old))
entries = []


def entry(name, kind, file):
    data = open(os.path.join(out, file), 'rb').read()
    entries.append(dict(id=f'audio.{name}', lane='audio', url=f'assets/audio/{file}', type=kind, bytes=len(data), sha256=hashlib.sha256(data).hexdigest(),
                        licence='project-original', author='project (synthesised by src/audio/synth)', sourceUrl=None, attribution=None, modified=False))


for f in sorted(os.listdir(src)):
    if not f.endswith('.wav'):
        continue
    name = f[:-4]
    sound = aud.Sound(os.path.join(src, f))
    rate, channels = sound.specs
    music = name.startswith(('music_', 'radio_', 'sting_', 'ident_'))
    kbps = 128 if music else 160 if name == 'shots' else 112 if channels == 2 else 80
    target = os.path.join(out, name + '.ogg')
    sound.write(target, 48000, aud.CHANNELS_STEREO if channels == 2 else aud.CHANNELS_MONO, aud.FORMAT_FLOAT32, aud.CONTAINER_OGG, aud.CODEC_OPUS, kbps * 1000, 4096)
    a, b = sound.length, aud.Sound(target).length
    print(f'{name}: {a} -> {b} samples, {os.path.getsize(target) // 1024} KiB', flush=True)
    if abs(a - b) > 4096:
        raise SystemExit(f'{name}: the encoded file has a different length')
    entry(name, 'audio', name + '.ogg')
shutil.copy(os.path.join(src, 'sounds.json'), os.path.join(out, 'sounds.json'))
entry('sounds', 'json', 'sounds.json')
json.dump(entries, open(os.path.join(out, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
print('total', sum(e['bytes'] for e in entries) // 1024, 'KiB')
