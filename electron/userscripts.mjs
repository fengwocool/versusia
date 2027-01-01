/**
 * 生成注入到游戏页面主世界的用户脚本包装代码。
 * 仅暴露脚本在元数据中声明的 GM 能力；GM_xmlhttpRequest 与 GM 存储/菜单通过页面事件桥与主进程通信。
 */
export function buildUserScriptSource(script, storedValues = {}) {
  const grants = new Set(script.metadata?.grants || [])
  const defs = []
  const scriptId = JSON.stringify(String(script.id || ''))
  const hasStorage = ['GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_listValues'].some(grant => grants.has(grant))
  const hasMenu = grants.has('GM_registerMenuCommand') || grants.has('GM_unregisterMenuCommand')

  if (grants.has('unsafeWindow'))
    defs.push('var unsafeWindow = window;')

  if (hasStorage || hasMenu)
    defs.push(`var __tarouGmScriptId = ${scriptId};`)

  if (hasStorage) {
    const initialValues = storedValues && typeof storedValues === 'object' && !Array.isArray(storedValues)
      ? storedValues
      : {}
    defs.push(`var __tarouGmStorage = ${JSON.stringify(initialValues)};`)
    defs.push(`function __tarouGmSendStorage(op, key, value) {
      try {
        window.dispatchEvent(new CustomEvent('tarou-gm-storage', {
          detail: JSON.stringify({
            scriptId: __tarouGmScriptId,
            op: op,
            key: key == null ? '' : String(key),
            value: value === undefined ? null : value
          })
        }));
      } catch (error) {}
    }`)
    if (grants.has('GM_getValue')) {
      defs.push(`var GM_getValue = function(key, defaultValue) {
        var k = String(key);
        if (Object.prototype.hasOwnProperty.call(__tarouGmStorage, k)) {
          var value = __tarouGmStorage[k];
          return value === undefined ? defaultValue : value;
        }
        return defaultValue;
      };`)
    }
    if (grants.has('GM_setValue')) {
      defs.push(`var GM_setValue = function(key, value) {
        var k = String(key);
        __tarouGmStorage[k] = value;
        __tarouGmSendStorage('set', k, value);
      };`)
    }
    if (grants.has('GM_deleteValue')) {
      defs.push(`var GM_deleteValue = function(key) {
        var k = String(key);
        delete __tarouGmStorage[k];
        __tarouGmSendStorage('delete', k);
      };`)
    }
    if (grants.has('GM_listValues')) {
      defs.push(`var GM_listValues = function() {
        return Object.keys(__tarouGmStorage);
      };`)
    }
  }

  if (hasMenu) {
    defs.push(`var __tarouGmMenus = {};
    var __tarouGmMenuSeq = 0;`)
    if (grants.has('GM_registerMenuCommand')) {
      defs.push(`var GM_registerMenuCommand = function(caption, callback, accessKey) {
        var id = 'gm_' + (++__tarouGmMenuSeq);
        var label = String(caption == null ? '' : caption);
        __tarouGmMenus[id] = { caption: label, callback: callback, accessKey: accessKey || '' };
        try {
          window.dispatchEvent(new CustomEvent('tarou-gm-menu-event', {
            detail: JSON.stringify({ scriptId: __tarouGmScriptId, op: 'register', id: id, caption: label })
          }));
        } catch (error) {}
        return id;
      };`)
    }
    if (grants.has('GM_unregisterMenuCommand')) {
      defs.push(`var GM_unregisterMenuCommand = function(id) {
        if (!id) return;
        delete __tarouGmMenus[id];
        try {
          window.dispatchEvent(new CustomEvent('tarou-gm-menu-event', {
            detail: JSON.stringify({ scriptId: __tarouGmScriptId, op: 'unregister', id: String(id) })
          }));
        } catch (error) {}
      };`)
    }
    defs.push(`window.addEventListener('tarou-gm-menu-invoke', function(event) {
      var data;
      try { data = JSON.parse(event.detail || '{}'); } catch (error) { return; }
      if (!data || data.scriptId !== __tarouGmScriptId) return;
      var entry = __tarouGmMenus[data.id];
      if (!entry) return;
      try {
        if (typeof entry.callback === 'function') entry.callback();
      } catch (error) {
        console.error('[Versusia Userscript] 菜单命令执行失败:', error);
      }
    });`)
  }

  if (grants.has('GM_notification')) {
    defs.push(`var GM_notification = function(details, ondone) {
      details = details || {};
      try {
        var notification = new Notification(String(details.title || '维萨西娅'), { body: String(details.text || '') });
        if (typeof details.onclick === 'function') notification.onclick = details.onclick;
        if (typeof ondone === 'function') notification.onclose = ondone;
        if (Number(details.timeout) > 0) {
          setTimeout(function () { try { notification.close(); } catch (error) {} }, Number(details.timeout));
        }
      } catch (error) {}
    };`)
  }

  if (grants.has('GM_addStyle')) {
    defs.push(`var GM_addStyle = function(css) {
      var style = document.createElement('style');
      style.textContent = String(css == null ? '' : css);
      (document.head || document.documentElement).appendChild(style);
      return style;
    };`)
  }

  if (grants.has('GM_xmlhttpRequest')) {
    defs.push(`var GM_xmlhttpRequest = function(details) {
      details = details || {};
      var requestId = 'gm_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      var finished = false;
      function cleanup() {
        if (finished) return false;
        finished = true;
        window.removeEventListener('tarou-gm-xhr-response', onResponse);
        return true;
      }
      function onResponse(event) {
        var data;
        try { data = JSON.parse(event.detail || '{}'); } catch (error) { return; }
        if (!data || data.requestId !== requestId) return;
        if (!cleanup()) return;
        if (data.ok) {
          if (typeof details.onload === 'function') {
            details.onload({
              status: data.status,
              statusText: data.statusText || '',
              responseText: data.responseText || '',
              responseHeaders: data.responseHeaders || '',
              finalUrl: data.finalUrl || details.url,
              readyState: 4
            });
          }
        } else if (data.timeout && typeof details.ontimeout === 'function') {
          details.ontimeout({ error: data.error || '请求超时' });
        } else if (typeof details.onerror === 'function') {
          details.onerror({ error: data.error || '请求失败' });
        }
      }
      window.addEventListener('tarou-gm-xhr-response', onResponse);
      var payload = {
        requestId: requestId,
        scriptId: ${scriptId},
        url: String(details.url || ''),
        method: String(details.method || 'GET').toUpperCase(),
        headers: details.headers && typeof details.headers === 'object' ? details.headers : {},
        data: details.data == null ? null : (typeof details.data === 'string' ? details.data : JSON.stringify(details.data)),
        timeout: Number(details.timeout) || 30000
      };
      window.dispatchEvent(new CustomEvent('tarou-gm-xhr-request', { detail: JSON.stringify(payload) }));
      return {
        abort: function () {
          if (cleanup() && typeof details.onabort === 'function') details.onabort();
        }
      };
    };`)
  }

  const label = JSON.stringify(`[Versusia Userscript] ${script.name || script.id || ''}`)
  return `(function () {
  try {
    ${defs.join('\n    ')}
    (function () {
${script.code}
    }).call(window);
  } catch (error) {
    console.error(${label}, error);
  }
})();`
}
