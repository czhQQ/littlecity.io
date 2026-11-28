/* Runtime additions required by Little City and its Three.js release on Chrome 61. */
(function () {
  'use strict';

  function install(target, key, value) {
    if (!(key in target)) Object.defineProperty(target, key, { configurable: true, writable: true, value: value });
  }

  install(window, 'globalThis', window);
  install(window, 'queueMicrotask', function (callback) {
    if (typeof callback !== 'function') throw new TypeError('Callback must be a function');
    Promise.resolve().then(callback).catch(function (error) {
      window.setTimeout(function () { throw error; }, 0);
    });
  });
  install(Object, 'hasOwn', function (object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  });
  install(Object, 'fromEntries', function (entries) {
    const object = {};
    for (const pair of entries) {
      Object.defineProperty(object, pair[0], { configurable: true, enumerable: true, writable: true, value: pair[1] });
    }
    return object;
  });

  function flatten(source, depth, result) {
    for (let index = 0; index < source.length; index++) {
      if (!(index in source)) continue;
      const value = source[index];
      if (depth > 0 && Array.isArray(value)) flatten(value, depth - 1, result);
      else result.push(value);
    }
    return result;
  }
  install(Array.prototype, 'flat', function (depth) {
    return flatten(this, depth === undefined ? 1 : Math.trunc(Number(depth)), []);
  });
  install(Array.prototype, 'flatMap', function (callback, receiver) {
    return flatten(Array.prototype.map.call(this, callback, receiver), 1, []);
  });
  function at(index) {
    const relative = Math.trunc(Number(index) || 0);
    const position = relative < 0 ? this.length + relative : relative;
    return position >= 0 && position < this.length ? this[position] : undefined;
  }
  install(Array.prototype, 'at', at);
  install(String.prototype, 'at', at);
  install(Object.getPrototypeOf(Uint8Array.prototype), 'at', at);

  install(Promise, 'allSettled', function (values) {
    return Promise.all(Array.from(values, function (value) {
      return Promise.resolve(value).then(function (result) {
        return { status: 'fulfilled', value: result };
      }, function (error) {
        return { status: 'rejected', reason: error };
      });
    }));
  });

  install(Element.prototype, 'toggleAttribute', function (name, force) {
    const enabled = arguments.length > 1 ? Boolean(force) : !this.hasAttribute(name);
    if (enabled) {
      if (!this.hasAttribute(name)) this.setAttribute(name, '');
    } else {
      this.removeAttribute(name);
    }
    return enabled;
  });
  install(Element.prototype, 'replaceChildren', function () {
    const next = document.createDocumentFragment();
    for (const item of arguments) next.appendChild(item instanceof Node ? item : document.createTextNode(String(item)));
    this.textContent = '';
    this.appendChild(next);
  });

  // These signals cancel the game's own generators. No network requests use them.
  install(window, 'AbortController', function AbortController() {
    this.signal = document.createDocumentFragment();
    this.signal.aborted = false;
  });
  if (!('abort' in window.AbortController.prototype)) {
    install(window.AbortController.prototype, 'abort', function () {
      if (this.signal.aborted) return;
      this.signal.aborted = true;
      this.signal.dispatchEvent(new Event('abort'));
    });
  }

  if (!window.matchMedia('(min-width: 1px)').addEventListener) {
    const matchMedia = window.matchMedia;
    window.matchMedia = function (query) {
      const result = matchMedia.call(window, query);
      result.addEventListener = function (event, callback) {
        if (event === 'change') result.addListener(callback);
      };
      result.removeEventListener = function (event, callback) {
        if (event === 'change') result.removeListener(callback);
      };
      return result;
    };
  }

  function failed() {
    const loader = document.querySelector('.lc-loading[data-state="loading"]');
    if (!loader) return;
    loader.setAttribute('data-state', 'failed');
    loader.querySelector('.lc-loading-line').textContent =
      '暂时无法绘制小镇。请重新打开；如果仍然失败，请更新小红书或换一台支持 WebGL 2 的设备。';
  }

  window.addEventListener('error', function (event) {
    if (event.target === window || event.target.tagName === 'SCRIPT') failed();
  }, true);
  window.addEventListener('unhandledrejection', failed);
}());
