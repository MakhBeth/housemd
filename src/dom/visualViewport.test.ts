import '../testing/domEnv';

import test from 'node:test';
import assert from 'node:assert/strict';

import { trackVisualViewport } from './visualViewport';

function fakeViewport(height: number, offsetTop = 0) {
  const vv = Object.assign(new window.EventTarget(), { height, offsetTop });
  return vv;
}

test('writes --vv-height and --vv-offset at once and on resize and scroll', () => {
  const target = document.createElement('div');
  const vv = fakeViewport(800);
  trackVisualViewport(target, vv);
  assert.equal(target.style.getPropertyValue('--vv-height'), '800px');
  assert.equal(target.style.getPropertyValue('--vv-offset'), '0px');
  vv.height = 400;
  vv.dispatchEvent(new Event('resize'));
  assert.equal(target.style.getPropertyValue('--vv-height'), '400px');
  vv.offsetTop = 120;
  vv.dispatchEvent(new Event('scroll'));
  assert.equal(target.style.getPropertyValue('--vv-offset'), '120px');
});

test('dispose detaches the listeners and removes the properties', () => {
  const target = document.createElement('div');
  const vv = fakeViewport(800);
  const dispose = trackVisualViewport(target, vv);
  dispose();
  vv.height = 300;
  vv.dispatchEvent(new Event('resize'));
  assert.equal(target.style.getPropertyValue('--vv-height'), '');
  assert.equal(target.style.getPropertyValue('--vv-offset'), '');
});

test('without a visualViewport it does nothing', () => {
  const target = document.createElement('div');
  const dispose = trackVisualViewport(target, null);
  assert.equal(target.style.getPropertyValue('--vv-height'), '');
  dispose();
});
