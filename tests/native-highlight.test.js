import test from 'node:test';
import assert from 'node:assert/strict';
import { locateHighlight } from '../pdf/native-highlight.js';

function image() {
  return { width: 100, height: 80, data: new Uint8ClampedArray(100 * 80 * 4).fill(255) };
}
function paint(image, left, top, right, bottom) {
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    image.data.set([155, 195, 220, 255], (y * image.width + x) * 4);
  }
}
const clip = { left: 20, top: 10, right: 100, bottom: 80 };

test('anchors at the bottom center of a highlighted word', () => {
  const before = image(), after = image();
  paint(after, 40, 25, 60, 35);
  assert.deepEqual(locateHighlight(after, before, clip), {
    x: 50, y: 36, left: 40, top: 25, right: 60, bottom: 35
  });
});

test('ignores unchanged blue artwork, sidebar selections and tooltip pixels', () => {
  const before = image(), after = image();
  paint(before, 70, 50, 90, 70); paint(after, 70, 50, 90, 70);
  paint(after, 0, 20, 10, 60);
  paint(after, 30, 15, 40, 25);
  paint(after, 45, 35, 55, 45);
  const position = locateHighlight(after, before, clip, { left: 30, top: 15, right: 40, bottom: 25 });
  assert.equal(position.x, 50);
  assert.equal(position.y, 46);
});

test('positions below the entire multiline selection, and rejects empty differences', () => {
  const before = image(), after = image();
  assert.equal(locateHighlight(after, before, clip), null);
  paint(after, 30, 20, 80, 30); paint(after, 30, 35, 60, 45);
  assert.equal(locateHighlight(after, before, clip).y, 46);
});
