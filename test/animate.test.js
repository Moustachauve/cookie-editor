import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';

import sinon from 'sinon';

import { Animate } from '../interface/lib/animate.js';
import { setupDom } from './mocks/sinonBrowserMock.js';

let teardownDom = null;
let animations = [];

/**
 * Installs a controllable mock `Element.prototype.animate` on the current JSDOM
 * `Element` prototype and records created animation instances.
 * @return {Array<object>} Array of recorded animation instances.
 */
function installAnimateStub() {
  const recorded = [];
  globalThis.Element.prototype.animate = (keyframes, options) => {
    const anim = {
      keyframes,
      options,
      cancelled: false,
      onfinish: null,
      oncancel: null,
      finish: () => anim.onfinish?.(),
      cancel: () => {
        anim.cancelled = true;
        anim.oncancel?.();
      },
    };
    recorded.push(anim);
    return anim;
  };
  return recorded;
}

/**
 * Defines a configurable `offsetHeight` getter on a DOM element.
 * @param {Element} el Target element.
 * @param {function(Element): number|number} heightOrGetter Height value or getter.
 */
function setElementHeight(el, heightOrGetter) {
  Object.defineProperty(el, 'offsetHeight', {
    configurable: true,
    get:
      typeof heightOrGetter === 'function'
        ? () => heightOrGetter(el)
        : () => heightOrGetter,
  });
}

/**
 * Creates an element attached to `document.body` for slide tests.
 * @param {string} [display=''] Initial inline display style.
 * @param {function(Element): number|number} [height] Optional `offsetHeight` value or getter.
 * @return {Element} The created element.
 */
function createSlideEl(display = '', height = undefined) {
  const el = document.createElement('div');
  if (display) {
    el.style.display = display;
  }
  document.body.appendChild(el);
  if (height !== undefined) {
    setElementHeight(el, height);
  }
  return el;
}

/**
 * Creates a page container populated with an old page and a detached new page.
 * @return {{container: Element, oldPage: Element, newPage: Element}} Page test elements.
 */
function createPageSetup() {
  const container = document.createElement('div');
  const oldPage = document.createElement('ul');
  const newPage = document.createElement('form');
  container.appendChild(oldPage);
  document.body.appendChild(container);
  return { container, oldPage, newPage };
}

beforeEach(() => {
  teardownDom = setupDom().teardown;
  animations = installAnimateStub();
});

afterEach(() => {
  sinon.restore();
  teardownDom?.();
  teardownDom = null;
});

for (const [name, setup, expected] of [
  [
    'returns false when Element.prototype.animate is absent',
    () => {
      delete globalThis.Element.prototype.animate;
    },
    false,
  ],
  ['returns true when animations are supported and enabled', () => {}, true],
  [
    'returns false when ancestor has notransition class',
    () => {
      document.body.classList.add('notransition');
    },
    false,
  ],
  [
    'returns false when prefers-reduced-motion is enabled',
    () => {
      globalThis.window.matchMedia = query => ({
        matches: query === '(prefers-reduced-motion: reduce)',
      });
    },
    false,
  ],
]) {
  test(`Animate.shouldAnimate - ${name}`, () => {
    const el = createSlideEl();
    setup();
    assert.equal(Animate.shouldAnimate(el), expected);
  });
}

test('Animate.isHidden - detects display:none state', () => {
  const el = createSlideEl();
  assert.equal(Animate.isHidden(el), false);

  el.style.display = 'none';
  assert.equal(Animate.isHidden(el), true);
});

test('Animate.toggleSlide - expands a hidden element', () => {
  const el = createSlideEl('none', target =>
    target.style.display === 'none' ? 0 : 180
  );

  const expandCb = sinon.spy();
  Animate.toggleSlide(el, expandCb);

  assert.equal(el.style.display, 'flex');
  assert.equal(animations.length, 1);
  assert.deepEqual(
    animations[0].keyframes.map(k => k.height),
    ['0px', '180px']
  );
  assert.equal(expandCb.called, false);

  animations[0].finish();
  assert.equal(expandCb.calledOnce, true);
  assert.equal(el.style.display, 'flex');
});

test('Animate.toggleSlide - collapses a visible element after the animation finishes', () => {
  const el = createSlideEl('flex', 180);

  const collapseCb = sinon.spy();
  Animate.toggleSlide(el, collapseCb);

  assert.equal(animations.length, 1);
  assert.deepEqual(
    animations[0].keyframes.map(k => k.height),
    ['180px', '0px']
  );
  assert.equal(el.style.display, 'flex');

  animations[0].finish();
  assert.equal(el.style.display, 'none');
  assert.equal(collapseCb.calledOnce, true);
});

test('Animate.toggleSlide - reverses an in-flight expand into a collapse from the live height', () => {
  let currentHeight = 180;
  const el = createSlideEl('none', target =>
    target.style.display === 'none' ? 0 : currentHeight
  );

  const firstCb = sinon.spy();
  Animate.toggleSlide(el, firstCb);
  assert.equal(animations.length, 1);

  currentHeight = 95;
  const secondCb = sinon.spy();
  Animate.toggleSlide(el, secondCb);

  assert.equal(animations[0].cancelled, true);
  assert.equal(firstCb.called, false);
  assert.equal(animations.length, 2);
  assert.deepEqual(
    animations[1].keyframes.map(k => k.height),
    ['95px', '0px']
  );

  animations[1].finish();
  assert.equal(secondCb.calledOnce, true);
  assert.equal(el.style.display, 'none');
});

