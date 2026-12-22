(function(){
  if (window.__MH_SPONSORBLOCK_LOADED) { return; }
  window.__MH_SPONSORBLOCK_LOADED = true;

  // Shared toast helper for update, SponsorBlock and other toast messages.
  function showToast(title, subtitle, imageUrl, durationHintMs) {
    var toastRenderer = {
      title: { simpleText: title },
      subtitle: { simpleText: subtitle }
    };
    if (imageUrl) {
      toastRenderer.image = {
        thumbnails: [{ url: imageUrl }]
      };
    }
    var popupAction = {
      openPopupAction: {
        popupType: 'TOAST',
        durationHintMs: durationHintMs,
        popup: {
          overlayToastRenderer: toastRenderer
        }
      }
    };

    // The command table may not exist at startup. Return false so callers can retry.
    try {
      var table = window._yttv;
      if (!table) return false;
      for (var key in table) {
        var instance = table[key] && table[key].instance;
        if (!instance || typeof instance.resolveCommand !== 'function') continue;
        try {
          instance.resolveCommand(popupAction);
          return true;
        } catch(e) {}
      }
    } catch(e) {}
    return false;
  }

  // Export the toast helper for the separately scoped feature modules.
  window.__mhShowToast = showToast;

  // --------------------------------------------------------------------------
  // SHARED JSON RESPONSE PIPELINE
  // --------------------------------------------------------------------------
  // Feature modules register patchers here instead of wrapping JSON.parse themselves.
  var mhJsonParsePatchers = [];
  var mhJsonParseHookStates = [];
  // Keep the original parser for config responses that should bypass patchers.
  var origParse = JSON.parse;

  function mhInstallJsonParseHook(jsonObject) {
    if (!jsonObject || typeof jsonObject.parse !== 'function') return false;
    for (var stateIndex = 0; stateIndex < mhJsonParseHookStates.length; stateIndex++) {
      if (mhJsonParseHookStates[stateIndex].jsonObject === jsonObject) return false;
    }

    var descriptor = null;
    try { descriptor = Object.getOwnPropertyDescriptor(jsonObject, 'parse'); } catch(e) {}
    var downstreamParse = jsonObject.parse;
    var parsing = false;
    var wrappedParse = function() {
      if (parsing) return downstreamParse.apply(this, arguments);
      parsing = true;
      try {
        var parsed = downstreamParse.apply(this, arguments);
        for (var i = 0; i < mhJsonParsePatchers.length; i++) {
          try { mhJsonParsePatchers[i](parsed); } catch(e) {}
        }
        return parsed;
      } finally {
        parsing = false;
      }
    };

    mhJsonParseHookStates.push({ jsonObject: jsonObject, wrappedParse: wrappedParse });
    try {
      if (!descriptor || descriptor.configurable) {
        Object.defineProperty(jsonObject, 'parse', {
          configurable: true,
          enumerable: descriptor ? descriptor.enumerable : false,
          get: function() { return wrappedParse; },
          set: function(parser) {
            if (typeof parser === 'function' && parser !== wrappedParse) {
              downstreamParse = parser;
            }
          }
        });
      } else {
        jsonObject.parse = wrappedParse;
      }
    } catch(e) {
      try { jsonObject.parse = wrappedParse; } catch(ignore) {}
    }
    return jsonObject.parse === wrappedParse;
  }

  function mhInstallJsonParseHooks() {
    var patched = mhInstallJsonParseHook(window.JSON || JSON);
    try {
      for (var key in window._yttv) {
        var context = window._yttv[key];
        if (context && context.JSON) {
          patched = mhInstallJsonParseHook(context.JSON) || patched;
        }
      }
    } catch(e) {}
    return patched;
  }

  function mhRegisterJsonParsePatch(patchFunction) {
    if (typeof patchFunction !== 'function') return false;
    if (mhJsonParsePatchers.indexOf(patchFunction) === -1) {
      mhJsonParsePatchers.push(patchFunction);
    }
    return mhInstallJsonParseHooks();
  }

  __MH_IMAGES_MODULE__
  __MH_UI_ELEMENTS_MODULE__
  __MH_ADBLOCK_MODULE__
__MH_UPDATE_MANAGER_MODULE__

__MH_SPONSORBLOCK_MODULE__

__MH_LEGACY_MENU_MODULE__
  __MH_CONTROLLER_LEGEND_MODULE__
  __MH_SCREEN_DIMMER_MODULE__
  __MH_CONTROLLER_INPUT_MODULE____MH_COBALT_INTEGRATION_MODULE__  // Preconfigured user plugin slots. Their contents are loaded from the PS4 plugins folder at startup.
  __MH_PLUGIN_1__
  __MH_PLUGIN_2__
  __MH_PLUGIN_3__
  __MH_PLUGIN_4__
  __MH_PLUGIN_5__
})();
