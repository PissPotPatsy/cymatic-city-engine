// The voices of a city in the order they settle (Phase 9g, 9h), and the check that each of them lays streets.
// Pure and plain: a profile's or a layout's meta in, plain data out.
import { DM } from './detmath.js';

// The voices a street's or a building's `era` counts through: the chord's; in a megastructure with a shell chord,
// the interior's voices first and the shell's after them; null for a city of one plain frequency.
export function eraVoices(meta) {
  const chord = Array.isArray(meta.chord) && meta.chord.length ? meta.chord : null;
  if (!meta.shellChord) return chord && chord.length > 1 ? chord : null;
  return [...(chord ?? [{ hz: meta.frequency, weight: 1 }]), ...meta.shellChord];
}

// Kilometres of street each voice laid. Chords of up to three voices report nothing (they keep the bytes
// they had before Phase 9), so this is asked for four voices or more, and for every city with a shell chord.
export const VOICES_REPORTED_FROM = 4;
export function voiceStreetKm(roads, voices) {
  const m = new Array(voices.length).fill(0);
  for (const r of roads) if (r.era != null) m[r.era] += DM.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1], r.b[2] - r.a[2]);
  return m.map((x) => x / 1000);
}
// A voice without streets is reported by name. It is a warning, not a failure: a voice this faint moves the plate
// less than its neighbours everywhere, and a city that paved for it would not follow the plate.
export function voiceCheck(voices, km) {
  const silent = km.flatMap((x, i) => (x > 0 ? [] : [`voice ${i + 1} (${+voices[i].hz.toFixed(2)} Hz) is silent`]));
  return {
    id: 'voice-streets', label: 'Voices that lay streets',
    value: `${km.length - silent.length} of ${km.length}${silent.length ? `: ${silent.join(', ')}` : `, the least ${Math.min(...km).toFixed(1)} km`}`,
    status: silent.length ? 'warn' : 'pass',
    basis: 'Streets each voice lays on the plan, where its envelope is within 15 % of the strongest; a silent voice is too faint to win any ground: raise its weight, or lower the others\'',
  };
}
