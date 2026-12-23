    // Start native controller polling after Cobalt is ready.
    (function installNativeControllerInput() {
      if (window.__ytNativeControllerInputInstalled) return;
      window.__ytNativeControllerInputInstalled = true;

      var wasUp = false, wasR3 = false, wasL3 = false, wasRightLeft = false, wasRightRight = false, busy = false;
      var wasTouchClick = false, wasTouching = false, wasTwoFingerTouch = false;
      var topLeftHoldTimer = null, topLeftHoldTriggered = false;
      var bottomLeftHoldTimer = null, bottomLeftHoldTriggered = false;
      var topRightHoldTimer = null, topRightHoldTriggered = false;
      var dimmerHoldTimer = null, dimmerHoldTriggered = false;
      var swipeStartX = 0, swipeStartY = 0, swipeLastX = 0, swipeLastY = 0;
      var touchHoldStartedAt = 0, touchHoldLastSeekAt = 0, touchHoldSeekActive = false;
      var reportedBridge = false, reportedInput = false;
      var proxyPort = 4040;

      function invokeKey(source, keyCode) {
        // Dispatch the key sequence through the page and window.
        var key = String.fromCharCode(keyCode).toLowerCase();
        var code = 'Key' + String.fromCharCode(keyCode);
        ['keydown', 'keypress', 'keyup'].forEach(function(type) {
          var event = null;
          try {
            event = new KeyboardEvent(type, {
              key: key, code: code, keyCode: keyCode, which: keyCode,
              charCode: type === 'keypress' ? keyCode + 32 : 0,
              bubbles: true, cancelable: true, repeat: false
            });
          } catch (e) {}
          if (!event) {
            try { event = document.createEvent('Event'); event.initEvent(type, true, true); } catch (e2) {}
          }
          if (event) {
            ['key', 'code', 'keyCode', 'which', 'charCode', 'repeat'].forEach(function(name) {
              var value = name === 'key' ? key : name === 'code' ? code :
                name === 'keyCode' || name === 'which' ? keyCode :
                name === 'charCode' ? (type === 'keypress' ? keyCode + 32 : 0) : false;
              try { Object.defineProperty(event, name, { get: function() { return value; } }); } catch (e3) {}
            });
            try { document.dispatchEvent(event); } catch (e4) {}
            try {
              var winEvent = new KeyboardEvent(type, { key: key, code: code, keyCode: keyCode, which: keyCode, bubbles: true, cancelable: true });
              window.dispatchEvent(winEvent);
            } catch (e5) {}
          }
        });
      }

      // Map the touchpad's centre and four corner click zones.
      function isCentre(x, y) { return x >= 384 && x < 1536 && y >= 188 && y < 753; }
      function cornerClickKey(x, y) {
        var left = x < 384, right = x >= 1536;
        var top = y < 188, bottom = y >= 753;
        if (left && top) return 'top-left';
        if (right && top) return 'top-right';
        if (left && bottom) return 'bottom-left';
        if (right && bottom) return 'bottom-right';
        return 'centre';
      }

      function toggleVideoPlayback() {
        var videos = document.getElementsByTagName('video');
        var video = null;
        for (var i = 0; i < videos.length; i++) {
          if (videos[i] && isFinite(videos[i].duration) && videos[i].duration > 0) {
            video = videos[i];
            break;
          }
        }
        if (!video) return false;
        try {
          if (video.paused || video.ended) {
            var playResult = video.play();
            if (playResult && typeof playResult.catch === 'function') playResult.catch(function() {});
          } else {
            video.pause();
          }
          return true;
        } catch (e) {
          return false;
        }
      }

      function seekVideoBySeconds(direction, seconds) {
        var videos = document.getElementsByTagName('video');
        var video = null;
        for (var i = 0; i < videos.length; i++) {
          if (videos[i] && !videos[i].paused && isFinite(videos[i].duration) && videos[i].duration > 0) {
            video = videos[i];
            break;
          }
        }
        if (!video) return false;
        var target = video.currentTime + (direction * seconds);
        target = Math.max(0, Math.min(video.duration, target));
        try {
          video.currentTime = target;
          return true;
        } catch (e) {
          return false;
        }
      }

      function tryPort(port) {
        return fetch('http://127.0.0.1:' + port + '/__controller_state', { cache: 'no-store' })
          .then(function(response) {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
          });
      }

      function pollNativePad() {
        if (busy) return;
        busy = true;
        var ports = [proxyPort];
        for (var p = 4040; p <= 4049; p++) if (p !== proxyPort) ports.push(p);
        var chain = Promise.reject(new Error('No proxy response'));
        ports.forEach(function(port) {
          chain = chain.catch(function() {
            return tryPort(port).then(function(state) {
              proxyPort = port;
              return state;
            });
          });
        });
        chain.then(function(state) {
          if (!state || state.available !== true) {
            if (!reportedBridge) {
              reportedBridge = true;
            }
            wasUp = false; wasR3 = false; wasL3 = false; wasRightLeft = false; wasRightRight = false;
            if (typeof window.__mhNativeRightStickVolume === 'function') window.__mhNativeRightStickVolume(0);
            return;
          }
          if (!reportedBridge) {
            reportedBridge = true;
          }
          // Send vertical right-stick input directly to volume control.
          var nativeVolumeDirection = state.up && !state.down ? 1 :
            (state.down && !state.up ? -1 : 0);
          if (typeof window.__mhNativeRightStickVolume === 'function') {
            window.__mhNativeRightStickVolume(nativeVolumeDirection);
          }
          // Send one key event when either horizontal direction is pressed.
          if (state.left && !wasRightLeft) invokeKey('Right stick left', 398);
          if (state.right && !wasRightRight) invokeKey('Right stick right', 399);
          wasRightLeft = !!state.left;
          wasRightRight = !!state.right;
          if (state.r3 && !wasR3) {
            if (typeof window.__mhNativeToggleMute === 'function') {
              window.__mhNativeToggleMute();
            }
          }
          // L3 sends its own key event; left-stick movement is otherwise untouched.
          if (state.l3 && !wasL3) invokeKey('L3 press', 395);
          wasL3 = !!state.l3;

          // Handle touchpad clicks and horizontal swipe seeking.
          var touchClick = !!state.touch_click;
          var fingers = Number(state.touch_fingers) || 0;
          var touching = fingers > 0;
          // Open the controller legend once per two-finger touch.
          var twoFingerTouch = fingers >= 2 && !touchClick;
          if (twoFingerTouch && !wasTwoFingerTouch && typeof window.__mhOpenControllerLegend === 'function') {
            window.__mhOpenControllerLegend();
          }
          wasTwoFingerTouch = twoFingerTouch;
          var tx = Number(state.touch0_x) || 0;
          var ty = Number(state.touch0_y) || 0;

          if (touchClick && !wasTouchClick) {
            var clickX = touching ? tx : swipeLastX;
            var clickY = touching ? ty : swipeLastY;
            var clickKey = cornerClickKey(clickX, clickY);
            if (clickKey === 'top-left') {
              // Short press opens the native menu; a 500 ms hold opens the legacy menu.
              topLeftHoldTriggered = false;
              if (topLeftHoldTimer) window.clearTimeout(topLeftHoldTimer);
              topLeftHoldTimer = window.setTimeout(function() {
                topLeftHoldTimer = null;
                if (!wasTouchClick || topLeftHoldTriggered) return;
                topLeftHoldTriggered = true;
                if (typeof window.__mhOpenLegacyMenu === 'function') {
                  window.__mhOpenLegacyMenu();
                }
              }, 500);
            } else if (clickKey === 'centre') {
              // Toggle playback directly for a centre click.
              toggleVideoPlayback();
            } else if (clickKey === 'bottom-left') {
              // Short press opens speed settings; a 500 ms hold selects 1x.
              bottomLeftHoldTriggered = false;
              if (bottomLeftHoldTimer) window.clearTimeout(bottomLeftHoldTimer);
              bottomLeftHoldTimer = window.setTimeout(function() {
                bottomLeftHoldTimer = null;
                if (!wasTouchClick || bottomLeftHoldTriggered) return;
                bottomLeftHoldTriggered = true;
                if (typeof window.__mhSetNormalPlaybackSpeed === 'function') {
                  window.__mhSetNormalPlaybackSpeed();
                }
              }, 500);
            } else if (clickKey === 'top-right') {
              // Top-right sends keycode 400 on press or 401 after a 500 ms hold.
              topRightHoldTriggered = false;
              if (topRightHoldTimer) window.clearTimeout(topRightHoldTimer);
              topRightHoldTimer = window.setTimeout(function() {
                topRightHoldTimer = null;
                if (!wasTouchClick || topRightHoldTriggered) return;
                topRightHoldTriggered = true;
                invokeKey('Touchpad top-right hold', 401);
              }, 500);
            } else if (clickKey === 'bottom-right') {
              // Short press adjusts dimming; a 500 ms hold clears it.
              dimmerHoldTriggered = false;
              if (dimmerHoldTimer) window.clearTimeout(dimmerHoldTimer);
              dimmerHoldTimer = window.setTimeout(function() {
                dimmerHoldTimer = null;
                if (!wasTouchClick || dimmerHoldTriggered) return;
                dimmerHoldTriggered = true;
                if (typeof window.__mhClearScreenDimmer === 'function') {
                  window.__mhClearScreenDimmer();
                }
              }, 500);
            }
          }
          if (!touchClick && wasTouchClick) {
            if (topLeftHoldTimer) {
              window.clearTimeout(topLeftHoldTimer);
              topLeftHoldTimer = null;
              if (!topLeftHoldTriggered && typeof window.__mhOpenAdlessTubeMenu === 'function') {
                window.__mhOpenAdlessTubeMenu();
              }
            }
            topLeftHoldTriggered = false;
            if (bottomLeftHoldTimer) {
              window.clearTimeout(bottomLeftHoldTimer);
              bottomLeftHoldTimer = null;
              if (!bottomLeftHoldTriggered && typeof window.__mhOpenPlaybackSpeedMenu === 'function') {
                window.__mhOpenPlaybackSpeedMenu();
              }
            }
            bottomLeftHoldTriggered = false;
            if (topRightHoldTimer) {
              window.clearTimeout(topRightHoldTimer);
              topRightHoldTimer = null;
              if (!topRightHoldTriggered) {
                invokeKey('Touchpad top-right press', 400);
              }
            }
            topRightHoldTriggered = false;
            if (dimmerHoldTimer) {
              window.clearTimeout(dimmerHoldTimer);
              dimmerHoldTimer = null;
              if (!dimmerHoldTriggered && typeof window.__mhStepScreenDimmer === 'function') {
                window.__mhStepScreenDimmer();
              }
            }
            dimmerHoldTriggered = false;
          }

          if (touching && !wasTouching) {
            swipeStartX = tx;
            swipeStartY = ty;
            swipeLastX = tx;
            swipeLastY = ty;
            touchHoldStartedAt = Date.now();
            touchHoldLastSeekAt = 0;
            touchHoldSeekActive = false;
          } else if (touching && wasTouching) {
            swipeLastX = tx;
            swipeLastY = ty;

            // Holding a finger still in the centre starts repeat seeking; movement remains a swipe.
            var holdMoveX = Math.abs(tx - swipeStartX);
            var holdMoveY = Math.abs(ty - swipeStartY);
            var holdIsStationary = holdMoveX < 70 && holdMoveY < 70;
            if (!touchClick && fingers === 1 && isCentre(swipeStartX, swipeStartY) &&
                holdIsStationary && !touchHoldSeekActive &&
                Date.now() - touchHoldStartedAt >= 450) {
              touchHoldSeekActive = true;
              touchHoldLastSeekAt = 0;
            }
            if (touchHoldSeekActive && !touchClick && fingers === 1 &&
                isCentre(swipeStartX, swipeStartY) && holdIsStationary) {
              var holdNow = Date.now();
              if (!touchHoldLastSeekAt || holdNow - touchHoldLastSeekAt >= 700) {
                seekVideoBySeconds(swipeStartX < 960 ? -1 : 1, 1);
                touchHoldLastSeekAt = holdNow;
              }
            }
          } else if (!touching && wasTouching) {
            var dx = swipeLastX - swipeStartX;
            var dy = swipeLastY - swipeStartY;
            if (!touchHoldSeekActive && isCentre(swipeStartX, swipeStartY) &&
                Math.abs(dx) >= 150 && Math.abs(dx) > Math.abs(dy) * 1.25) {
              // Use a 3-second seek for shorter swipes and 5 seconds for longer ones.
              var seekSeconds = Math.abs(dx) >= 260 ? 5 : 3;
              seekVideoBySeconds(dx < 0 ? -1 : 1, seekSeconds);
            }
            touchHoldStartedAt = 0;
            touchHoldLastSeekAt = 0;
            touchHoldSeekActive = false;
          }

          wasUp = !!state.up; wasR3 = !!state.r3;
          wasTouchClick = touchClick;
          wasTouching = touching;
        }).catch(function(error) {
          if (!reportedBridge) {
            reportedBridge = true;
          }
          wasUp = false; wasR3 = false; wasL3 = false; wasRightLeft = false; wasRightRight = false;
          if (typeof window.__mhNativeRightStickVolume === 'function') window.__mhNativeRightStickVolume(0);
        }).then(function() { busy = false; });
      }

      // Wait for YouTube to initialize before polling the controller.
      window.setTimeout(function() {
        pollNativePad();
        window.setInterval(pollNativePad, 150);
      }, 6000);
    })();