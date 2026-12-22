  // --------------------------------------------------------------------------
  // Legacy full-screen menu.
  // --------------------------------------------------------------------------
  (function installSponsorBlockSettingsShortcut() {
    if (window.__ytSbOptionsInstalled) return;
    window.__ytSbOptionsInstalled = true;

    // util_js.js runs in a separate IIFE; use its exported toast helper.
    var showToast = window.__mhShowToast || function() { return false; };

    var categories = [
      ['sponsor', 'Paid sponsorships'],
      ['selfpromo', 'Creator self-promotion'],
      ['interaction', 'Like / subscribe reminders'],
      ['intro', 'Video introductions'],
      ['outro', 'Video endings'],
      ['preview', 'Previews / teasers'],
      ['music_offtopic', 'Unrelated music sections'],
      ['filler', 'Filler / tangents'],
      ['hook', 'Opening hooks']
    ];
    var durationChoices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30, 40, 50, 60];

    var menu = null;
    var selected = 0;
    var enabled = [];
    var mode = 'auto';
    var settingsConfig = {};
    var menuRows = [];
    var busy = false;
    var menuInputGuardUntil = 0;

    function isWatchPage() {
      var route = (window.location.pathname || '') + (window.location.hash || '');
      return /(?:^|[#\/])watch(?:[\/?&]|$)/i.test(route);
    }

    function suppressMenuEvent(event) {
      if (event.preventDefault) event.preventDefault();
      if (event.stopPropagation) event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      event.cancelBubble = true;
      if (event.returnValue !== undefined) event.returnValue = false;
    }

    function closeMenu() {
      menuInputGuardUntil = Date.now() + 500;
      document.removeEventListener('keydown', menuKeyHandler, true);
      document.removeEventListener('keyup', menuKeyReleaseHandler, true);
      document.removeEventListener('keypress', menuKeyReleaseHandler, true);
      if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
      menu = null;
      var backdrop = document.getElementById('yt-sponsorblock-settings-backdrop');
      if (backdrop && backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    }

    function saveConfig() {
      settingsConfig.categories = enabled.slice();
      settingsConfig.skipMode = mode;
      return mhSaveConfig(settingsConfig);
    }

    function durationLabel(value) {
      return value === 0 ? 'Disabled' : value + (value === 1 ? ' second' : ' seconds');
    }

    function buildRows() {
      menuRows = categories.map(function(category) {
        return { type: 'category', id: category[0], label: category[1] };
      });
      menuRows.push(
        { type: 'mode' }, { type: 'duration' }, { type: 'style' },
        { type: 'adblock' }, { type: 'sponsorblock' },
        { type: 'startup' }, { type: 'updates' }
      );
    }

    function rowLabel(item) {
      if (item.type === 'category') {
        return item.label + '  ' + (enabled.indexOf(item.id) >= 0 ? '✓' : '');
      }
      if (item.type === 'mode') {
        var modeLabel = mode === 'auto' ? 'Auto skip' :
          (mode === 'confirm' ? 'Ask for confirmation' : 'Auto without notifications');
        return 'Segment skip mode: ' + modeLabel;
      }
      if (item.type === 'duration') {
        var duration = typeof settingsConfig.minSegmentDuration === 'number' ?
          settingsConfig.minSegmentDuration : 0;
        return 'Ignore Segments Under: ' + durationLabel(duration);
      }
      if (item.type === 'style') {
        var style = settingsConfig.skipButtonStyle === 'style3' ? 'Style 3 (Dark Mode)' :
          (settingsConfig.skipButtonStyle === 'style2' ? 'Style 2' : 'Style 1');
        return 'Skip button style: ' + style;
      }
      if (item.type === 'adblock') {
        return 'AdBlock: ' + (settingsConfig.adBlockEnabled === false ? 'Disabled' : 'Enabled');
      }
      if (item.type === 'sponsorblock') {
        return 'SponsorBlock: ' + (settingsConfig.sponsorBlockEnabled === false ? 'Disabled' : 'Enabled');
      }
      if (item.type === 'startup') {
        return 'Check for updates on startup: ' +
          (settingsConfig.checkUpdatesOnStartup === false ? 'Disabled' : 'Enabled');
      }
      return 'Check for updates now';
    }

    function draw() {
      if (!menu) return;
      var rows = menu.querySelectorAll('[data-row]');
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var active = i === selected;
        row.textContent = (active ? '▶  ' : '   ') + rowLabel(menuRows[i]);
        row.style.background = active ? '#ffffff' : 'transparent';
        row.style.color = active ? '#111' : '#fff';
        row.style.outline = 'none';
        row.style.borderRadius = '12px';
        row.style.fontWeight = active ? 'bold' : 'normal';
        row.style.paddingLeft = active ? '18px' : '12px';
      }
      if (rows[selected] && rows[selected].scrollIntoView) {
        rows[selected].scrollIntoView({ block: 'nearest' });
      }
    }

    function render() {
      closeMenu();
      buildRows();

      var backdrop = document.createElement('div');
      backdrop.id = 'yt-sponsorblock-settings-backdrop';
      backdrop.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;width:100%;height:100%;z-index:2147483646;background-color:rgba(0,0,0,0.82);pointer-events:none;';
      document.body.appendChild(backdrop);

      menu = document.createElement('div');
      menu.id = 'yt-sponsorblock-settings';
      menu.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;width:100%;height:100%;z-index:2147483647;background:transparent;display:flex;align-items:center;justify-content:center;font-family:Roboto-Italic;color:#fff;';

      var panel = document.createElement('div');
      panel.style.cssText = 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);margin:0;width:760px;max-width:90vw;max-height:88vh;overflow:auto;background:#141414;border-radius:12px;padding:24px 30px;box-shadow:0 5px 30px #000;';
      var title = document.createElement('div');
      title.textContent = 'AdlessTube Settings';
      title.style.cssText = 'font-size:40.5px;font-weight:bold;margin-bottom:14px;text-align:center;';
      panel.appendChild(title);

      menuRows.forEach(function(item) {
        var row = document.createElement('div');
        row.setAttribute('data-row', '1');
        row.style.cssText = 'padding:9px 12px;font-size:26px;border-radius:12px;display:flex;justify-content:space-between;';
        row.textContent = rowLabel(item);
        panel.appendChild(row);
      });

      var hint = document.createElement('div');
      hint.textContent = 'Changes save automatically    X: change / toggle    O: close    Up/Down: navigate';
      hint.style.cssText = 'text-align:center;color:#bbb;font-size:20px;margin-top:12px';
      panel.appendChild(hint);
      menu.appendChild(panel);
      document.body.appendChild(menu);
      selected = 0;
      document.addEventListener('keydown', menuKeyHandler, true);
      document.addEventListener('keyup', menuKeyReleaseHandler, true);
      document.addEventListener('keypress', menuKeyReleaseHandler, true);
      draw();
    }

    function openMenu() {
      if (menu || busy) return;
      busy = true;
      mhGetConfig().then(function(config) {
        settingsConfig = config || {};
        enabled = Array.isArray(config.categories) ? config.categories.slice() : [];
        mode = (config.skipMode === 'confirm' || config.skipMode === 'silent') ? config.skipMode : 'auto';
        render();
      }).catch(function() {
        showToast('AdlessTube settings', 'Could not load config.json');
      }).then(function() {
        busy = false;
      });
    }

    // Direct native-controller entry point. Unlike the Options key handler,
    // this opens the menu everywhere.
    window.__mhOpenLegacyMenu = function() {
      openMenu();
    };

    function activate() {
      if (!menu || busy) return;
      var item = menuRows[selected];
      if (!item) return;
      if (item.type === 'updates') {
        mhManualCheckForUpdates();
        return;
      }

      if (item.type === 'category') {
        var categoryIndex = enabled.indexOf(item.id);
        if (categoryIndex >= 0) enabled.splice(categoryIndex, 1);
        else enabled.push(item.id);
      } else if (item.type === 'mode') {
        mode = mode === 'auto' ? 'confirm' : (mode === 'confirm' ? 'silent' : 'auto');
      } else if (item.type === 'duration') {
        var currentDuration = Number(settingsConfig.minSegmentDuration) || 0;
        var durationIndex = durationChoices.indexOf(currentDuration);
        settingsConfig.minSegmentDuration = durationChoices[(durationIndex + 1 + durationChoices.length) % durationChoices.length];
      } else if (item.type === 'style') {
        var styles = ['style1', 'style2', 'style3'];
        var styleIndex = styles.indexOf(settingsConfig.skipButtonStyle || 'style1');
        settingsConfig.skipButtonStyle = styles[(styleIndex + 1 + styles.length) % styles.length];
      } else if (item.type === 'adblock') {
        settingsConfig.adBlockEnabled = settingsConfig.adBlockEnabled === false;
      } else if (item.type === 'sponsorblock') {
        settingsConfig.sponsorBlockEnabled = settingsConfig.sponsorBlockEnabled === false;
      } else if (item.type === 'startup') {
        settingsConfig.checkUpdatesOnStartup = settingsConfig.checkUpdatesOnStartup === false;
      }

      draw();
      busy = true;
      saveConfig().then(function() {
        if (menu) draw();
      }).catch(function() {
        showToast('Settings save failed', 'Could not write /data/youtube/config.json');
      }).then(function() {
        busy = false;
      });
    }

    function onOptionsKeyDown(event) {
      var code = event.keyCode || event.which || 0;
      if (code !== 179) return;
      if (menu) {
        suppressMenuEvent(event);
        if (!event.repeat) closeMenu();
        return;
      }
      if (isWatchPage()) return;
      suppressMenuEvent(event);
      if (event.repeat) return;
      openMenu();
    }

    function menuKeyHandler(event) {
      if (!menu) return;
      var key = event.key || '';
      var code = event.keyCode || event.which || 0;
      suppressMenuEvent(event);

      if (code === 32782 || code === 32787 || code === 38 || key === 'ArrowUp') {
        selected = (selected + menuRows.length - 1) % menuRows.length;
        draw();
        return;
      }
      if (code === 32783 || code === 32788 || code === 40 || key === 'ArrowDown') {
        selected = (selected + 1) % menuRows.length;
        draw();
        return;
      }
      if (key === 'o' || key === 'O' || key === 'Escape' || key === 'Backspace' ||
          code === 79 || code === 27 || code === 8 || code === 32769) {
        closeMenu();
        return;
      }
      if (code === 32768 || code === 88 || code === 13 || key === 'x' || key === 'X' ||
          key === 'Enter' || key === ' ') {
        if (!event.repeat) activate();
      }
    }

    function menuKeyReleaseHandler(event) {
      if (menu || Date.now() < menuInputGuardUntil) suppressMenuEvent(event);
    }

    window.addEventListener('keydown', onOptionsKeyDown, true);
  

})();

