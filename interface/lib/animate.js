const activeSlideAnimations = new WeakMap();
const activePageAnimations = new WeakMap();

/**
 * Cancels a Web Animation without firing its completion or cancel handlers.
 * @param {Animation} animation Animation instance to stop.
 */
function cancelAnimation(animation) {
  animation.onfinish = null;
  animation.oncancel = null;
  animation.cancel();
}

/**
 * Handles the different animations used in the interface.
 */
export class Animate {
  /**
   * Toggles between the expanded and collapsed states of an element through a
   * sliding animation.
   * @param {Element} el Element to animate.
   * @param {?function} [callback=null] Called after the animation is done.
   */
  static toggleSlide(el, callback = null) {
    const active = activeSlideAnimations.get(el);
    const hidden = this.isHidden(el);
    const expanding = active ? !active.expanding : hidden;
    const startHeight = hidden ? 0 : el.offsetHeight;

    if (active) {
      cancelAnimation(active.animation);
      activeSlideAnimations.delete(el);
    }

    if (expanding && hidden) {
      el.style.display = 'flex';
    }

    const endHeight = expanding ? el.offsetHeight : 0;
    this.animateSlide(el, startHeight, endHeight, expanding, () => {
      if (!expanding) {
        el.style.display = 'none';
      }
      callback?.();
    });
  }

  /**
   * Animates the change of size of an expanded slide element.
   * @param {Element} el Slide element to recalculate the size.
   * @param {?function} callback Called after the animation is done.
   * @param {number} startHeight Height in pixels measured before the DOM
   *     content change.
   */
  static resizeSlide(el, callback, startHeight) {
    const active = activeSlideAnimations.get(el);
    if (active && !active.expanding) {
      callback?.();
      return;
    }

    const fromHeight = active ? el.offsetHeight : startHeight;
    if (active) {
      cancelAnimation(active.animation);
      activeSlideAnimations.delete(el);
    }

    this.animateSlide(el, fromHeight, el.offsetHeight, true, () => {
      callback?.();
    });
  }

  /**
   * Runs a vertical height animation on a slide element.
   * @param {Element} el Element to animate.
   * @param {number} fromHeight Starting height in pixels.
   * @param {number} toHeight Target height in pixels.
   * @param {boolean} expanding Whether the element is expanding.
   * @param {function} onDone Callback invoked when the animation completes.
   */
  static animateSlide(el, fromHeight, toHeight, expanding, onDone) {
    if (!this.shouldAnimate(el) || fromHeight === toHeight) {
      onDone();
      return;
    }

    const animation = el.animate(
      [
        { height: `${fromHeight}px`, overflowY: 'hidden' },
        { height: `${toHeight}px`, overflowY: 'hidden' },
      ],
      { duration: 250, easing: 'ease-in-out' }
    );

    activeSlideAnimations.set(el, { animation, expanding });
    animation.onfinish = () => {
      activeSlideAnimations.delete(el);
      onDone();
    };
    animation.oncancel = () => {
      activeSlideAnimations.delete(el);
    };
  }

  /**
   * Animates a change of page content.
   * @param {Element} container Parent container of the page.
   * @param {?Element} oldPage Page that needs to get removed from the
   *     container.
   * @param {Element} newPage Page that will be inserted in the container.
   * @param {string} [direction='left'] Which direction to slide the old page
   *     towards.
   * @param {?function} [callback=null] Called after the animation is done.
   * @param {boolean} [animationsEnabled=true] If the animations are enabled or
   *     not.
   */
  static transitionPage(
    container,
    oldPage,
    newPage,
    direction = 'left',
    callback = null,
    animationsEnabled = true
  ) {
    const active = activePageAnimations.get(container);
    if (active) {
      active.animations.forEach(cancelAnimation);
      active.cleanup();
      activePageAnimations.delete(container);
      oldPage = container.firstElementChild;
    }

    if (!animationsEnabled || !this.shouldAnimate(container)) {
      oldPage?.remove();
      container.appendChild(newPage);
      callback?.();
      return;
    }

    const oldPageHeight = oldPage
      ? Math.max(oldPage.offsetHeight, container.offsetHeight)
      : 0;
    const previousScrollTop = container.scrollTop;

    container.style.pointerEvents = 'none';
    container.style.position = 'relative';
    container.style.contain = 'layout paint';
    container.style.overflow = 'hidden';

    if (oldPage) {
      oldPage.style.position = 'absolute';
      oldPage.style.top = `${-previousScrollTop}px`;
      oldPage.style.left = '0';
      oldPage.style.width = '100%';
    }

    container.appendChild(newPage);
    if (previousScrollTop > 0) {
      container.scrollTop = 0;
    }

    const enterFrom =
      direction === 'left'
        ? 'translate3d(100%, 0, 0)'
        : 'translate3d(-100%, 0, 0)';
    const exitTo =
      direction === 'left'
        ? 'translate3d(-100%, 0, 0)'
        : 'translate3d(100%, 0, 0)';

    const timing = {
      duration: 300,
      easing: 'ease-in-out',
    };

    const animations = [];
    if (oldPage) {
      animations.push(
        oldPage.animate(
          [{ transform: 'translate3d(0, 0, 0)' }, { transform: exitTo }],
          timing
        )
      );
    }
    const primaryAnimation = newPage.animate(
      [{ transform: enterFrom }, { transform: 'translate3d(0, 0, 0)' }],
      timing
    );
    animations.push(primaryAnimation);

    if (window.isPopup) {
      const maxHeight =
        parseFloat(window.getComputedStyle(container).maxHeight) || Infinity;
      const startHeight = Math.min(oldPageHeight, maxHeight);
      const endHeight = Math.min(
        Math.max(newPage.offsetHeight, container.offsetHeight),
        maxHeight
      );
      if (startHeight !== endHeight) {
        animations.push(
          container.animate(
            [{ height: `${startHeight}px` }, { height: `${endHeight}px` }],
            timing
          )
        );
      }
    }

    const cleanup = () => {
      container.style.pointerEvents = '';
      container.style.position = '';
      container.style.contain = '';
      container.style.overflow = '';
      if (oldPage) {
        oldPage.style.position = '';
        oldPage.style.top = '';
        oldPage.style.left = '';
        oldPage.style.width = '';
        oldPage.remove();
      }
    };

    activePageAnimations.set(container, { animations, cleanup });
    primaryAnimation.onfinish = () => {
      activePageAnimations.delete(container);
      cleanup();
      callback?.();
    };
    primaryAnimation.oncancel = () => {
      activePageAnimations.delete(container);
      cleanup();
    };
  }

  /**
   * Determines whether animations should run for an element, respecting both
   * the `.notransition` class and the OS `prefers-reduced-motion` preference,
   * as well as Web Animations API availability.
   * @param {Element} [el=document.body] The element to check.
   * @return {boolean} True if animations should run.
   */
  static shouldAnimate(el = document.body) {
    if (typeof el.animate !== 'function' || el.closest('.notransition')) {
      return false;
    }
    return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  /**
   * Determines whether or not an element is hidden.
   * @param {Element} el The element to check.
   * @return {boolean} True if the element is hidden, otherwise false.
   */
  static isHidden(el) {
    return (
      el.style.display === 'none' ||
      window.getComputedStyle(el).display === 'none'
    );
  }
}
