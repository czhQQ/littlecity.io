/* Local compatibility contract for the archived Little City H5 bundle.
 * Only the bundled game consumes window.xhs. The host, when present, is TapTap.
 * This is a classic script, loaded after compat.js and before the original app.js. */
(function (page) {
  'use strict';

  var stateKey = 'little-city.state.v1';
  var townPrefix = 'little-city.library.v1.';
  var importedKey = 'little-city.taptap-h5.native-import.v1';
  var oldRowPrefix = 'littlecity.tap.town.v1.';
  var oldActiveKey = 'littlecity.tap.active.v1';
  var oldPrefsKey = 'littlecity.tap.settings.v1';
  var saveKey = 'little-city.town.v1';
  var idKey = 'little-city.town.id';
  var has = function (object, key) { return Object.prototype.hasOwnProperty.call(object, key); };
  var gameKey = function (key) { return typeof key === 'string' && (key === stateKey || key.startsWith(townPrefix)); };

  function host() {
    return typeof tap !== 'undefined' ? tap : page.tap;
  }

  // Tap APIs may acknowledge through callbacks or a Promise. Failing before
  // acknowledgement must reach the game. Only storage has a timeout so a
  // non-operational host bridge cannot suspend the startup screen indefinitely.
  function call(api, method, options, timeout) {
    return new Promise(function (resolve, reject) {
      var timer = timeout && setTimeout(function () { reject(new Error(method + ' timeout')); }, timeout);
      function fail(error) { clearTimeout(timer); reject(error || new Error(method)); }
      function success(result) {
        clearTimeout(timer);
        if (result && typeof result.errMsg === 'string' && /:(fail|cancel)/i.test(result.errMsg)) fail(result);
        else resolve(result);
      }
      try {
        var result = api[method](Object.assign({}, options, { success: success, fail: fail }));
        if (result && typeof result.then === 'function') result.then(success, fail);
      } catch (error) { fail(error); }
    });
  }

  function tapStore(api) {
    if (!api) return null;
    function supports(method) {
      return typeof api[method + 'Sync'] === 'function' || typeof api[method] === 'function';
    }
    if (!supports('getStorageInfo') || !supports('getStorage')) return null;
    return {
      writable: supports('setStorage') && supports('removeStorage'),
      async keys() {
        var info = typeof api.getStorageInfoSync === 'function'
          ? api.getStorageInfoSync() : await call(api, 'getStorageInfo', {}, 2000);
        if (!info || !Array.isArray(info.keys) || !info.keys.every(function (key) { return typeof key === 'string'; })) {
          throw new Error('Unreadable TapTap storage directory');
        }
        return info.keys;
      },
      async read(key) {
        return typeof api.getStorageSync === 'function'
          ? api.getStorageSync(key) : (await call(api, 'getStorage', { key: key }, 2000)).data;
      },
      async write(key, data) {
        if (typeof api.setStorageSync === 'function') api.setStorageSync(key, data);
        else await call(api, 'setStorage', { key: key, data: data }, 2000);
      },
      async remove(key) {
        if (typeof api.removeStorageSync === 'function') api.removeStorageSync(key);
        else await call(api, 'removeStorage', { key: key }, 2000);
      },
    };
  }

  function webStore(storage) {
    return {
      writable: true,
      keys() {
        var keys = [];
        for (var i = 0; i < storage.length; i++) keys.push(storage.key(i));
        return keys;
      },
      read: function (key) { return storage.getItem(key); },
      write: function (key, data) { storage.setItem(key, data); },
      remove: function (key) { storage.removeItem(key); },
    };
  }

  async function inspect(store) {
    if (!store) return null;
    try { return { store: store, keys: new Set(await store.keys()) }; }
    catch (_) { return null; }
  }

  async function record(source, key) {
    if (!source.keys.has(key)) return null;
    var text = await source.store.read(key);
    if (typeof text !== 'string' || !text) throw new Error('Unreadable storage record');
    var data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid storage record');
    return data;
  }

  // Import from the native game's *visible* namespace once. Rows precede the
  // active pointer, existing H5 values win, and no old key is ever written.
  // An interrupted write is retried on next load. After completion a player
  // can remove an imported town without having it return on every startup.
  async function migrate(source, target) {
    if (!source) return;
    var pending = null;
    if (target.keys.has(importedKey)) {
      var status = await target.store.read(importedKey);
      if (status === '1') return;
      var previous = JSON.parse(status);
      if (!Array.isArray(previous)) return;
      pending = new Set(previous);
    }
    var retry = new Set();
    async function legacy(key, plain) {
      if ((pending && !pending.has(key)) || !source.keys.has(key)) return null;
      try { return plain ? await source.store.read(key) : await record(source, key); }
      catch (_) { retry.add(key); return null; }
    }
    var rowKeys = Array.from(source.keys).filter(function (key) { return key.startsWith(oldRowPrefix); });
    if (!rowKeys.length && !source.keys.has(oldActiveKey) && !source.keys.has(oldPrefsKey)) return;
    var state = Object.assign(Object.create(null), await record(target, stateKey));
    if (!Object.keys(state).every(function (key) { return typeof state[key] === 'string'; })) return;
    var originalState = JSON.stringify(state);
    var rows = [];
    for (var key of rowKeys) {
      var row = await legacy(key);
      if (row && key === oldRowPrefix + row.id && typeof row.id === 'string' && row.id &&
          typeof row.name === 'string' && typeof row.code === 'string' && row.code) {
        var stamp = Number.isFinite(row.updated) ? row.updated : 0;
        rows.push({ id: row.id, name: row.name, code: row.code, named: row.named === true,
          created: stamp, updated: stamp });
      }
    }
    var active = await legacy(oldActiveKey);
    var prefs = await legacy(oldPrefsKey);
    if (prefs) {
      ['sound', 'rebuild', 'raiders'].forEach(function (name) {
        var key = 'little-city.' + name;
        if (!has(state, key) && typeof prefs[name] === 'boolean') state[key] = prefs[name] ? 'on' : 'off';
      });
      if (!has(state, 'little-city.music-volume') && prefs.music === false) state['little-city.music-volume'] = '0';
    }
    if (!has(state, 'lc:welcomed') && await legacy('lc:welcomed', true) === '1') state['lc:welcomed'] = '1';
    for (var entry of rows) {
      var targetKey = townPrefix + entry.id;
      if (!target.keys.has(targetKey)) {
        await target.store.write(targetKey, JSON.stringify(entry));
        target.keys.add(targetKey);
      }
    }
    if (active && !has(state, saveKey) && !has(state, idKey)) {
      if (typeof active.id === 'string' && active.id) {
        var current = await record(target, townPrefix + active.id);
        if (current && current.id === active.id && typeof current.code === 'string') {
          state[saveKey] = current.code;
          state[idKey] = current.id;
        }
        else if (retry.has(oldRowPrefix + active.id)) retry.add(oldActiveKey);
      } else if (typeof active.code === 'string' && active.code) {
        state[saveKey] = active.code;
        state[idKey] = '';
      }
    }
    var updatedState = JSON.stringify(state);
    if (updatedState !== originalState) await target.store.write(stateKey, updatedState);
    await target.store.write(importedKey, retry.size ? JSON.stringify(Array.from(retry)) : '1');
  }

  var ready;
  async function chooseStore() {
    var native = await inspect(tapStore(host()));
    var web = null;
    try { web = await inspect(webStore(page.localStorage)); } catch (_) { /* origin storage can be blocked */ }
    var writable = [native, web].filter(function (value) { return value && value.store.writable; });
    var selected = writable.find(function (value) {
      return value.keys.has(importedKey) || Array.from(value.keys).some(gameKey);
    }) || writable[0];
    if (!selected) throw new Error('No persistent storage');
    try { await migrate(native, selected); } catch (_) {
      // Migration is optional. The original game validates its own stored
      // data and refuses to write over a corrupt H5 state.
    }
    return selected.store;
  }
  function storage() { if (!ready) ready = chooseStore(); return ready; }

  // This integer selects the storage and postcard protocol already compiled
  // into the archived game. It does not identify or spoof a TapTap SDK version.
  var launchOptions = { miniToolEnv: { buildVersion: 9530000 } };
  var bridge = {
    getLaunchOptions: async function () { return launchOptions; },
    async getStorageInfo() {
      var store = await storage();
      return { errMsg: 'getStorageInfo:ok', keys: (await store.keys()).filter(gameKey) };
    },
    async getStorage(options) {
      if (!gameKey(options.key)) throw new Error('Unknown game key');
      return { errMsg: 'getStorage:ok', data: await (await storage()).read(options.key) };
    },
    async setStorage(options) {
      if (!gameKey(options.key) || typeof options.data !== 'string') throw new Error('Invalid game record');
      await (await storage()).write(options.key, options.data);
      return { errMsg: 'setStorage:ok' };
    },
    async removeStorage(options) {
      if (!gameKey(options.key)) throw new Error('Unknown game key');
      await (await storage()).remove(options.key);
      return { errMsg: 'removeStorage:ok' };
    },
  };

  function postcard(data) {
    var match = typeof data === 'string' && /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(data);
    if (!match) throw new Error('Invalid PNG postcard');
    return match[1];
  }

  // The bundle always supplies a PNG data URL when writeTempFile is absent.
  // The native album API takes a host file path; do not hand it a blob URL.
  var imageSerial = 0;
  bridge.saveImageToPhotosAlbum = async function (options) {
    var api = host();
    if (!api || typeof api.saveImageToPhotosAlbum !== 'function' || typeof api.getFileSystemManager !== 'function' ||
        !api.env || typeof api.env.USER_DATA_PATH !== 'string' || !api.env.USER_DATA_PATH) throw new Error('Album unavailable');
    var fs = api.getFileSystemManager();
    if (!fs || typeof fs.writeFile !== 'function' || typeof fs.unlink !== 'function') throw new Error('Temporary file unavailable');
    var path = api.env.USER_DATA_PATH + '/lc-postcard-' + Date.now().toString(36) + '-' + (++imageSerial) + '.png';
    try {
      await call(fs, 'writeFile', { filePath: path, data: postcard(options.filePath), encoding: 'base64' }, 5000);
      await call(api, 'saveImageToPhotosAlbum', { filePath: path });
      return { errMsg: 'saveImageToPhotosAlbum:ok' };
    } finally {
      try { await call(fs, 'unlink', { filePath: path }, 2000); } catch (_) { /* cache file may not have been created */ }
    }
  };

  function imageFile(data) {
    var bytes = page.atob(postcard(data));
    var array = new Uint8Array(bytes.length);
    for (var i = 0; i < bytes.length; i++) array[i] = bytes.charCodeAt(i);
    return new page.File([array], 'little-city-postcard.png', { type: 'image/png' });
  }
  // Tap's shareboard is a configured game card, not the rendered postcard.
  // Offer file sharing only when the WebView can actually send a PNG file.
  var nav = page.navigator;
  if (nav && typeof nav.share === 'function' && typeof nav.canShare === 'function' && typeof page.File === 'function') {
    try {
      if (nav.canShare({ files: [new page.File([], 'little-city-postcard.png', { type: 'image/png' })] })) {
        bridge.share = async function (options) {
          if (options.type !== 'image') throw new Error('Unsupported share type');
          var payload = { files: [imageFile(options.image_resource)] };
          if (!nav.canShare(payload)) throw new Error('Image sharing unavailable');
          await nav.share(payload);
          return { errMsg: 'share:ok' };
        };
      }
    } catch (_) { /* the original game always keeps its town-code export */ }
  }
  page.xhs = { launchOptions: launchOptions, miniTool: bridge };
})(window);
