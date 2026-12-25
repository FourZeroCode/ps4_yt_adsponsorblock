  // --------------------------------------------------------------------------
  // UPDATE MANAGEMENT
  // --------------------------------------------------------------------------
  var updatePromptShown = false;
  var activeUpdateKeyHandler = null;
  var activeUpdateKeyUpHandler = null;
  var activeUpdateKeyPressHandler = null;
  var updateInputGuardUntil = 0;
  function suppressUpdateInputEvent(event) { if (event.preventDefault) event.preventDefault(); if (event.stopPropagation) event.stopPropagation(); if (event.stopImmediatePropagation) event.stopImmediatePropagation(); if (event.returnValue !== undefined) event.returnValue = false; event.cancelBubble = true; }
  window.addEventListener('keydown', function(event) {
    if (activeUpdateKeyHandler) activeUpdateKeyHandler(event); else if (Date.now() < updateInputGuardUntil) suppressUpdateInputEvent(event);
  }, true);
  window.addEventListener('keyup', function(event) {
    if (activeUpdateKeyUpHandler) activeUpdateKeyUpHandler(event); else if (Date.now() < updateInputGuardUntil) suppressUpdateInputEvent(event);
  }, true);
  window.addEventListener('keypress', function(event) {
    if (activeUpdateKeyPressHandler) activeUpdateKeyPressHandler(event); else if (Date.now() < updateInputGuardUntil) suppressUpdateInputEvent(event);
  }, true);
  function showUpdatePrompt(version) {
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;top:72px;right:72px;z-index:2147483647;display:block;pointer-events:auto;font-family:inherit;';
    var panel = document.createElement('div'); panel.tabIndex = -1;
    panel.style.cssText = 'pointer-events:auto;display:inline-block;vertical-align:top;box-sizing:border-box;width:auto;max-width:calc(100vw - 144px);padding:26px 24px;border:0;border-radius:17px;background:rgba(24,24,24,1);color:#fff;text-align:left;box-shadow:none;';
    var title = document.createElement('div'); title.textContent = 'AdlessTube'; title.style.cssText = 'font-family:inherit;font-size:30px;font-weight:500;color:#f1f1f1;margin-bottom:14px;text-align:left;position:relative;top:1px;';
    var detail = document.createElement('div'); detail.textContent = 'Version ' + version + ' is available'; detail.style.cssText = 'font-family:inherit;font-size:24px;font-weight:400;color:#aaa;text-align:left;margin-bottom:12px;';
    var buttons = document.createElement('div'); buttons.style.cssText = 'display:flex;justify-content:center;';
    var later = document.createElement('button'); later.textContent = 'Later'; later.style.cssText = '-webkit-appearance:none;appearance:none;font-size:20px;font-weight:bold;padding:12px 18px;border:0;border-radius:12px;outline:none;box-shadow:none;background:#333;color:#fff;';
    var buttonSpacer = document.createElement('div'); buttonSpacer.style.cssText = 'width:10px;min-width:10px;height:1px;flex:0 0 10px;';
    var update = document.createElement('button'); update.textContent = 'Update'; update.style.cssText = '-webkit-appearance:none;appearance:none;font-size:20px;font-weight:bold;padding:12px 18px;border:0;border-radius:12px;outline:none;box-shadow:none;background:#fff;color:#111;';
    var selected = 1;
    var pendingActivate = false;
    var directionHeld = {};
    var suspendedBackground = [];
    function suspendBackground() {
      try {
        var active = document.activeElement;
        if (active && active !== document.body && active.blur) active.blur();
        var children = document.body ? document.body.children : [];
        for (var n = 0; n < children.length; n++) {
          var node = children[n];
          if (!node || node === overlay) continue;
          suspendedBackground.push({node:node, inert:!!node.inert, ariaHidden:node.getAttribute('aria-hidden'), pointerEvents:node.style.pointerEvents});
          node.inert = true;
          node.setAttribute('aria-hidden', 'true');
          node.style.pointerEvents = 'none';
        }
      } catch(e) {}
    }
    function restoreBackground() {
      for (var n = 0; n < suspendedBackground.length; n++) {
        var saved = suspendedBackground[n]; var node = saved.node;
        if (!node) continue;
        try { node.inert = saved.inert; if (saved.ariaHidden === null) node.removeAttribute('aria-hidden'); else node.setAttribute('aria-hidden', saved.ariaHidden); node.style.pointerEvents = saved.pointerEvents; } catch(e) {}
      }
      suspendedBackground = [];
    }
    function closePrompt() { updateInputGuardUntil = Date.now() + 650; activeUpdateKeyHandler = null; activeUpdateKeyUpHandler = null; activeUpdateKeyPressHandler = null; window.removeEventListener('keydown', keyHandler, true); window.removeEventListener('keyup', keyUpHandler, true); window.removeEventListener('keypress', keyPressHandler, true); window.removeEventListener('click', clickGuard, true); window.removeEventListener('pointerdown', pointerGuard, true); window.removeEventListener('pointerup', pointerGuard, true); window.removeEventListener('mousedown', pointerGuard, true); window.removeEventListener('mouseup', pointerGuard, true); window.removeEventListener('touchstart', pointerGuard, true); window.removeEventListener('touchend', pointerGuard, true); window.removeEventListener('focusin', focusGuard, true); restoreBackground(); if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }
    function paint() { later.style.background = selected === 0 ? '#fff' : '#333'; later.style.color = selected === 0 ? '#111' : '#fff'; update.style.background = selected === 1 ? '#fff' : '#333'; update.style.color = selected === 1 ? '#111' : '#fff'; }
    later.onclick = function(event) { if (event) { event.preventDefault(); event.stopPropagation(); } closePrompt(); showToast('Update skipped', 'You can update later'); };
    update.onclick = function(event) { if (event) { event.preventDefault(); event.stopPropagation(); } closePrompt(); updateInstallStarted=true; lastUpdateToastState='downloading'; showToast('Downloading update', 'Please wait...'); var r=new XMLHttpRequest(); r.timeout=5000; r.open('GET','http://127.0.0.1:4040/__start_update',true); r.onload=function(){ if(r.status!==200) showToast('Update failed','Could not start installation.'); else pollUpdateStatus(); }; r.onerror=function(){ showToast('Update failed','Could not contact the local updater.'); }; r.send(); };
    var keyUpHandler = function(event) {
      var key = event.key || '';
      var code = event.keyCode || event.which || 0;
      if (code === 37 || code === 32782 || code === 32787) directionHeld[37] = false;
      if (code === 39 || code === 32783 || code === 32788) directionHeld[39] = false;
      var handled = key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Enter' || key === ' ' || key === 'Spacebar' || key === 'x' || key === 'X' || key === 'Escape' || key === 'Backspace' || key === 'o' || key === 'O' || code === 37 || code === 39 || code === 13 || code === 32 || code === 88 || code === 27 || code === 8 || code === 79 || code === 32768 || code === 32769 || code === 32782 || code === 32783 || code === 32787 || code === 32788;
      if (handled) suppressUpdateInputEvent(event);
      if (overlay.parentNode && pendingActivate && (code === 32768 || code === 13 || code === 32 || key === 'Enter' || key === 'x' || key === 'X')) {
        pendingActivate = false; updateInputGuardUntil = Date.now() + 650;
        if (selected === 1) update.onclick(); else later.onclick();
      }
    };
    var keyPressHandler = function(event) {
      if (!overlay.parentNode) return;
      var key = event.key || ''; var code = event.keyCode || event.which || 0;
      if (key === 'Enter' || key === ' ' || key === 'Spacebar' || key === 'x' || key === 'X' || code === 13 || code === 32 || code === 88 || code === 32768 || code === 32769) {
        if (event.preventDefault) event.preventDefault(); if (event.stopPropagation) event.stopPropagation(); if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        if (event.returnValue !== undefined) event.returnValue = false; event.cancelBubble = true;
      }
    };
    var clickGuard = function(event) {
      if (!overlay.parentNode) return;
      var target = event.target;
      if (target && (target === panel || (panel.contains && panel.contains(target)))) return;
      if (event.preventDefault) event.preventDefault(); if (event.stopPropagation) event.stopPropagation(); if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      if (event.returnValue !== undefined) event.returnValue = false; event.cancelBubble = true;
    };
    var pointerGuard = function(event) {
      if (!overlay.parentNode) return;
      var target = event.target;
      if (target && (target === panel || (panel.contains && panel.contains(target)))) return;
      if (event.preventDefault) event.preventDefault(); if (event.stopPropagation) event.stopPropagation(); if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      if (event.returnValue !== undefined) event.returnValue = false; event.cancelBubble = true;
    };
    var focusGuard = function(event) {
      if (!overlay.parentNode) return;
      var target = event.target;
      if (target && (target === panel || (panel.contains && panel.contains(target)))) return;
      try { (selected === 1 ? update : later).focus(); } catch(e) {}
    };
    var keyHandler = function(event) {
      if (!overlay.parentNode) return;
      var key = event.key || '';
      var code = event.keyCode || event.which || 0;
      if (key === 'ArrowLeft' || key === 'ArrowRight' || code === 37 || code === 39 || code === 32782 || code === 32783 || code === 32787 || code === 32788) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        var dirCode = (key === 'ArrowLeft' || code === 37 || code === 32782 || code === 32787) ? 37 : 39;
        if (!directionHeld[dirCode]) { selected = selected === 0 ? 1 : 0; paint(); try { (selected === 1 ? update : later).focus(); } catch(e) {} }
        directionHeld[dirCode] = true;
        return;
      }
      var isBack = key === 'Escape' || key === 'Backspace' || key === 'o' || key === 'O' || code === 27 || code === 8 || code === 79 || code === 32769;
      if (isBack) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        closePrompt();
        return;
      }
      var activate = key === 'Enter'  || key === ' ' || key === 'Spacebar' || key === 'x' || key === 'X' || code === 13 || code === 32 || code === 88 || code === 32768;
      if (activate) {
        suppressUpdateInputEvent(event); pendingActivate = true; return;
      }
      // Let D-pad Up/Down pass through; keep other input inside the update prompt.
      if (!(key === 'ArrowUp' || key === 'ArrowDown' || code === 38 || code === 40)) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      }
    };
    overlay._mhKeyHandler = keyHandler;
    overlay._mhKeyUpHandler = keyUpHandler;
    activeUpdateKeyHandler = keyHandler;
    activeUpdateKeyUpHandler = keyUpHandler;
    activeUpdateKeyPressHandler = keyPressHandler;
    buttons.appendChild(later); buttons.appendChild(buttonSpacer); buttons.appendChild(update); panel.appendChild(title); panel.appendChild(detail); panel.appendChild(buttons); overlay.appendChild(panel); document.body.appendChild(overlay); suspendBackground(); window.addEventListener('click', clickGuard, true); window.addEventListener('pointerdown', pointerGuard, true); window.addEventListener('pointerup', pointerGuard, true); window.addEventListener('mousedown', pointerGuard, true); window.addEventListener('mouseup', pointerGuard, true); window.addEventListener('touchstart', pointerGuard, true); window.addEventListener('touchend', pointerGuard, true); window.addEventListener('focusin', focusGuard, true); paint(); try { update.focus(); } catch(e) {}
  }
  var updateStatusFinished = false;
  var manualUpdateCheckActive = false;
  var updateInstallStarted = false;
  var lastUpdateToastState = '';
  function pollUpdateStatus() {
    if (updateStatusFinished || (updatePromptShown && !updateInstallStarted)) return;
    var ports=[4040,4041,4042,4043,4044,4045,4046,4047,4048,4049];
    var i=0;
    function retryLater() { if (!updateStatusFinished && (!updatePromptShown || updateInstallStarted)) setTimeout(pollUpdateStatus, 1500); }
    function next() {
      if (i>=ports.length) { retryLater(); return; }
      var x=new XMLHttpRequest(); x.timeout=1200;
      x.onload=function() {
        if (x.status!==200) { i++; next(); return; }
        try {
          var st=origParse(x.responseText);
          if (st.state==='available' && !updatePromptShown) { updatePromptShown=true; showUpdatePrompt(st.version||'new'); return; }
          if (st.state==='current') { updateStatusFinished=true; if (manualUpdateCheckActive) { manualUpdateCheckActive=false; showToast('AdlessTube', "Is up to date: Version __MH_VERSION_STRING__"); } return; }
          if (st.state==='error') { updateStatusFinished=true; return; }
          if (st.state==='downloading' && lastUpdateToastState!=='downloading') { lastUpdateToastState='downloading'; showToast('Downloading update', 'Please wait...'); }
          if (st.state==='installing' && lastUpdateToastState!=='installing') { lastUpdateToastState='installing'; showToast('Installing update', 'Finishing up...'); }
          if (st.state==='installed') { updateStatusFinished=true; lastUpdateToastState='installed'; showToast('Update installed successfully', 'Please restart YouTube to load the new version.'); return; }
          if (st.state==='install_error') { updateStatusFinished=true; lastUpdateToastState='install_error'; showToast('Update failed', st.message || 'Your previous plugin was preserved or restored.'); return; }
        } catch(e) {}
        retryLater();
      };
      x.onerror=x.ontimeout=function() { i++; next(); };
      x.open('GET','http://127.0.0.1:'+ports[i]+'/__update_status',true); x.send();
    }
    next();
  }
  function mhManualCheckForUpdates() {
    updateStatusFinished=false; updateInstallStarted=false; updatePromptShown=false; lastUpdateToastState=''; manualUpdateCheckActive=true;
    showToast('Checking for updates','Contacting GitHub...');
    var r=new XMLHttpRequest(); r.timeout=5000;
    r.onload=function(){ if(r.status===200){ try { var result=origParse(r.responseText); if(result.accepted){ pollUpdateStatus(); return; } } catch(e){} } manualUpdateCheckActive=false; showToast('Update check failed','Could not start the update check.'); };
    r.onerror=r.ontimeout=function(){manualUpdateCheckActive=false; showToast('Update check failed','Could not contact the local updater.');};
    r.open('GET','http://127.0.0.1:4040/__manual_update_check',true); r.send();
  }

  // Show the welcome toast, then check for a pending update.
  setTimeout(function() {
    showToast('Welcome to AdlessTube', 'By FourZeroCode & earthonion', 'https://www.gstatic.com/youtube/img/annotations/youtube.png', 2000);
    setTimeout(pollUpdateStatus, 1000);
  }, 2500);

    // Controls Guide toast nessage.
  setTimeout(function() {
    showToast('Tap touchpad with 2 fingers', 'To open the Controls Guide', 'https://www.gstatic.com/marketing-cms/assets/images/98/c6/59f93f6f4ac1a8e63612c5370193/favicon-1.png=s180', 5000);
    setTimeout(pollUpdateStatus, 1000);
  }, 4500);
