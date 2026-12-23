  // --------------------------------------------------------------------------
  // VOLUME CONTROL
  // --------------------------------------------------------------------------
  var MH_VOLUME_CONTROL_BUTTON_ACTION = 'MH_YT_VOLUME_CONTROL';
  var volumeControlEnabled = true;
  var volumeButtonHidden = false;
  var youtubeNativeVolume = null;
  var preferredVolume = 1;
  try {
    var initialSavedVolume = localStorage.getItem('custom_volume');
    if (initialSavedVolume !== null && isFinite(Number(initialSavedVolume))) {
      preferredVolume = Math.max(0, Math.min(1, Number(initialSavedVolume)));
    }
  } catch(e) {}

  // Preserve the saved volume when YouTube updates the video element.
  (function installVolumeSetterOverride() {
    if (window.__adlessTubeVolumeSetterInstalled) return;
    var descriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
    if (!descriptor || !descriptor.get || !descriptor.set || !descriptor.configurable) return;
    try {
      Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
        configurable: descriptor.configurable,
        enumerable: descriptor.enumerable,
        get: function() { return descriptor.get.call(this); },
        set: function(value) {
          var targetVolume = this.tagName === 'VIDEO' && volumeControlEnabled ? preferredVolume : value;
          return descriptor.set.call(this, targetVolume);
        }
      });
      window.__adlessTubeVolumeSetterInstalled = true;
    } catch(e) {}
  })();

  function applySavedVolume(video) {
    if (!volumeControlEnabled || !video) return;
    try { video.volume = preferredVolume; } catch(e) {}
  }

  // Handle volume changes that bypass the property setter.
  function enforceSavedVolume(event) {
    var video = event && event.target;
    if (volumeControlEnabled && video && video.tagName === 'VIDEO' && Math.abs(video.volume - preferredVolume) > 0.001) applySavedVolume(video);
  }
  ['play','playing','loadedmetadata','loadeddata','canplay','volumechange','ended','emptied'].forEach(function(type) {
    document.addEventListener(type, enforceSavedVolume, true);
  });

  var volumeControlActive = false;
  var volumeToastTimer = null;
  var mhVolumeButtonRenderer = null;
  var mhPlayerActionsInstance = null;
  var mhVolumeRefreshRevision = 0;
  var mhVolumeButtonPressTimer = null;
  var mhVolumeButtonPressCode = 0;
  var mhVolumeButtonLongPressTriggered = false;
  var mhVolumeButtonLongPressGuardUntil = 0;
  var mhVolumeBeforeMute = null;
  var mhMuteToastElement = null;
  var mhMuteToastDetail = null;
  var mhMuteToastTimer = null;
  var mhMuteToastWasMuted = false;
  function mhCloseMuteToast() {
    if (mhMuteToastTimer) {
      clearTimeout(mhMuteToastTimer);
      mhMuteToastTimer = null;
    }
    if (mhMuteToastElement && mhMuteToastElement.parentNode) {
      mhMuteToastElement.parentNode.removeChild(mhMuteToastElement);
    }
    mhMuteToastElement = null;
    mhMuteToastDetail = null;
  }
  function mhSyncMuteToast() {
    var muted = volumeControlEnabled && currentVideo && currentVideo.volume <= 0.001 && preferredVolume <= 0.001;
    if (!muted) {
      if (mhMuteToastWasMuted) {
        mhMuteToastWasMuted = false;
        mhCloseMuteToast();
      }
      return;
    }
    mhMuteToastWasMuted = true;
    if (mhMuteToastTimer) { clearTimeout(mhMuteToastTimer); mhMuteToastTimer = null; }
    if (mhMuteToastDetail) { mhMuteToastDetail.textContent = 'Muted'; return; }
    if (!document.body) return;
    var overlay = document.createElement('div');
    overlay.id = 'mh-persistent-mute-toast';
    overlay.style.cssText = 'position:fixed;top:72px;right:72px;z-index:2147483647;display:block;pointer-events:none;font-family:inherit;';
    var panel = document.createElement('div');
    panel.style.cssText = 'pointer-events:none;display:inline-block;vertical-align:top;box-sizing:border-box;width:auto;max-width:calc(100vw - 144px);padding:26px 24px;border:0;border-radius:17px;background:rgba(24,24,24,1);color:#fff;text-align:left;box-shadow:none;';
    var title = document.createElement('div');
    title.textContent = 'Audio';
    title.style.cssText = 'font-family:inherit;font-size:30px;font-weight:500;color:#f1f1f1;margin-bottom:14px;text-align:left;position:relative;top:1px;';
    var detail = document.createElement('div');
    detail.textContent = 'Muted';
    detail.style.cssText = 'font-family:inherit;font-size:24px;font-weight:400;color:#aaa;text-align:left;';
    panel.appendChild(title); panel.appendChild(detail); overlay.appendChild(panel); document.body.appendChild(overlay); mhMuteToastElement = overlay; mhMuteToastDetail = detail;
  }
  function mhGetVolumeIconType(percent) {
    if (percent <= 0) return 'VOLUME_OFF';
    if (percent <= 49) return 'VOLUME_DOWN';
    return 'VOLUME_UP';
  }

  function mhApplyVolumeButtonVisuals(skipParentRefresh) {
    var root = document.querySelector('ytlr-player-actions-container');
    if (!root) return;

    var video = currentVideo || document.querySelector('video');
    var percent = video ? Math.round(video.volume * 100) : 0;
    var labelText = 'Volume ' + percent + '%';
    var iconType = mhGetVolumeIconType(percent);

    if (mhVolumeButtonRenderer) {
      mhVolumeButtonRenderer.icon = { iconType: iconType };
      mhVolumeButtonRenderer.text = { runs: [{ text: labelText }] };
    }

    var hosts = root.querySelectorAll('ytlr-button-renderer');
    for (var i = 0; i < hosts.length; i++) {
      var host = hosts[i];
      var button = host.querySelector('yt-button-container');
      if (!button) continue;
      var label = button.getAttribute('aria-label') || '';
      if (label.toLowerCase().indexOf('volume') !== 0) continue;
      if (button.getAttribute('aria-label') !== labelText) button.setAttribute('aria-label', labelText);
      var textNode = host.querySelector('yt-formatted-string');
      if (textNode && textNode.textContent !== labelText) textNode.textContent = labelText;
    }

    if (!skipParentRefresh) {
      try {
        var owner = mhPlayerActionsInstance;
        if (owner) {
          if (typeof owner.K === 'function') {
            owner.K({ _mhVolumeRefreshRevision: ++mhVolumeRefreshRevision });
          }
          if (typeof owner.Ha === 'function') owner.Ha();
        }
      } catch(e) {}
    }
  }
  document.addEventListener('focusin', mhApplyVolumeButtonVisuals, true);
  function mhUpdateVolumeButtonLabel(skipParentRefresh) {
    if (!volumeControlEnabled || !mhVolumeButtonRenderer) return;
    var video = currentVideo || document.querySelector('video');
    var percent = video ? Math.round(video.volume * 100) : 0;
    mhVolumeButtonRenderer.icon = { iconType: mhGetVolumeIconType(percent) };
    mhVolumeButtonRenderer.text = { runs: [{ text: 'Volume ' + percent + '%' }] };
    mhApplyVolumeButtonVisuals(!!skipParentRefresh);
  }

  // Add the custom Volume action to Cobalt's player row.
  function mhInstallPlayerVolumeButton() {
    try {
      var table = window._yttv;
      if (!table) return false;

      var constructorKey = null;
      for (var key in table) {
        if (typeof table[key] === 'function' &&
            table[key].toString().indexOf('TRANSPORT_CONTROLS_BUTTON_TYPE_FEATURED_ACTION') !== -1) {
          constructorKey = key;
          break;
        }
      }
      if (!constructorKey) return false;

      var originalConstructor = table[constructorKey];
      if (originalConstructor.__mhVolumeButtonPatched) return true;

      function WrappedPlayerActions() {
        var args = Array.prototype.slice.call(arguments);
        var isClass = /^class\s/.test(originalConstructor.toString());
        var instance;

        if (!(this instanceof WrappedPlayerActions)) {
          if (isClass) return Reflect.construct(originalConstructor, args, WrappedPlayerActions);
          return originalConstructor.apply(this, args);
        }

        if (isClass) {
          instance = Reflect.construct(originalConstructor, args, WrappedPlayerActions);
        } else {
          originalConstructor.apply(this, args);
          instance = this;
        }

        mhPlayerActionsInstance = instance;
        
        for (var methodName in instance) {
          var method = instance[methodName];
          if (typeof method !== 'function' || method.__mhVolumeButtonPatched) continue;
          var methodSource = '';
          try { methodSource = method.toString(); } catch(e) {}
          if (methodSource.indexOf('props.data.engagementActions') === -1) continue;

          (function(target, name, originalMethod) {
            var wrappedMethod = function() {
              mhPlayerActionsInstance = this;
              var result = originalMethod.apply(this, arguments);
              if (!result || typeof result.push !== 'function') return result;

              var volumeItem = null;
              for (var i = 0; i < result.length; i++) {
                var button = result[i] && result[i].button &&
                  (result[i].button.buttonRenderer || result[i].button.toggleButtonRenderer);
                var endpoint = button &&
                  (button.command || button.defaultServiceEndpoint || button.toggledServiceEndpoint);
                var customAction = endpoint &&
                  (endpoint.customAction || (endpoint.signalAction && endpoint.signalAction.customAction));
                if (customAction && customAction.action === MH_VOLUME_CONTROL_BUTTON_ACTION) {
                  if (!volumeItem) volumeItem = result[i];
                  result.splice(i--, 1);
                }
              }

              if (volumeButtonHidden || !volumeControlEnabled) {
                mhVolumeButtonRenderer = null;
                return result;
              }

              var volumeCommand = {
                customAction: { action: MH_VOLUME_CONTROL_BUTTON_ACTION, parameters: [] },
                commandMetadata: { webCommandMetadata: { clientAction: true } }
              };
              var oldButton = volumeItem && volumeItem.button &&
                (volumeItem.button.buttonRenderer || volumeItem.button.toggleButtonRenderer) || {};
              var oldCommand = oldButton.command || oldButton.defaultServiceEndpoint || volumeCommand;

              if (!volumeItem) {
                volumeItem = {
                  type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_VOLUME',
                  button: { buttonRenderer: {
                    isDisabled: false,
                    text: { runs: [{ text: 'Volume' }] },
                    icon: { iconType: mhGetVolumeIconType(currentVideo ? Math.round(currentVideo.volume * 100) : 0) },
                    command: volumeCommand,
                    trackingParams: null
                  } }
                };
              } else {
                volumeItem.type = 'TRANSPORT_CONTROLS_BUTTON_TYPE_VOLUME';
                volumeItem.button = { buttonRenderer: {
                  isDisabled: !!oldButton.isDisabled,
                  text: { runs: [{ text: 'Volume' }] },
                  icon: { iconType: mhGetVolumeIconType(currentVideo ? Math.round(currentVideo.volume * 100) : 0) },
                  command: oldCommand,
                  trackingParams: oldButton.trackingParams || null
                } };
              }

              result.unshift(volumeItem);

              // Keep Volume action in the player row.

              var volumeButton = volumeItem.button && volumeItem.button.buttonRenderer;
              if (volumeButton) {
                mhVolumeButtonRenderer = volumeButton;
                mhUpdateVolumeButtonLabel(true);
              }
              return result;
            };

            wrappedMethod.__mhVolumeButtonPatched = true;
            target[name] = wrappedMethod;
          })(instance, methodName, method);
        }
        return instance;
      }

      WrappedPlayerActions.prototype = originalConstructor.prototype;
      WrappedPlayerActions.__mhVolumeButtonPatched = true;
      table[constructorKey] = WrappedPlayerActions;
      return true;
    } catch(e) {
      return false;
    }
  }

  function mhSetVolumeButtonHidden(hidden) {
    var nextHidden = hidden === true;
    if (volumeButtonHidden === nextHidden) return;
    volumeButtonHidden = nextHidden;
    if (volumeButtonHidden) mhVolumeButtonRenderer = null;
    // Update the player row when the button setting changes.
    try {
      var owner = mhPlayerActionsInstance;
      if (owner) {
        if (typeof owner.K === 'function') {
          owner.K({ _mhVolumeRefreshRevision: ++mhVolumeRefreshRevision });
        }
        if (typeof owner.Ha === 'function') owner.Ha();
      }
    } catch(e) {}
  }

  function startPlayerVolumeButtonHook() {
    var attempts = 0;
    var retryTimer = null;
    var maxAttempts = 20;

    function stopRetrying() {
      if (retryTimer) clearInterval(retryTimer);
      retryTimer = null;
    }

    function tryInstall() {

      if (mhInstallPlayerVolumeButton()) {
        stopRetrying();
        return true;
      }

      attempts++;
      if (attempts >= maxAttempts) stopRetrying();
      return false;
    }

    function restartInstallation() {
      stopRetrying();
      attempts = 0;

      if (tryInstall()) return;

      retryTimer = setInterval(tryInstall, 250);
    }

    restartInstallation();
    window.addEventListener('yt-navigate-finish', restartInstallation, false);
  }
  document.addEventListener('volumechange', mhUpdateVolumeButtonLabel, true);
  document.addEventListener('volumechange', mhSyncMuteToast, true);
  function deactivateVolumeControl() {
    volumeControlActive = false;
    mhUpdateVolumeButtonLabel();
  }
  function activateVolumeControl() {
    if (!volumeControlEnabled) return;
    volumeControlActive = true;
    mhUpdateVolumeButtonLabel();

  }

  function mhSetVolumeControlEnabled(enabled) {
    volumeControlEnabled = enabled !== false;
    if (volumeControlEnabled) return;
    deactivateVolumeControl();
    if (currentVideo && youtubeNativeVolume !== null) {
      try { currentVideo.volume = youtubeNativeVolume; } catch(e) {}
    }
  }

  function mhHandleVolumeControlCommand() {
    if (!volumeControlEnabled || !currentVideo) return true;
    if (mhVolumeButtonLongPressTriggered || Date.now() < mhVolumeButtonLongPressGuardUntil) {
      mhVolumeButtonLongPressTriggered = false;
      return true;
    }
    mhToggleMuteUsingVolumeState();
    return true;
  }
  // Toggle mute from the player-row Volume button.
  document.addEventListener('click', function(event) {
    if (!volumeControlEnabled || !currentVideo || volumeButtonHidden) return;
    var target = event && event.target;
    var button = target && target.closest ? target.closest('ytlr-player-actions-container ytlr-button-renderer') : null;
    if (!button) return;
    var container = button.querySelector('yt-button-container');
    var label = (container && container.getAttribute('aria-label')) ||
      button.getAttribute('aria-label') || '';
    if (label.indexOf('Volume') !== 0) return;
    if (event.preventDefault) event.preventDefault();
    if (event.stopPropagation) event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    mhHandleVolumeControlCommand();
  }, true);

  var mhVolumeOverlay = null;
  function mhCloneCobaltPlayerIcon(iconType, callback) {
    try {
      var root = document.querySelector('ytlr-player-actions-container');
      var rows = root ? root.querySelectorAll('ytlr-button-renderer') : [];
      var found = null;
      for (var i = 0; i < rows.length; i++) {
        var button = rows[i].querySelector('yt-button-container');
        var label = button && (button.getAttribute('aria-label') || '');
        if (label.indexOf('Volume') === 0) {
          found = button.querySelector('yt-icon, yt-icon-shape, svg');
          if (found) break;
        }
      }
      var clone = found ? found.cloneNode(true) : null;
      if (callback) callback(clone);
      return clone;
    } catch(e) {
      if (callback) callback(null);
      return null;
    }
  }

  // Refresh the icon briefly after Cobalt rebuilds the player row.
  var mhVolumeIconRefreshTimer = null;
  var MH_ICON_REFRESH_INTERVAL_MS = 250;
  var MH_ICON_REFRESH_DURATION_MS = 5000;

  function mhStartVolumeIconRefresh() {
    if (mhVolumeIconRefreshTimer) clearInterval(mhVolumeIconRefreshTimer);
    var startedAt = Date.now();
    function refresh() {
      if (!mhVolumeOverlay) return;
      var host = mhVolumeOverlay.querySelector('.mh-volume-overlay-icon');
      var value = Math.max(0, Math.min(100, Math.round(currentVideo ? currentVideo.volume * 100 : 0)));
      if (!host) return;

      // When the player volume button is hidden in settings, show the supplied
      // PNG directly as a CSS background image in the floating volume slider.
      if (volumeButtonHidden) {
        host.textContent = '';
        // Choose the icon based on the current volume level.
        var customVolumeIconData = value === 0
          ? window.__MH_IMAGES.volumeOff
          : (value < 50 ? window.__MH_IMAGES.volumeDown : window.__MH_IMAGES.volumeUp);

        host.style.cssText = 'width:35px;height:35px;display:block;opacity:0.75;background-image:url("' + customVolumeIconData + '");background-repeat:no-repeat;background-position:center;background-size:35px 35px;';
        return;
      }

      // Use Cobalt's native icon when the custom button is visible.
      host.style.backgroundImage = 'none';
      host.textContent = '';
      mhCloneCobaltPlayerIcon(mhGetVolumeIconType(value), function(nativeIcon) {
        if (!mhVolumeOverlay || host !== mhVolumeOverlay.querySelector('.mh-volume-overlay-icon')) return;
        if (volumeButtonHidden) return;
        if (nativeIcon) {
          host.textContent = '';
          nativeIcon.style.cssText = 'width:35px;height:35px;display:block;color:#fff;fill:#fff;pointer-events:none;';
          nativeIcon.setAttribute('aria-hidden', 'true');
          nativeIcon.setAttribute('focusable', 'false');
          host.appendChild(nativeIcon);
        }
      });
    }
    refresh();
    mhVolumeIconRefreshTimer = setInterval(function() {
      if (Date.now() - startedAt >= MH_ICON_REFRESH_DURATION_MS) {
        clearInterval(mhVolumeIconRefreshTimer);
        mhVolumeIconRefreshTimer = null;
        return;
      }
      refresh();
    }, MH_ICON_REFRESH_INTERVAL_MS);
  }

  // Restart icon refreshes when Cobalt rebuilds the player row.
  var mhPlayerActionIconObserver = null;
  function mhObservePlayerActionIconRenders() {
    if (mhPlayerActionIconObserver || !document.body || typeof MutationObserver === 'undefined') return;
    mhPlayerActionIconObserver = new MutationObserver(function(mutations) {
      var relevant = false;
      for (var i = 0; i < mutations.length && !relevant; i++) {
        var target = mutations[i].target;
        if (target && target.closest && target.closest('ytlr-player-actions-container')) relevant = true;
        var nodes = mutations[i].addedNodes || [];
        for (var j = 0; j < nodes.length && !relevant; j++) {
          var node = nodes[j];
          if (node.nodeType === 1 &&
              ((node.matches && node.matches('ytlr-player-actions-container')) ||
               (node.querySelector && node.querySelector('ytlr-player-actions-container')))) relevant = true;
        }
      }
      if (!relevant) return;
      if (mhVolumeOverlay && mhVolumeOverlay.style.display !== 'none') mhStartVolumeIconRefresh();
    });
    mhPlayerActionIconObserver.observe(document.body, { childList: true, subtree: true });
  }
  mhObservePlayerActionIconRenders();

  function showVolumeOverlay(percent) {
    try {
      if (!mhVolumeOverlay) {
        mhVolumeOverlay = document.createElement('div');
        mhVolumeOverlay.style.cssText = 'position:fixed;left:0;right:auto;top:50%;transform:translateY(-50%);z-index:2147483647;display:none;pointer-events:none;box-sizing:border-box;width:60px;height:355px;padding:24px 9px 22px;border-radius:50px;background:rgba(102,102,102,0.37);color:#fff;font-family:Arial,sans-serif;box-shadow:0 3px 18px rgba(0,0,0,0.32);display:none;flex-direction:column;align-items:center;justify-content:space-between;';
        var volumeNumberOpacity = 0.75;
        var volumeIconOpacity = 0.75;
        var number = document.createElement('div'); number.style.cssText = 'font-size:32px;font-weight:400;line-height:1;color:#fff;opacity:' + volumeNumberOpacity + ';transform:translateY(10px);'; number.className = 'mh-volume-number';
        var track = document.createElement('div'); track.style.cssText = 'position:relative;width:9px;height:220px;border-radius:9px;background:rgba(100,100,100,1);opacity:1;overflow:hidden;flex:none;';
        var fill = document.createElement('div'); fill.style.cssText = 'position:absolute;left:0;right:0;bottom:0;height:0%;border-radius:9px;background:#fff;opacity:1;transition:height 80ms linear;'; fill.className = 'mh-volume-fill'; track.appendChild(fill);
        var icon = document.createElement('div'); icon.style.cssText = 'width:35px;height:35px;display:flex;align-items:center;justify-content:center;color:#fff;fill:#fff;opacity:' + volumeIconOpacity + ';';
        icon.className = 'mh-volume-overlay-icon';
        mhVolumeOverlay.appendChild(number); mhVolumeOverlay.appendChild(track); mhVolumeOverlay.appendChild(icon);
      }
      if (!mhVolumeOverlay.parentNode && document.body) document.body.appendChild(mhVolumeOverlay);
      mhVolumeOverlay.style.left = Math.max(0, window.innerWidth - 72 - 75) + 'px';
      mhVolumeOverlay.style.top = Math.round(window.innerHeight / 2) + 'px';
      var value = Math.max(0, Math.min(100, Math.round(percent)));
      mhVolumeOverlay.querySelector('.mh-volume-number').textContent = value;
      mhVolumeOverlay.querySelector('.mh-volume-fill').style.height = value + '%';

      mhVolumeOverlay.style.display = 'flex';
      mhStartVolumeIconRefresh();
      clearTimeout(volumeToastTimer);
      volumeToastTimer = setTimeout(function() { if (mhVolumeOverlay) mhVolumeOverlay.style.display = 'none'; }, 3000);
    } catch(e) {}
  }
  function showVolume() {
    if (!volumeControlEnabled || !currentVideo) return;
    var percent = Math.round(currentVideo.volume * 100);
    mhUpdateVolumeButtonLabel();
    showVolumeOverlay(percent);
  }
  function suppressVolumeControlEvent(event) {
    if (event.preventDefault) event.preventDefault();
    if (event.stopPropagation) event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    event.cancelBubble = true;
    if (event.returnValue !== undefined) event.returnValue = false;
  }
  function mhIsVolumeButtonFocused() {
    var node = document.activeElement;
    for (var depth = 0; node && depth < 10; depth++, node = node.parentElement) {
      var tag = String(node.tagName || '').toLowerCase();
      var label = String((node.getAttribute &&
        (node.getAttribute('aria-label') || node.getAttribute('label') || node.getAttribute('title'))) || '')
        .toLowerCase().replace(/\s+/g, ' ').trim();
      var isButton = tag === 'yt-button-container' || tag === 'yt-button-view-model' ||
        tag === 'ytlr-button-renderer' || tag === 'yt-button-shape' ||
        (node.getAttribute && node.getAttribute('role') === 'button');
      if (isButton && /^volume(?:\s|$)/.test(label)) return true;
      if (tag === 'ytlr-button-renderer') {
        var text = String(node.textContent || '').toLowerCase().replace(/\s+/g, ' ').trim();
        if (/^volume(?:\s|$)/.test(text)) return true;
      }
    }
    return false;
  }
  function mhIsVolumeButtonActivateKey(code, key) {
    return code === 32768 || code === 13 || code === 32 || code === 88 ||
      key === 'Enter' || key === ' ' || key === 'Spacebar' || key === 'x' || key === 'X';
  }
  function mhVolumeButtonLongPressKeyDown(event) {
    if (!volumeControlEnabled || !mhIsVolumeButtonFocused()) return;
    var key = event.key || '';
    var code = event.keyCode || event.which || 0;
    if (!mhIsVolumeButtonActivateKey(code, key)) return;
    if (mhVolumeButtonPressTimer || mhVolumeButtonLongPressTriggered) return;
    mhVolumeButtonPressCode = code || 1;

    mhVolumeButtonPressTimer = setTimeout(function() {
      mhVolumeButtonPressTimer = null;
      if (!mhVolumeButtonPressCode || !mhIsVolumeButtonFocused() || !currentVideo) return;
      mhVolumeButtonLongPressTriggered = true;
      mhVolumeButtonLongPressGuardUntil = Date.now() + 1800;

      if (currentVideo.volume > 0.001) {
        mhVolumeBeforeMute = currentVideo.volume;
        preferredVolume = currentVideo.volume > 0 ? currentVideo.volume : preferredVolume;
        preferredVolume = 0;
      } else {
        var restoreVolume = mhVolumeBeforeMute !== null && mhVolumeBeforeMute > 0.001 ?
          mhVolumeBeforeMute : (preferredVolume > 0.001 ? preferredVolume : 1);
        preferredVolume = Math.max(0, Math.min(1, restoreVolume));
        mhVolumeBeforeMute = null;
      }

      try {
        currentVideo.volume = preferredVolume;
        localStorage.setItem('custom_volume', String(preferredVolume));
      } catch(e) {}
      mhUpdateVolumeButtonLabel();
      mhSyncMuteToast();
    }, 1000);
  }
  function mhVolumeButtonLongPressKeyUp(event) {
    if (!mhVolumeButtonPressCode) return;
    var key = event.key || '';
    var code = event.keyCode || event.which || 0;
    if (code && mhVolumeButtonPressCode !== 1 && code !== mhVolumeButtonPressCode &&
        !mhIsVolumeButtonActivateKey(code, key)) return;

    if (mhVolumeButtonPressTimer) {
      clearTimeout(mhVolumeButtonPressTimer);
      mhVolumeButtonPressTimer = null;
    }
    mhVolumeButtonPressCode = 0;
    if (mhVolumeButtonLongPressTriggered || Date.now() < mhVolumeButtonLongPressGuardUntil) {
      suppressVolumeControlEvent(event);
      setTimeout(function() { mhVolumeButtonLongPressTriggered = false; }, 2200);
    }
  }
  // Handle right-stick volume input directly.
  var mhNativeRightStickHoldTimer = null;
  var mhNativeRightStickDirection = 0;
  var mhNativeRightStickAdjustStart = 0;
  var mhNativeRightStickAdjustDirection = 0;
  var mhNativeRightStickLastAdjustAt = 0;

  window.__mhNativeRightStickVolume = function(direction) {
    direction = direction > 0 ? 1 : (direction < 0 ? -1 : 0);

    if (!volumeControlEnabled) return;

    if (direction === 0) {
      if (mhNativeRightStickHoldTimer) {
        clearTimeout(mhNativeRightStickHoldTimer);
        mhNativeRightStickHoldTimer = null;
      }
      mhNativeRightStickDirection = 0;
      mhNativeRightStickAdjustStart = 0;
      mhNativeRightStickAdjustDirection = 0;
      mhNativeRightStickLastAdjustAt = 0;
      return;
    }

    if (!volumeControlActive) {
      // Activate volume control on the first right-stick movement.
      if (!currentVideo) return;
      if (mhNativeRightStickHoldTimer) {
        clearTimeout(mhNativeRightStickHoldTimer);
        mhNativeRightStickHoldTimer = null;
      }
      mhNativeRightStickDirection = direction;
      activateVolumeControl();
      showVolume();

    }

    if (!currentVideo) return;
    if (mhNativeRightStickAdjustDirection !== direction) {
      mhNativeRightStickAdjustDirection = direction;
      mhNativeRightStickAdjustStart = Date.now();
      mhNativeRightStickLastAdjustAt = 0;
    }
    // Adjust by 1% every 120 ms, increasing to 3% after one second.
    var now = Date.now();
    if (mhNativeRightStickLastAdjustAt && now - mhNativeRightStickLastAdjustAt < 120) return;
    mhNativeRightStickLastAdjustAt = now;
    var step = (now - mhNativeRightStickAdjustStart >= 1000) ? 0.03 : 0.01;
    preferredVolume = Math.max(0, Math.min(1, currentVideo.volume + direction * step));
    currentVideo.volume = preferredVolume;
    try { localStorage.setItem('custom_volume', String(preferredVolume)); } catch(e) {}
    showVolume();
  };

  function mhToggleMuteUsingVolumeState() {
    if (!currentVideo) return;
    if (currentVideo.volume > 0.001) {
      mhVolumeBeforeMute = currentVideo.volume;
      preferredVolume = currentVideo.volume;
      preferredVolume = 0;
    } else {
      var restoreVolume = mhVolumeBeforeMute !== null && mhVolumeBeforeMute > 0.001 ?
        mhVolumeBeforeMute : (preferredVolume > 0.001 ? preferredVolume : 1);
      preferredVolume = Math.max(0, Math.min(1, restoreVolume));
      mhVolumeBeforeMute = null;
    }
    try {
      currentVideo.volume = preferredVolume;
      localStorage.setItem('custom_volume', String(preferredVolume));
    } catch(e) {}
    mhUpdateVolumeButtonLabel();
    mhSyncMuteToast();
  }

  // Expose the R3 mute action to controller_input.js.
  window.__mhNativeToggleMute = function() {
    if (!volumeControlEnabled || !currentVideo) return false;
    mhToggleMuteUsingVolumeState();
    return true;
  };

  document.addEventListener('keydown', mhVolumeButtonLongPressKeyDown, true);
  document.addEventListener('keyup', mhVolumeButtonLongPressKeyUp, true);

  startPlayerVolumeButtonHook();
