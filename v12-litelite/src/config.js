// v12-litelite settings. Fixed: the page has no interface.
import { meters } from './model.js';

export const meter = meters.findIndex(m => m.label === '12/3');
// Front to back. Each starts on the opposite side to the one before: left, right, left …
export const rhythms = ['3 3 3 3', '4 4 4', '5 3 4', '2 6 4', '1 5 5 1', '3 3 2 2 2', '2 4 1 5'];
// v12-lite defaults, with spectrum opacity at two thirds (.05 -> .0333). Curves: 0.6 black +
// 0.4 random colour (tint), a new random colour every three cycles. Transparent background.
export const state = { brightness: .3, opacity: .05 * 2 / 3, spread: 280, softness: 1, resolution: .1, pz: .8, random: true, tint: .4, colorSeed: 0, invert: true, transparent: true };
// Point spacing taken from the Houdini curves (154 points over a 12-beat curve): about 0.123
// units, i.e. 153–155 points per curve, never more than 160.
export const spacing = 6 * Math.PI / 153, maxPoints = 160;
