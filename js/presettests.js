// js/presettests.js: the AI Test grades of the 10 sample planes, shipped with the game so a player opening a sample
// sees its Waves / Duels grades at once instead of testing all 10 (feedback 2026-12). Keyed like Save.data.planeTests
// (planetest.js planeKey); a sample changed by even one part has another key and shows "-" again.
//
// Made by running the hangar's own AI test on each sample in Chrome with the real three.js (the test is seeded, so the
// same plane always gets the same result there). Only valid for test version `v`: when planetest.js TEST_VERSION goes
// up, these are ignored (the samples show "-" again) until they are made again; test/feedback.mjs fails until then.

export const PRESET_TESTS = {
  v: 6,
  tests: {
    'a10fc9fa': { wave: 14.3, waveGrade: 'B', share: 0.45, duelGrade: 'B' },   // Stock Fighter
    '1e73fcba': { wave: 7, waveGrade: 'D', share: 0.288, duelGrade: 'C' },   // Interceptor
    '61ec21a9': { wave: 21.3, waveGrade: 'A', share: 0.988, duelGrade: 'SSS' },   // Gunship
    'c5cd2ee5': { wave: 12, waveGrade: 'C', share: 0.263, duelGrade: 'C' },   // Prop Trainer
    '8a1733c4': { wave: 12, waveGrade: 'C', share: 0.363, duelGrade: 'C' },   // Biplane
    '86055979': { wave: 15.7, waveGrade: 'B', share: 0.375, duelGrade: 'C' },   // Missile Boat
    '5993e391': { wave: 14.7, waveGrade: 'B', share: 0.825, duelGrade: 'S' },   // Flying Fortress
    '8867eb7a': { wave: 13.3, waveGrade: 'B', share: 0.713, duelGrade: 'A' },   // Strike Fighter
    'bf4764ea': { wave: 17, waveGrade: 'A', share: 0.525, duelGrade: 'B' },   // Long-Wing Scout
    'fcd9c4d3': { wave: 14.3, waveGrade: 'B', share: 0.325, duelGrade: 'C' },   // Delta Dart
  },
};
