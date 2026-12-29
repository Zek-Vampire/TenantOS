import {it, expect} from 'vitest';
import {accentInk} from '../src/utils/branding.js';

function light(hex) {
  return hex.slice(1).match(/../g).reduce((sum, pair, i) => {
    const v = parseInt(pair,16)/255;
    return sum + [0.2126,0.7152,0.0722][i] * (v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
  }, 0);
}
it.each(['#ffffff','#000000','#ffff00','#777777','#4f46e5','#0f766e'])('keeps %s ink readable on both canvases', hex => {
  for (const dark of [true,false]) {
    const ink = light(accentInk(hex, dark));
    const canvas = light(dark ? '#18181b' : '#f3f5f9');
    expect((Math.max(ink,canvas)+.05)/(Math.min(ink,canvas)+.05)).toBeGreaterThanOrEqual(4.5);
  }
});
