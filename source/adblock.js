  // --------------------------------------------------------------------------
  // AD BLOCKING
  // Remove ad placements from parsed YouTube responses.
  // --------------------------------------------------------------------------
  var adBlockEnabled = true;

  function mhPatchAdResponse(parsed) {
    if (!adBlockEnabled || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    if (parsed.adPlacements) delete parsed.adPlacements;
    if (parsed.playerAds) delete parsed.playerAds;
    if (parsed.adSlots) delete parsed.adSlots;

    // Additional recursive pass for blocking ads.
    var adKeys = new Set([
      'adPlacements',
      'playerAds',
      'adSlots',
      'adSlotRenderer',
      'inFeedAdLayoutRenderer',
      'promotedVideoRenderer',
      'promotedSparklesWebRenderer',
      'promotedSparklesTextSearchRenderer',
      'displayAdRenderer',
      'bannerPromoRenderer',
      'companionAdRenderer'
    ]);

    var seen = new WeakSet();

    function strip(node) {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);

      if (Array.isArray(node)) {
        for (var i = node.length - 1; i >= 0; i--) {
          if (node[i] && typeof node[i] === 'object') strip(node[i]);
        }
        return;
      }

      Object.keys(node).forEach(function(key) {
        if (adKeys.has(key)) {
          delete node[key];
        } else {
          strip(node[key]);
        }
      });
    }

    strip(parsed);
  }

  mhRegisterJsonParsePatch(mhPatchAdResponse);

// --------------------------------------------------------------------------
// HOMEPAGE / FEED AD REMOVAL
// Remove ad cards that remain in the rendered feed.
// --------------------------------------------------------------------------
(function mhHomepageAdBlocker() {
  'use strict';

  if (typeof document === 'undefined') return;

  var adSelectors = [
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-display-ad-renderer',
    'ytd-promoted-video-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-promoted-sparkles-text-search-renderer',
    'ytd-companion-slot-renderer',
    'ytd-action-companion-ad-renderer',
    'ytd-banner-promo-renderer',
    'ytd-statement-banner-renderer',
    'ytd-masthead-ad-renderer',
    'ytd-search-pyv-renderer',
    'ytd-brand-video-singleton-renderer',
    'ytd-brand-video-shelf-renderer',
    'ytd-rich-item-renderer:has(ytd-ad-slot-renderer)',
    'ytd-rich-item-renderer:has(ytd-in-feed-ad-layout-renderer)',
    'ytd-rich-item-renderer:has(ytd-promoted-video-renderer)',
    'ytd-rich-item-renderer:has(ytd-promoted-sparkles-web-renderer)',
    'ytd-rich-item-renderer:has(.yt-badge-ad)'
  ];

  var styleId = 'mh-cobalt-homepage-adblock-style';

  function installStyles() {
    if (document.getElementById(styleId)) return;

    var style = document.createElement('style');
    style.id = styleId;
    // Separate rules keep unsupported :has() selectors from disabling the rest.
    style.textContent = adSelectors.map(function(selector) {
      return selector + ' { display:none !important; }';
    }).join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function removeNodeOrCard(node) {
    if (!node || !node.parentNode) return;
    var card = node.closest && node.closest('ytd-rich-item-renderer');
    (card || node).remove();
  }

  function removeExplicitAdCard(node) {
    if (!node || !node.closest) return;
    var card = node.closest('ytd-rich-item-renderer');
    if (!card) return;

    var marker = card.querySelector(
      '.yt-badge-ad, ' +
      'ytd-badge-supported-renderer[aria-label*="Sponsored" i], ' +
      '[aria-label="Ad"], [aria-label="Sponsored"]'
    );
    if (marker) removeNodeOrCard(card);
  }

  function removeAdNodes(root) {
    if (!adBlockEnabled || !root || root.nodeType !== 1) return;

    // Catch badges added after a feed card has rendered.
    removeExplicitAdCard(root);
    if (!document.documentElement.contains(root)) return;

    adSelectors.forEach(function(selector) {
      try {
        if (root.matches && root.matches(selector)) {
          removeNodeOrCard(root);
        }

        if (root.querySelectorAll) {
          root.querySelectorAll(selector).forEach(removeNodeOrCard);
        }
      } catch (_) {
        // Some Cobalt builds do not support every selector in the list.
      }
    });

    // Only remove generic feed cards when they contain an ad badge.
    if (root.querySelectorAll) {
      root.querySelectorAll('ytd-rich-item-renderer').forEach(function(card) {
        var marker = card.querySelector(
          '.yt-badge-ad, ' +
          'ytd-badge-supported-renderer[aria-label*="Sponsored" i], ' +
          '[aria-label="Ad"], [aria-label="Sponsored"]'
        );
        if (marker) removeNodeOrCard(card);
      });
    }
  }

  function clean() {
    if (!adBlockEnabled) return;
    installStyles();
    // Run a full scan at startup and after page data or navigation changes.
    removeAdNodes(document.documentElement);
  }

  var cleanScheduled = false;
  function scheduleClean() {
    if (cleanScheduled) return;
    cleanScheduled = true;

    var run = function() {
      cleanScheduled = false;
      clean();
    };

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      setTimeout(run, 50);
    }
  }

  // Batch mutation events and skip subtrees already covered by a parent.
  var pendingRoots = [];
  var addedNodesScheduled = false;

  function flushAddedNodes() {
    addedNodesScheduled = false;
    var roots = pendingRoots;
    pendingRoots = [];

    for (var i = 0; i < roots.length; i++) {
      var root = roots[i];
      if (root && document.documentElement && document.documentElement.contains(root)) removeAdNodes(root);
    }
  }

  function queueAddedNode(node) {
    if (!node || node.nodeType !== 1) return;

    for (var i = 0; i < pendingRoots.length; i++) {
      var existing = pendingRoots[i];
      if (existing === node || (existing.contains && existing.contains(node))) return;
    }

    for (var j = pendingRoots.length - 1; j >= 0; j--) {
      var pending = pendingRoots[j];
      if (node.contains && node.contains(pending)) pendingRoots.splice(j, 1);
    }

    pendingRoots.push(node);
    if (addedNodesScheduled) return;
    addedNodesScheduled = true;

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(flushAddedNodes);
    } else {
      setTimeout(flushAddedNodes, 50);
    }
  }

  function startObserver() {
    if (!document.documentElement || typeof MutationObserver === 'undefined') {
      setTimeout(startObserver, 100);
      return;
    }

    clean();

    var observer = new MutationObserver(function(mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) queueAddedNode(added[j]);
      }
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });

    // Recheck the feed when YouTube changes pages or updates page data.
    window.addEventListener('yt-navigate-finish', scheduleClean, false);
    window.addEventListener('yt-page-data-updated', scheduleClean, false);
    window.addEventListener('popstate', scheduleClean, false);
    window.addEventListener('hashchange', scheduleClean, false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }
})();
