// --------------------------------------------------------------------------
// Screen dimmer: bottom-right short clicks step from 10% to 100% black.
// --------------------------------------------------------------------------
(function installScreenDimmer() {
  if (window.__mhScreenDimmerInstalled) return;
  window.__mhScreenDimmerInstalled = true;

  var dimLayer = null;
  var dimLevel = 0;

  function render() {
    if (dimLevel <= 0) {
      if (dimLayer && dimLayer.parentNode) dimLayer.parentNode.removeChild(dimLayer);
      dimLayer = null;
      return;
    }

    if (!dimLayer) {
      dimLayer = document.createElement('div');
      dimLayer.id = 'mh-controller-screen-dimmer';
      dimLayer.setAttribute('aria-label', 'Screen dimmer');
      dimLayer.style.cssText =
        'position:fixed!important;top:0!important;right:0!important;bottom:0!important;left:0!important;' +
        'width:100%!important;height:100%!important;z-index:2147483646!important;' +
        'display:block!important;visibility:visible!important;opacity:1!important;' +
        'pointer-events:none!important;';
      (document.body || document.documentElement).appendChild(dimLayer);
    }

    dimLayer.style.background = 'rgba(0,0,0,' + (dimLevel / 100).toFixed(2) + ')';
  }

  window.__mhStepScreenDimmer = function() {
    dimLevel = dimLevel >= 100 ? 10 : dimLevel + 10;
    render();
    return dimLevel;
  };

  window.__mhClearScreenDimmer = function() {
    dimLevel = 0;
    render();
  };

  window.__mhGetScreenDimmerLevel = function() {
    return dimLevel;
  };
})();
