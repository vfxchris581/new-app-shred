"""Validate exported files with independent third-party parsers.

GP5  -> PyGuitarPro (parse, compare every note, then re-write and re-parse)
MusicXML -> music21 (parse, compare pitches and string/fret indications)
MIDI -> mido (parse, compare note-on pitches)
"""
import json, sys, os
import guitarpro
import music21
import mido

d = sys.argv[1] if len(sys.argv) > 1 else 'out/fixtures'
manifest = json.load(open(os.path.join(d, 'manifest.json')))
fail = 0

def check(cond, msg):
    global fail
    if not cond:
        fail += 1
        print('FAIL', msg)

for item in manifest:
    name, exp = item['name'], item['notes']
    # ---- GP5 via PyGuitarPro
    song = guitarpro.parse(os.path.join(d, name + '.gp5'))
    check(song.version.startswith('FICHIER GUITAR PRO v5'), name + ' version')
    check(song.tempo == item['tempo'], f"{name} tempo {song.tempo}")
    tr = song.tracks[0]
    check([s.value for s in tr.strings] == item['tuning'], f"{name} tuning {[s.value for s in tr.strings]}")
    check(len(tr.measures) == item['bars'], f"{name} bars {len(tr.measures)}")
    hdr = tr.measures[0].header.timeSignature
    check([hdr.numerator, hdr.denominator.value] == item['timeSignature'], f"{name} time sig")
    beats = [b for m in tr.measures for b in m.voices[0].beats]
    check(len(beats) == len(exp), f"{name} beat count {len(beats)} vs {len(exp)}")
    for i, (b, e) in enumerate(zip(beats, exp)):
        n = b.notes[0]
        check(n.string == e['string'] and n.value == e['fret'], f"{name}#{i} string/fret {n.string}/{n.value} vs {e['string']}/{e['fret']}")
        check(b.duration.value == e['value'], f"{name}#{i} duration {b.duration.value} vs {e['value']}")
        if e['tuplet']:
            check(b.duration.tuplet.enters == e['tuplet'], f"{name}#{i} tuplet {b.duration.tuplet.enters}")
        if e['pick']:
            want = guitarpro.BeatStrokeDirection.down if e['pick'] == 'D' else guitarpro.BeatStrokeDirection.up
            check(b.effect.pickStroke == want, f"{name}#{i} pick {b.effect.pickStroke}")
        if e['tap']:
            check(b.effect.slapEffect == guitarpro.SlapEffect.tapping, f"{name}#{i} tap")
        if e['bend']:
            check(n.effect.bend is not None and n.effect.bend.points[-1].value == e['bend'] * 2, f"{name}#{i} bend")
        nxt = exp[i + 1] if i + 1 < len(exp) else None
        want_h = bool(nxt and nxt['legato'] and nxt['string'] == e['string'])
        check(n.effect.hammer == want_h, f"{name}#{i} hammer {n.effect.hammer} vs {want_h}")
    # Re-write with PyGuitarPro and parse again (proves the structure is fully consistent).
    tmp = os.path.join(d, name + '.rewrite.gp5')
    guitarpro.write(song, tmp)
    again = guitarpro.parse(tmp)
    check(len([b for m in again.tracks[0].measures for b in m.voices[0].beats]) == len(exp), name + ' rewrite')

    # ---- MusicXML via music21
    sc = music21.converter.parse(os.path.join(d, name + '.musicxml'))
    ns = [n for n in sc.recurse().notes]
    check(len(ns) == len(exp), f"{name} musicxml note count {len(ns)}")
    for i, (n, e) in enumerate(zip(ns, exp)):
        check(n.pitch.midi == e['midi'], f"{name}#{i} musicxml pitch {n.pitch.midi} vs {e['midi']}")
        strs = [a for a in n.articulations if isinstance(a, music21.articulations.StringIndication)]
        frets = [a for a in n.articulations if isinstance(a, music21.articulations.FretIndication) and not isinstance(a, getattr(music21.articulations, 'FretTap', ())) and a.number is not None]
        check(strs and strs[0].number == e['string'], f"{name}#{i} musicxml string")
        check(frets and frets[0].number == e['fret'], f"{name}#{i} musicxml fret")
    total_q = sum(float(n.quarterLength) for n in sc.recurse().notesAndRests)
    check(abs(total_q - item['bars'] * item['timeSignature'][0]) < 1e-6, f"{name} musicxml length {total_q}")

    # ---- MIDI via mido
    mf = mido.MidiFile(os.path.join(d, name + '.mid'))
    ons = [m.note for m in mf.tracks[1] if m.type == 'note_on' and m.velocity > 0]
    check(ons == [e['midi'] for e in exp], f"{name} midi pitches")

print(f"Validated {len(manifest)} licks; failures: {fail}")
sys.exit(1 if fail else 0)