test('Animate.toggleSlide - reverses an in-flight collapse into an expand from the live height', () => {
  const el = createSlideEl('flex', 180);

  const firstCb = sinon.spy();
  Animate.toggleSlide(el, firstCb);
  assert.equal(animations.length, 1);

  setElementHeight(el, () => (animations[0].cancelled ? 180 : 40));
  const secondCb = sinon.spy();
  Animate.toggleSlide(el, secondCb);

  assert.equal(animations[0].cancelled, true);
  assert.equal(firstCb.called, false);
  assert.equal(animations.length, 2);
  assert.deepEqual(
    animations[1].keyframes.map(k => k.height),
    ['40px', '180px']
  );

  animations[1].finish();
  assert.equal(secondCb.calledOnce, true);
  assert.equal(el.style.display, 'flex');
});

for (const [label, initialDisplay, expectedDisplay] of [
  ['expands', 'none', 'flex'],
  ['collapses', 'flex', 'none'],
]) {
  test(`Animate.toggleSlide - ${label} synchronously without animating when notransition is active`, () => {
    document.body.classList.add('notransition');
    const el = createSlideEl(initialDisplay, 150);

    const cb = sinon.spy();
    Animate.toggleSlide(el, cb);
    assert.equal(el.style.display, expectedDisplay);
    assert.equal(cb.calledOnce, true);
    assert.equal(animations.length, 0);
  });
}

test('Animate.resizeSlide - animates height from startHeight to current offsetHeight', () => {
  const el = createSlideEl('', 340);

  const doneCb = sinon.spy();
  Animate.resizeSlide(el, doneCb, 180);

  assert.equal(animations.length, 1);
  assert.deepEqual(
    animations[0].keyframes.map(k => k.height),
    ['180px', '340px']
  );
  animations[0].finish();
  assert.equal(doneCb.calledOnce, true);
});

test('Animate.resizeSlide - does not cancel an in-flight collapse animation', () => {
  const el = createSlideEl('flex', 180);

  Animate.toggleSlide(el);
  assert.equal(animations.length, 1);

  const resizeCb = sinon.spy();
  Animate.resizeSlide(el, resizeCb, 180);
  assert.equal(animations.length, 1);
  assert.equal(animations[0].cancelled, false);
  assert.equal(resizeCb.calledOnce, true);

  animations[0].finish();
  assert.equal(el.style.display, 'none');
});

test('Animate.transitionPage - positions outgoing page and slides both pages without widening container', () => {
  const { container, oldPage, newPage } = createPageSetup();
  container.scrollTop = 120;

  Animate.transitionPage(container, oldPage, newPage, 'left', null, true);

  assert.equal(animations.length, 2);
  assert.equal(container.style.width, '');
  assert.equal(container.style.position, 'relative');
  assert.equal(oldPage.style.position, 'absolute');
  assert.equal(oldPage.style.top, '-120px');
  assert.equal(container.scrollTop, 0);
  assert.deepEqual(animations[0].keyframes, [
    { transform: 'translate3d(0, 0, 0)' },
    { transform: 'translate3d(-100%, 0, 0)' },
  ]);
  assert.deepEqual(animations[1].keyframes, [
    { transform: 'translate3d(100%, 0, 0)' },
    { transform: 'translate3d(0, 0, 0)' },
  ]);
});

test('Animate.transitionPage - clamps popup height animation to computed max-height', () => {
  globalThis.window.isPopup = true;

  const { container, oldPage, newPage } = createPageSetup();
  container.style.maxHeight = '400px';
  setElementHeight(oldPage, 720);
  setElementHeight(newPage, 160);

  Animate.transitionPage(container, oldPage, newPage, 'left', null, true);

  assert.equal(animations.length, 3);
  assert.deepEqual(animations[2].keyframes, [
    { height: '400px' },
    { height: '160px' },
  ]);
});

test('Animate.transitionPage - removes old page, clears inline styles, and invokes callback on finish', () => {
  const { container, oldPage, newPage } = createPageSetup();

  const doneCb = sinon.spy();
  Animate.transitionPage(container, oldPage, newPage, 'left', doneCb, true);
  animations[1].finish();

  assert.equal(doneCb.calledOnce, true);
  assert.equal(container.children.length, 1);
  assert.equal(container.firstElementChild, newPage);
  assert.equal(container.style.position, '');
  assert.equal(container.style.contain, '');
  assert.equal(container.style.overflow, '');
});

test('Animate.transitionPage - cancels in-flight page transition when a new transition starts', () => {
  const { container, oldPage: page1, newPage: page2 } = createPageSetup();
  const page3 = document.createElement('div');

  const cb1 = sinon.spy();
  const cb2 = sinon.spy();

  Animate.transitionPage(container, page1, page2, 'left', cb1, true);
  assert.equal(animations.length, 2);
  assert.equal(container.children.length, 2);

  Animate.transitionPage(
    container,
    container.firstChild,
    page3,
    'right',
    cb2,
    true
  );
  assert.equal(animations[0].cancelled, true);
  assert.equal(animations[1].cancelled, true);
  assert.equal(cb1.called, false);
  assert.equal(page1.parentNode, null);
  assert.equal(container.children.length, 2);

  animations[3].finish();
  assert.equal(cb2.calledOnce, true);
  assert.equal(container.children.length, 1);
  assert.equal(container.firstElementChild, page3);
  assert.equal(page2.parentNode, null);
});
