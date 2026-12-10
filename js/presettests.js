// js/presettests.js: the AI Test grades of the sample planes, shipped with the game so a player opening a sample
// sees its Waves / Duels grades at once instead of testing them all (feedback 2026-12). Keyed like Save.data.planeTests
// (planetest.js planeKey); a sample changed by even one part has another key and shows "-" again.
//
// Made by running the hangar's own AI test on each sample in Chrome with the real three.js (the test is seeded, so the
// same plane always gets the same result there). Only valid for test version `v`: when planetest.js TEST_VERSION goes
// up, these are ignored (the samples show "-" again) until they are made again; test/feedback.mjs fails until then.

export const PRESET_TESTS = {
  v: 8,
  tests: {
    'a10fc9fa': { wave: 10.7, waveGrade: 'C', share: 0.45, duelGrade: 'B' },   // Stock Fighter
    '1e73fcba': { wave: 6.7, waveGrade: 'D', share: 0.325, duelGrade: 'C' },   // Interceptor
    '61ec21a9': { wave: 18.7, waveGrade: 'A', share: 0.925, duelGrade: 'SS' },   // Gunship
    'c5cd2ee5': { wave: 12, waveGrade: 'C', share: 0.263, duelGrade: 'C' },   // Prop Trainer
    '8a1733c4': { wave: 13, waveGrade: 'B', share: 0.4, duelGrade: 'C' },   // Biplane
    '86055979': { wave: 15.3, waveGrade: 'B', share: 0.35, duelGrade: 'C' },   // Missile Boat
    '5993e391': { wave: 14.3, waveGrade: 'B', share: 0.863, duelGrade: 'S' },   // Flying Fortress
    '8867eb7a': { wave: 11.7, waveGrade: 'C', share: 0.713, duelGrade: 'A' },   // Strike Fighter
    'bf4764ea': { wave: 14.7, waveGrade: 'B', share: 0.5, duelGrade: 'B' },   // Long-Wing Scout
    'fcd9c4d3': { wave: 15, waveGrade: 'B', share: 0.288, duelGrade: 'C' },   // Delta Dart
    'a96391fc': { wave: 10.3, waveGrade: 'C', share: 0.538, duelGrade: 'B' },   // Railhawk
    'fea93ca2': { wave: 21, waveGrade: 'A', share: 0.45, duelGrade: 'B' },   // Razorback
    'fcf5ecbe': { wave: 12.7, waveGrade: 'C', share: 0.2, duelGrade: 'D' },   // Aerobat
    '52a950d5': { wave: 21, waveGrade: 'A', share: 0.45, duelGrade: 'B' },   // Lancer
    'd3d68f34': { wave: 15, waveGrade: 'B', share: 0.3, duelGrade: 'C' },   // Longbow
    'ffbecb70': { wave: 10.7, waveGrade: 'C', share: 0.4, duelGrade: 'C' },   // Swordfish
  },
};
