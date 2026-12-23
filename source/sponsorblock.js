  // --------------------------------------------------------------------------
  // SPONSORBLOCK
  // --------------------------------------------------------------------------
  // SponsorBlock settings and runtime state.
  var blockedCategories = ['__MH_SPONSORBLOCK_CATEGORIES__'];
  var skipMode = '__MH_SPONSORBLOCK_SKIP_MODE__';
  var skipButtonStyle = 'style1';
  var minSegmentDuration = 0;
  if (!Array.isArray(blockedCategories) || blockedCategories.length === 0) {
    blockedCategories = [];
  }
  var sponsorBlockEnabled = true;
  var sponsorBlockConfigReady = false;

  // Current video and scheduled segments.
  var sponsorSegments = [];
  var allSponsorSegments = [];
  var currentVideoId = null;
  var currentVideo = null;
  // Cobalt sometimes adds extra time to the video timeline, throwing off
  // SponsorBlock's segment timestamps. We remove the extra time here.
  // This is temporary fix until i figure out proper solution for this issue.
  var sponsorVideoTimeOffset = 0;
  var sponsorVideoTimeOffsetCandidate = 0;
  var sponsorVideoDurationOverride = 0;
  // True only when Cobalt carried the previous media clock into the new video.
  var sponsorVideoClockCarryoverConfirmed = false;
  var skipTimeout = null;
  var handledSegments = {};
  var lastObservedTime = 0;
  var openingRewindGraceUntil = 0;

  // Confirmation and POI prompt state.
  var activePrompt = null;
  var activePromptTimeout = null;
  var poiPromptShownForVideo = false;
  var mhLastPlayerResponse = null;
  var mhPendingVideo = null;
  var mhPendingVideoActivationTimer = null;

  // Timeline overlay and category styles.
  var sponsorBarOverlay = null;
  var sponsorBarObserver = null;
  var sponsorBarRetryTimer = null;
  var sponsorBarRenderAttempts = 0;
  var sponsorBarTypes = {
    sponsor: {color:'#00d400',opacity:'0.7'},
    intro: {color:'#00ffff',opacity:'0.7'},
    outro: {color:'#0202ed',opacity:'0.7'},
    interaction: {color:'#cc00ff',opacity:'0.7'},
    selfpromo: {color:'#ffff00',opacity:'0.7'},
    preview: {color:'#008fd6',opacity:'0.7'},
    filler: {color:'#7300FF',opacity:'0.9'},
    music_offtopic: {color:'#ff9900',opacity:'0.7'},
    poi_highlight: {color:'#9b044c',opacity:'0.7'},
    exclusive_access: {color:'#ff6600',opacity:'0.7'},
    chapter: {color:'#a78bfa',opacity:'0.7'}
  };

  // --------------------------------------------------------------------------
  // SPONSORBLOCK CONFIGURATION AND SEGMENT DATA
  // --------------------------------------------------------------------------
  var lastConfigSignature = blockedCategories.join(',') + '|' + skipMode + '|style1|0|1|1|1|1|1|0';
  var configReloadInProgress = false;
  function reloadSponsorBlockConfig() {
    if (configReloadInProgress) return;
    configReloadInProgress = true;
    var ports = [4040,4041,4042,4043,4044,4045,4046,4047,4048,4049,4050];
    var tryPort = function(index) {
      if (index >= ports.length) { configReloadInProgress = false; return; }
      try {
        var xhr = new XMLHttpRequest();
        xhr.timeout = 1500;
        xhr.onload = function() {
          if (xhr.status === 200) {
            try {
              var config = origParse(xhr.responseText);
              if (!config || !Array.isArray(config.categories) || (config.skipMode !== 'auto' && config.skipMode !== 'confirm' && config.skipMode !== 'silent')) throw new Error('invalid config');
              var wasConfigReady = sponsorBlockConfigReady;
              var wasSponsorBlockEnabled = sponsorBlockEnabled;
              var nextCategories = config.categories.filter(function(category) { return typeof category === 'string'; });
              var nextAdBlockEnabled = config.adBlockEnabled !== false;
              var nextSponsorBlockEnabled = config.sponsorBlockEnabled !== false;
              var nextVolumeControlEnabled = config.volumeControlEnabled !== false;
              var nextEndCardsEnabled = config.endCardsEnabled !== false;
              var nextUpNextEnabled = config.upNextEnabled !== false;
              var nextHideVolumeButton = config.hideVolumeButton === true;
              var nextSkipButtonStyle = (config.skipButtonStyle === 'style2' || config.skipButtonStyle === 'style3') ? config.skipButtonStyle : 'style1';
              var nextMinSegmentDuration = (typeof config.minSegmentDuration === 'number' && isFinite(config.minSegmentDuration) && config.minSegmentDuration >= 0) ? config.minSegmentDuration : 0;
              var signature = nextCategories.join(',') + '|' + config.skipMode + '|' + nextSkipButtonStyle + '|' + nextMinSegmentDuration + '|' + (nextAdBlockEnabled ? '1' : '0') + '|' + (nextSponsorBlockEnabled ? '1' : '0') + '|' + (nextVolumeControlEnabled ? '1' : '0') + '|' + (nextEndCardsEnabled ? '1' : '0') + '|' + (nextUpNextEnabled ? '1' : '0') + '|' + (nextHideVolumeButton ? '1' : '0');
              if (signature !== lastConfigSignature) {
                blockedCategories = nextCategories;
                skipMode = config.skipMode;
                skipButtonStyle = nextSkipButtonStyle;
                minSegmentDuration = nextMinSegmentDuration;
                adBlockEnabled = nextAdBlockEnabled;
                sponsorBlockEnabled = nextSponsorBlockEnabled;
                mhSetVolumeControlEnabled(nextVolumeControlEnabled);
                mhSetVolumeButtonHidden(nextHideVolumeButton);
                endCardsEnabled = nextEndCardsEnabled;
                upNextEnabled = nextUpNextEnabled;
                lastConfigSignature = signature;
                dismissSegmentPrompt();
                if (!sponsorBlockEnabled) {
                  if (skipTimeout) { clearTimeout(skipTimeout); skipTimeout = null; }
                  sponsorSegments = [];
                  removeSponsorBlockBar();
                } else {
                  sponsorSegments = allSponsorSegments.filter(function(segment) { return segment.category !== 'poi_highlight' && segment.category !== 'exclusive_access' && blockedCategories.includes(segment.category); });
                }
                scheduleSkip();
                renderSponsorBlockBar();
              }
              sponsorBlockConfigReady = true;
              maybeShowPoiPrompt();
              maybeShowExclusiveAccessOverlay();
              if (sponsorBlockEnabled && currentVideoId && currentVideo && (!wasConfigReady || !wasSponsorBlockEnabled)) loadSponsorBlock(currentVideoId);
            } catch(e) {}
          }
          configReloadInProgress = false;
        };
        xhr.onerror = function() { tryPort(index + 1); };
        xhr.ontimeout = function() { tryPort(index + 1); };
        xhr.open('GET', 'http://127.0.0.1:' + ports[index] + '/__sponsorblock_config', true);
        xhr.send();
      } catch(e) { tryPort(index + 1); }
    };
    tryPort(0);
  }
  reloadSponsorBlockConfig();

  // Register the player-response patcher; Cobalt may create JSON contexts later.
  function mhInstallPlayerResponseJsonHook() {
    return mhRegisterJsonParsePatch(mhPatchPlayerResponse);
  }
  mhInstallPlayerResponseJsonHook();
  var mhPlayerJsonHookAttempts = 0;
  var mhPlayerJsonHookTimer = setInterval(function() {
    mhPlayerJsonHookAttempts++;
    if (mhInstallPlayerResponseJsonHook() || mhPlayerJsonHookAttempts >= 20) {
      clearInterval(mhPlayerJsonHookTimer);
    }
  }, 250);

  function mhGetConfig() {
    return fetch('http://127.0.0.1:4040/__sponsorblock_config', { cache: 'no-store' })
      .then(function(response) {
        if (!response.ok) throw new Error('config read failed');
        return response.json();
      });
  }

  function mhSaveConfig(config) {
    return fetch('http://127.0.0.1:4040/__save_sponsorblock_config', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(config)
    }).then(function(response) {
      if (!response.ok) throw new Error('config save failed');
      return response.json();
    }).then(function(result) {
      reloadSponsorBlockConfig();
      return result;
    });
  }
  function getVideoId() {
    // Cobalt keeps the watch route in the hash ( /tv#/watch?v=... ),
    // but during player transitions the full href is the most useful source.
    try {
      var href = String(window.location.href || '');
      var match = href.match(/[?&]v=([^&]+)/);
      if (match && match[1]) return decodeURIComponent(match[1]);
      var hash = String(window.location.hash || '');
      match = hash.match(/[?&]v=([^&]+)/);
      return match && match[1] ? decodeURIComponent(match[1]) : null;
    } catch(e) {
      return null;
    }
  }

  // Normalize the player's timeline to the video's actual time for SponsorBlock.
  function getSponsorVideoTime() {
    if (!currentVideo) return 0;
    var value = Number(currentVideo.currentTime);
    return isFinite(value) ? Math.max(0, value - sponsorVideoTimeOffset) : 0;
  }
  function getSponsorVideoDuration() {
    if (!currentVideo) return 0;
    if (sponsorVideoDurationOverride > 0) return sponsorVideoDurationOverride;
    var value = Number(currentVideo.duration);
    return isFinite(value) ? Math.max(0, value - sponsorVideoTimeOffset) : 0;
  }
  // Add the bonus time back when seeking.
  function setSponsorVideoTime(video, sponsorTime) {
    if (!video || !isFinite(Number(sponsorTime))) return;
    video.currentTime = Math.max(0, Number(sponsorTime)) + sponsorVideoTimeOffset;
  }
  function calibrateSponsorVideoTimeOffset(segments) {
    sponsorVideoTimeOffset = 0;
    sponsorVideoDurationOverride = 0;
    if (!currentVideo || !sponsorVideoClockCarryoverConfirmed) return;
    var candidate = Number(sponsorVideoTimeOffsetCandidate);
    var rawDuration = Number(currentVideo.duration);
    if (!isFinite(candidate) || candidate <= 2.5 ||
        !isFinite(rawDuration) || rawDuration <= candidate + 1.5) return;

    // The transition detector has already proved that the same media clock
    // continued across a video change (same source, changed duration, and
    // currentTime carried over). Do not require SponsorBlock's final segment
    // to reach the video's end: submissions often stop well before the end,
    // and sometimes even extend a little past the real duration.
    sponsorVideoTimeOffset = candidate;
    sponsorVideoDurationOverride = rawDuration - candidate;

    // Some submitted segments extend beyond the actual video duration.
    // Clip them once here so the timeline, prompts, and seeks share one limit.
    var logicalDuration = sponsorVideoDurationOverride;
    if (Array.isArray(segments)) {
      for (var i = 0; i < segments.length; i++) {
        var bounds = segments[i] && segments[i].segment;
        if (!Array.isArray(bounds) || bounds.length < 2) continue;
        var segmentStart = Number(bounds[0]);
        var segmentEnd = Number(bounds[1]);
        if (!isFinite(segmentStart) || !isFinite(segmentEnd)) continue;
        if (segmentEnd > logicalDuration) bounds[1] = logicalDuration;
      }
    }
  }

  function getSponsorSkipTarget(start, end, duration) {
    var target = Number(end);
    if (!isFinite(target)) return 0;
    if (isFinite(duration) && duration > 0) {
      target = Math.min(target, duration);
      if (duration - target < 1) {
        // Stay just shy of the final frame, but never seek backwards before
        // the segment begins when the clipped segment is shorter than 1s.
        var segmentLength = Math.max(0, target - Number(start));
        var backoff = Math.min(1, Math.max(0.05, segmentLength * 0.1));
        target = Math.max(Number(start) || 0, target - backoff);
      }
    }
    return Math.max(0, target);
  }

  function loadSponsorBlock(videoId) {
    if (!videoId || !sponsorBlockConfigReady || !sponsorBlockEnabled || mhPendingVideo) {
      return;
    }
    var tryPort = function(port) {
      try {
        var xhr = new XMLHttpRequest();
        var url = 'http://127.0.0.1:' + port + '/' + encodeURIComponent(videoId);
        xhr.timeout = 2000;
        xhr.onload = function() {
          if (xhr.status === 200) {
            try {
              var data = origParse(xhr.responseText);
              if (!sponsorBlockEnabled || videoId !== currentVideoId) {
                return;
              }
              if (Array.isArray(data)) {
                allSponsorSegments = data;
                calibrateSponsorVideoTimeOffset(data);
                renderSponsorBlockBar();
                var logicalDuration = getSponsorVideoDuration();
                sponsorSegments = allSponsorSegments.filter(function(segment) {
                  if (segment.category === 'poi_highlight' || segment.category === 'exclusive_access' ||
                      !blockedCategories.includes(segment.category) || !Array.isArray(segment.segment) ||
                      segment.segment.length < 2) return false;
                  var start = Number(segment.segment[0]);
                  var end = Number(segment.segment[1]);
                  return isFinite(start) && isFinite(end) && start >= 0 &&
                    start < logicalDuration && end > start;
                });
                maybeShowPoiPrompt();
                maybeShowExclusiveAccessOverlay();
                scheduleSkip();
              } else {
                allSponsorSegments = [];
                sponsorSegments = [];
                removeSponsorBlockBar();
              }
            } catch(e) { }
          } else if (port < 4050) {
            tryPort(port + 1);
          } else {
          }
        };
        xhr.onerror = function() { if (port < 4050) tryPort(port + 1); else {}};
        xhr.ontimeout = function() { if (port < 4050) tryPort(port + 1); else {}};
        xhr.open('GET', url, true);
        xhr.send();
      } catch(e) {
        if (port < 4050) tryPort(port + 1);
      }
    };
    tryPort(4040);
  }


  // --------------------------------------------------------------------------
  // SPONSORBLOCK TIMELINE OVERLAY
  // --------------------------------------------------------------------------
  function removeSponsorBlockBar() {
    if (sponsorBarRetryTimer) { clearTimeout(sponsorBarRetryTimer); sponsorBarRetryTimer = null; }
    if (sponsorBarObserver) { try { sponsorBarObserver.disconnect(); } catch(e) {} sponsorBarObserver = null; }
    if (sponsorBarOverlay && sponsorBarOverlay.parentNode) sponsorBarOverlay.parentNode.removeChild(sponsorBarOverlay);
    sponsorBarOverlay = null;
    sponsorBarRenderAttempts = 0;
  }
  function renderSponsorBlockBar() {
    // During Cobalt's seamless next-video transition the old duration can remain
    // briefly available while the new media resource is still loading. Do not
    // position new-video markers against that stale duration.
    if (!sponsorBlockEnabled || !currentVideo || currentVideo.readyState < 1 || !isFinite(currentVideo.duration) || currentVideo.duration <= 0 || !allSponsorSegments || !allSponsorSegments.length) {
      removeSponsorBlockBar();
      return;
    }
    var slider = document.querySelector('div[idomkey="slider"]');
    var container = document.querySelector('ytlr-redux-connect-ytlr-progress-bar');
    if (!slider || !container) {
      if (!sponsorBarRetryTimer && sponsorBarRenderAttempts < 40) {
        sponsorBarRenderAttempts++;
        sponsorBarRetryTimer = setTimeout(function() { sponsorBarRetryTimer = null; renderSponsorBlockBar(); }, 250);
      }
      return;
    }
    if (sponsorBarRetryTimer) { clearTimeout(sponsorBarRetryTimer); sponsorBarRetryTimer = null; }
    sponsorBarRenderAttempts = 0;
    if (sponsorBarObserver) { try { sponsorBarObserver.disconnect(); } catch(e) {} sponsorBarObserver = null; }
    if (sponsorBarOverlay && sponsorBarOverlay.parentNode) sponsorBarOverlay.parentNode.removeChild(sponsorBarOverlay);
    var duration = getSponsorVideoDuration();
    var sliderRect = slider.getBoundingClientRect();
    var overlay = document.createElement('div');
    overlay.classList.add('ytLrProgressBarSlider', 'ytLrProgressBarSliderRectangularProgressBar');
    overlay.style.setProperty('z-index', '10', 'important');
    overlay.style.setProperty('background-color', 'rgba(0,0,0,0)', 'important');
    overlay.style.setProperty('width', '72rem', 'important');
    overlay.style.setProperty('left', '4rem', 'important');
    if (!slider.classList.contains('ytLrProgressBarSlider')) {
      for (var c = 0; c < slider.classList.length; c++) overlay.classList.add(slider.classList[c]);
      overlay.style.setProperty('height', sliderRect.height + 'px', 'important');
      overlay.style.setProperty('bottom', (sliderRect.bottom - sliderRect.top) + 'px', 'important');
    }
    // Only draw categories enabled in the user's SponsorBlock settings.
    // Keep using allSponsorSegments as the source so enabled special categories
    // (such as POI highlights) can still appear on the timeline even though
    // they are handled separately from automatic skipping.
    var timelineSegments = allSponsorSegments.filter(function(segment) {
      return segment && Array.isArray(blockedCategories) && blockedCategories.includes(segment.category);
    });
    for (var i = 0; i < timelineSegments.length; i++) {
      var segment = timelineSegments[i];
      if (!segment || !Array.isArray(segment.segment) || segment.segment.length < 2) continue;
      var start = Number(segment.segment[0]);
      var end = Number(segment.segment[1]);
      if (!isFinite(start) || !isFinite(end) || start < 0 || end < start || start > duration) continue;
      end = Math.min(end, duration);
      var leftPercent = (100 * start) / duration;
      var widthPercent = (100 * (end - start)) / duration;
      var barType = sponsorBarTypes[segment.category] || {color:'blue',opacity:'0.7'};
      var marker = document.createElement('div');
      marker.style.setProperty('background-color', barType.color, 'important');
      marker.style.setProperty('opacity', barType.opacity, 'important');
      marker.style.setProperty('height', '100%', 'important');
      marker.style.setProperty('width', (segment.category === 'poi_highlight' ? 1 : widthPercent) + '%', 'important');
      marker.style.setProperty('left', leftPercent + '%', 'important');
      marker.style.setProperty('position', 'absolute', 'important');
      overlay.appendChild(marker);
    }
    sponsorBarOverlay = overlay;
    sponsorBarObserver = new MutationObserver(function(mutations) {
      for (var m = 0; m < mutations.length; m++) {
        var removed = mutations[m].removedNodes;
        if (!removed) continue;
        for (var n = 0; n < removed.length; n++) {
          if (removed[n] === sponsorBarOverlay && document.documentElement.contains(container)) {
            container.appendChild(sponsorBarOverlay);
            break;
          }
        }
      }
      var progressBar = document.querySelector('ytlr-progress-bar');
      if (progressBar && progressBar.getAttribute('hybridnavfocusable') === 'false') {
        sponsorBarOverlay.style.setProperty('display', 'none', 'important');
      } else {
        sponsorBarOverlay.style.setProperty('display', 'block', 'important');
      }
    });
    sponsorBarObserver.observe(container, {childList:true,subtree:true});
    container.appendChild(overlay);
  }


  // --------------------------------------------------------------------------
  // SPONSORBLOCK SKIP SCHEDULER AND REWIND HANDLING
  // --------------------------------------------------------------------------
  function scheduleSkip() {
    if (!sponsorBlockEnabled) { if (skipTimeout) { clearTimeout(skipTimeout); skipTimeout = null; } return; }
    // Do not reset the prompt timer on every timeupdate event.
    if (activePrompt) return;
    if (skipTimeout) {
      clearTimeout(skipTimeout);
      skipTimeout = null;
    }
    if (!currentVideo || currentVideo.paused || sponsorSegments.length === 0) return;
    var now = getSponsorVideoTime();
    var nextSegments = [];
    for (var i = 0; i < sponsorSegments.length; i++) {
      var seg = sponsorSegments[i].segment;
      var candidate = sponsorSegments[i];
      var candidateId = candidate.UUID || (candidate.category + '_' + seg[0] + '_' + seg[1]);
      // Include segments already in progress when SponsorBlock data arrives.
      if (!handledSegments[candidateId] && seg[1] > now + 0.05 && (seg[1] - seg[0]) >= minSegmentDuration) {
        nextSegments.push(candidate);
      }
    }
    nextSegments.sort(function(a, b) {
      return a.segment[0] - b.segment[0] || b.segment[1] - a.segment[1];
    });
    if (nextSegments.length === 0) return;

    // If several SponsorBlock entries overlap, treat them as one skip group.
    // Pick the longest entry for the prompt/category, rather than whichever
    // entry happened to arrive first. The group still starts at its earliest
    // timestamp, so a shorter overlapping entry is not accidentally missed.
    var triggerStart = nextSegments[0].segment[0];
    var overlapGroup = [nextSegments[0]];
    var groupEnd = nextSegments[0].segment[1];
    for (var groupIndex = 1; groupIndex < nextSegments.length; groupIndex++) {
      var groupCandidate = nextSegments[groupIndex];
      if (groupCandidate.segment[0] > groupEnd + 0.05) break;
      overlapGroup.push(groupCandidate);
      if (groupCandidate.segment[1] > groupEnd) groupEnd = groupCandidate.segment[1];
    }
    var segment = overlapGroup[0];
    for (var longestIndex = 1; longestIndex < overlapGroup.length; longestIndex++) {
      var longestCandidate = overlapGroup[longestIndex];
      var candidateLength = longestCandidate.segment[1] - longestCandidate.segment[0];
      var selectedLength = segment.segment[1] - segment.segment[0];
      if (candidateLength > selectedLength ||
          (candidateLength === selectedLength && longestCandidate.segment[1] > segment.segment[1])) {
        segment = longestCandidate;
      }
    }
    var start = segment.segment[0];
    var end = segment.segment[1];
    var delay = (triggerStart - now) * 1000;
    // Leave time for a second L1 press before an opening skip.
    if (skipMode !== 'confirm' && triggerStart < 1 && now < 1 && Date.now() < openingRewindGraceUntil) {
      delay = Math.max(delay, openingRewindGraceUntil - Date.now());
    }
    skipTimeout = setTimeout(function() {
      if (!currentVideo || currentVideo.paused) { return; }
      var uuid = segment.UUID || (segment.category + '_' + start + '_' + end);
      if (handledSegments[uuid]) { scheduleSkip(); return; }
      if (skipMode !== 'confirm') {
        // Mark the segment skipped only after the seek succeeds.
        var videoForSeek = currentVideo;
        var logicalDuration = getSponsorVideoDuration();
        var targetTime = getSponsorSkipTarget(start, end, logicalDuration);
        var autoSkipFinished = false;
        var finishAutoSkip = function() {
          if (autoSkipFinished || videoForSeek !== currentVideo) return;
          autoSkipFinished = true;
          handledSegments[uuid] = true;
          if (skipMode === 'auto') showToast('Segment Skipped', segment.category + ' (' + Math.floor(end - start) + 's)');
          videoForSeek.removeEventListener('seeked', finishAutoSkip);
          scheduleSkip();
        };
        try {
          videoForSeek.addEventListener('seeked', finishAutoSkip);
          setSponsorVideoTime(videoForSeek, targetTime);
          if (Math.abs(getSponsorVideoTime() - targetTime) < 0.25 && !videoForSeek.seeking) {
            videoForSeek.removeEventListener('seeked', finishAutoSkip);
            finishAutoSkip();
          } else {
            setTimeout(function() {
              if (videoForSeek === currentVideo && getSponsorVideoTime() >= targetTime - 0.5) finishAutoSkip();
              else {}            }, 700);
          }
        } catch(e) {
          videoForSeek.removeEventListener('seeked', finishAutoSkip);
          // Leave the segment unhandled if the seek fails.
        }
        return;
      }
      // In confirmation mode, wait for the user instead of seeking.
      showSegmentPrompt(segment, uuid, start, end);
    }, Math.max(delay, 0));
  }


  function onScheduleSkip() {
    if (currentVideo) {
      var now = getSponsorVideoTime();
      // Only treat a significant backward jump as a rewind.
      if (now < lastObservedTime - 1) {
        if (now < 1) openingRewindGraceUntil = Date.now() + 1400;
        if (sponsorSegments.length) {
          for (var i = 0; i < sponsorSegments.length; i++) {
            var segment = sponsorSegments[i];
            var bounds = segment.segment;
            var id = segment.UUID || (segment.category + '_' + bounds[0] + '_' + bounds[1]);
            var rewindThreshold = bounds[0] < 1 ? bounds[0] + 0.5 : bounds[0] - 1;
            if (now < rewindThreshold) delete handledSegments[id];
          }
        }
        // Allow the POI prompt to appear again after rewinding past its start.
        if (poiPromptShownForVideo && allSponsorSegments.length) {
          var firstPoiForRewind = null;
          for (var p = 0; p < allSponsorSegments.length; p++) {
            var poiCandidate = allSponsorSegments[p];
            if (poiCandidate && poiCandidate.category === 'poi_highlight' && Array.isArray(poiCandidate.segment) && poiCandidate.segment.length >= 2 && isFinite(Number(poiCandidate.segment[0]))) {
              if (!firstPoiForRewind || Number(poiCandidate.segment[0]) < Number(firstPoiForRewind.segment[0])) firstPoiForRewind = poiCandidate;
            }
          }
          if (firstPoiForRewind) {
            var poiRewindStart = Number(firstPoiForRewind.segment[0]);
            var poiRewindThreshold = poiRewindStart < 1 ? poiRewindStart + 0.5 : poiRewindStart - 1;
            if (now < poiRewindThreshold) {
              poiPromptShownForVideo = false;
              maybeShowPoiPrompt();
            }
          }
        }
      }
      lastObservedTime = now;
    }
    scheduleSkip();
  }


  // --------------------------------------------------------------------------
  // SPONSORBLOCK PROMPT LIFECYCLE
  // --------------------------------------------------------------------------
  function dismissSegmentPrompt() {
    if (activePromptTimeout) { clearTimeout(activePromptTimeout); activePromptTimeout = null; }
    if (!activePrompt) return;
    if (activePrompt._mhKeyHandler) document.removeEventListener('keydown', activePrompt._mhKeyHandler, true);
    if (activePrompt.parentNode) activePrompt.parentNode.removeChild(activePrompt);
    activePrompt = null;
  }

  function markOverlappingSegmentsHandled(start, end) {
    var furthestEnd = end;
    for (var i = 0; i < sponsorSegments.length; i++) {
      var item = sponsorSegments[i];
      if (!item || !item.segment || item.segment.length < 2) continue;
      var itemStart = item.segment[0];
      var itemEnd = item.segment[1];
      if (itemStart <= end + 0.05 && itemEnd >= start - 0.05) {
        var itemId = item.UUID || (item.category + '_' + itemStart + '_' + itemEnd);
        handledSegments[itemId] = true;
        if (itemEnd > furthestEnd) furthestEnd = itemEnd;
      }
    }
    return furthestEnd;
  }

  function resolveSegmentPrompt(segment, uuid, start, end, shouldSkip) {
    if (handledSegments[uuid]) { dismissSegmentPrompt(); return; }
    var furthestEnd = markOverlappingSegmentsHandled(start, end);
    dismissSegmentPrompt();
    if (!currentVideo) return;
    if (shouldSkip) {
      if (skipButtonStyle !== 'style2' && skipButtonStyle !== 'style3') showToast('Segment Skipped', segment.category + ' (' + Math.floor(end - start) + 's)');
      try {
        var logicalDuration = getSponsorVideoDuration();
        setSponsorVideoTime(currentVideo, getSponsorSkipTarget(start, furthestEnd, logicalDuration));
      } catch(e) {}
    }
    scheduleSkip();
  }


  // --------------------------------------------------------------------------
  // SPONSORBLOCK PROMPT RENDERERS
  // --------------------------------------------------------------------------
  function showSegmentPromptStyle1(segment, uuid, start, end) {
    dismissSegmentPrompt();
    var overlay = document.createElement('div');
    overlay.id = 'mh-sponsorblock-confirm';
    overlay.style.cssText = 'position:fixed;top:72px;right:72px;z-index:2147483647;display:block;pointer-events:none;font-family:inherit;';
    var panel = document.createElement('div');
    panel.style.cssText = 'pointer-events:auto;display:inline-block;vertical-align:top;box-sizing:border-box;width:auto;max-width:calc(100vw - 144px);padding:26px 24px;border:0;border-radius:17px;background:rgba(24,24,24,1);color:#fff;text-align:left;box-shadow:none;';
    var title = document.createElement('div');
    title.textContent = 'SponsorBlock segment';
    title.style.cssText = 'font-family:inherit;font-size:30px;font-weight:500;color:#f1f1f1;margin-bottom:14px;text-align:left;position:relative;top:1px;';
    var detail = document.createElement('div');
    detail.textContent = segment.category + ' (' + Math.max(0, Math.round(end - start)) + 's)';
    detail.style.cssText = 'font-family:inherit;font-size:24px;font-weight:400;color:#aaa;text-align:left;margin-bottom:18px;';
    var buttons = document.createElement('div');
    buttons.style.cssText = 'display:flex;justify-content:center;';
    var buttonSpacer = document.createElement('div');
    buttonSpacer.style.cssText = 'width:10px;min-width:10px;height:1px;flex:0 0 10px;';
    var skipButton = document.createElement('button');
    skipButton.type = 'button';
    skipButton.textContent = 'Skip segment';
    skipButton.style.cssText = '-webkit-appearance:none;appearance:none;font-size:20px;font-weight:bold;padding:12px 18px;border:0;border-radius:12px;outline:none;box-shadow:none;background:#fff;color:#111;';
    var keepButton = document.createElement('button');
    keepButton.type = 'button';
    keepButton.textContent = 'Keep watching';
    keepButton.style.cssText = '-webkit-appearance:none;appearance:none;font-size:20px;font-weight:bold;padding:12px 18px;border:0;border-radius:12px;outline:none;box-shadow:none;background:#333;color:#fff;';
    var selected = 1;
    function updateSelection() {
      skipButton.style.background = selected === 1 ? '#fff' : '#333';
      skipButton.style.color = selected === 1 ? '#111' : '#fff';
      keepButton.style.background = selected === 0 ? '#fff' : '#333';
      keepButton.style.color = selected === 0 ? '#111' : '#fff';
    }
    skipButton.onclick = function(event) { if (event) { event.preventDefault(); event.stopPropagation(); } resolveSegmentPrompt(segment, uuid, start, end, true); };
    keepButton.onclick = function(event) { if (event) { event.preventDefault(); event.stopPropagation(); } resolveSegmentPrompt(segment, uuid, start, end, false); };
    var keyHandler = function(event) {
      if (!activePrompt) return;
      var key = event.key || '';
      var code = event.keyCode || event.which || 0;
      if (key === 'ArrowLeft' || key === 'ArrowRight' || code === 37 || code === 39) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        selected = selected === 0 ? 1 : 0;
        updateSelection();
        try { (selected === 1 ? skipButton : keepButton).focus(); } catch(e) {}
        return;
      }
      // Circle/Back closes this prompt without triggering YouTube's Back action.
      var isBack = key === 'Escape' || key === 'Backspace' || key === 'o' || key === 'O' || code === 27 || code === 8 || code === 79;
      if (isBack) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        markOverlappingSegmentsHandled(start, end);
        dismissSegmentPrompt();
        if (activePromptTimeout) { clearTimeout(activePromptTimeout); activePromptTimeout = null; }
        scheduleSkip();
        return;
      }
      var activate = key === 'Enter' || key === ' ' || key === 'Spacebar' || key === 'x' || key === 'X' || code === 13 || code === 32 || code === 88;
      if (activate) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        if (selected === 1) resolveSegmentPrompt(segment, uuid, start, end, true);
        else resolveSegmentPrompt(segment, uuid, start, end, false);
      }
    };
    overlay._mhKeyHandler = keyHandler;
    panel.appendChild(title);
    panel.appendChild(detail);
    panel.appendChild(buttons);
    buttons.appendChild(keepButton);
    buttons.appendChild(buttonSpacer);
    buttons.appendChild(skipButton);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    activePrompt = overlay;
    document.addEventListener('keydown', keyHandler, true);
    updateSelection();
    try { skipButton.focus(); } catch(e) {}
    // Keep the prompt open until the segment ends.
    activePromptTimeout = setTimeout(function() {
      resolveSegmentPrompt(segment, uuid, start, end, false);
    }, Math.max(0, (end - (currentVideo ? getSponsorVideoTime() : start)) * 1000));
  }


  function showSegmentPromptStyle2(segment, uuid, start, end) {
    dismissSegmentPrompt();
    var overlay = document.createElement('div');
    overlay.id = 'mh-sponsorblock-confirm';
    overlay.style.cssText = 'position:fixed;bottom:72px;right:78px;z-index:2147483647;display:block;pointer-events:none;font-family:inherit;';
    var skipButton = document.createElement('button');
    skipButton.type = 'button';
    var skipSeparatorCountdownGap = 12;
    var darkStyle = skipButtonStyle === 'style3';
    var buttonBackground = darkStyle ? '#202124' : '#fff';
    var buttonForeground = darkStyle ? '#fff' : '#111';
    var countdownBackground = darkStyle ? '#000' : '#606164';
    var countdownForeground = darkStyle ? '#fff' : '#cbcbcb';
    var countdownBorder = darkStyle ? '#202124' : '#f5f5f5';
    skipButton.style.cssText = '-webkit-appearance:none;appearance:none;display:flex;align-items:center;justify-content:center;gap:0;pointer-events:auto;font-size:23px;font-weight:500;padding:1px 29px 1px 63px;border:0;border-radius:50px;outline:none;box-shadow:none;background:' + buttonBackground + ';color:' + buttonForeground + ';';
    if (darkStyle) skipButton.style.opacity = '0.75';
    // Use the shared static image for each theme; no native cloning or fallback.
    var skipCustomIcon = document.createElement('span');
    var skipIconTextGap = 3;
    var skipIconOffsetX = 5;
    var skipIconOffsetY = 0;
    var skipIconData = darkStyle ? window.__MH_IMAGES.skipNextWhite : window.__MH_IMAGES.skipNextBlack;
    skipCustomIcon.style.cssText = 'display:inline-block;flex:0 0 45px;width:45px;height:45px;line-height:0;position:relative;margin-left:' + skipIconTextGap + 'px;transform:translate(' + skipIconOffsetX + 'px,' + skipIconOffsetY + 'px);background-image:url("' + skipIconData + '");background-repeat:no-repeat;background-position:center;background-size:45px 45px;';
    var skipLabel = document.createElement('span');
    var skipCategoryNames = {sponsor:'sponsor',intro:'intro',outro:'outro',selfpromo:'self-promotion',interaction:'interaction reminder',music_offtopic:'non-music',preview:'preview',filler:'filler',exclusive_access:'exclusive access',poi_highlight:'highlight',chapter:'chapter',hook:'hook'};
    var skipCategoryName = skipCategoryNames[segment.category] || String(segment.category || 'segment').replace(/_/g,' ');
    var skipLabelBase = 'Skip ' + skipCategoryName;
    skipLabel.textContent = skipLabelBase;
    var skipCountdown = document.createElement('span');
    var skipCountdownOffsetX = -5;
    skipCountdown.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex:0 0 66px;width:66px;height:66px;border-radius:50%;background:' + countdownBackground + ';color:' + countdownForeground + ';font-size:23px;font-weight:700;line-height:1;border:2px solid ' + countdownBorder + ';box-sizing:border-box;margin-left:' + skipSeparatorCountdownGap + 'px;transform:translateX(' + skipCountdownOffsetX + 'px);';
    var skipCountdownNumber = document.createElement('span');
    skipCountdownNumber.style.cssText = 'position:relative;left:0px;top:0px;';
    skipCountdown.appendChild(skipCountdownNumber);
    function updateSkipCountdown() {
      var remaining = currentVideo ? Math.max(0, Math.ceil(end - getSponsorVideoTime())) : Math.max(0, Math.ceil(end - start));
      skipCountdownNumber.textContent = remaining;
    }
    updateSkipCountdown();
    skipButton.appendChild(skipLabel);
    skipButton.appendChild(skipCustomIcon);
    skipButton.appendChild(skipCountdown);
    skipButton.onclick = function(event) { if (event) { event.preventDefault(); event.stopPropagation(); } resolveSegmentPrompt(segment, uuid, start, end, true); };
    var keyHandler = function(event) {
      if (!activePrompt) return;
    if (activePrompt._mhCountdownInterval) { clearInterval(activePrompt._mhCountdownInterval); activePrompt._mhCountdownInterval = null; }
      var key = event.key || '';
      var code = event.keyCode || event.which || 0;
      // Circle/Back closes this prompt without triggering YouTube's Back action.
      var isBack = key === 'Escape' || key === 'Backspace' || key === 'o' || key === 'O' || code === 27 || code === 8 || code === 79;
      if (isBack) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        markOverlappingSegmentsHandled(start, end);
        dismissSegmentPrompt();
        if (activePromptTimeout) { clearTimeout(activePromptTimeout); activePromptTimeout = null; }
        scheduleSkip();
        return;
      }
      var activate = key === 'Enter' || key === ' ' || key === 'Spacebar' || key === 'x' || key === 'X' || code === 13 || code === 32 || code === 88;
      if (activate) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        resolveSegmentPrompt(segment, uuid, start, end, true);
      }
    };
    overlay._mhKeyHandler = keyHandler;
    overlay.appendChild(skipButton);
    document.body.appendChild(overlay);
    activePrompt = overlay;
    overlay._mhCountdownInterval = setInterval(updateSkipCountdown, 250);
    document.addEventListener('keydown', keyHandler, true);
    try { skipButton.focus(); } catch(e) {}
    // Keep the prompt open until the segment ends.
    activePromptTimeout = setTimeout(function() {
      resolveSegmentPrompt(segment, uuid, start, end, false);
    }, Math.max(0, (end - (currentVideo ? getSponsorVideoTime() : start)) * 1000));
  }

  function showSegmentPrompt(segment, uuid, start, end) {
    if (skipButtonStyle === 'style2' || skipButtonStyle === 'style3') showSegmentPromptStyle2(segment, uuid, start, end);
    else showSegmentPromptStyle1(segment, uuid, start, end);
  }


  // --------------------------------------------------------------------------
  // POI HIGHLIGHTS AND SPECIAL-CATEGORY NOTICES
  // --------------------------------------------------------------------------
  function showPoiPromptStyle1(segment) {
    dismissSegmentPrompt();
    var poiStart = Number(segment.segment[0]);
    var description = (segment.description || '').trim();
    var timestamp = Math.floor(poiStart / 60) + ':' + ('0' + Math.floor(poiStart % 60)).slice(-2);
    var overlay = document.createElement('div');
    overlay.id = 'mh-sponsorblock-confirm';
    overlay.style.cssText = 'position:fixed;top:72px;right:72px;z-index:2147483647;display:block;pointer-events:none;font-family:inherit;';
    var panel = document.createElement('div');
    panel.style.cssText = 'pointer-events:auto;display:inline-block;vertical-align:top;box-sizing:border-box;width:auto;max-width:calc(100vw - 144px);padding:26px 24px;border:0;border-radius:17px;background:rgba(24,24,24,1);color:#fff;text-align:left;box-shadow:none;';
    var title = document.createElement('div');
    title.textContent = 'SponsorBlock Segment';
    title.style.cssText = 'font-family:inherit;font-size:30px;font-weight:500;color:#f1f1f1;margin-bottom:14px;text-align:left;position:relative;top:1px;';
    var detail = document.createElement('div');
    detail.textContent = (description || 'Highlight found at') + ' ' + timestamp;
    detail.style.cssText = 'font-family:inherit;font-size:24px;font-weight:400;color:#aaa;text-align:left;margin-bottom:18px;';
    var buttons = document.createElement('div');
    buttons.style.cssText = 'display:flex;justify-content:center;';
    var buttonSpacer = document.createElement('div');
    buttonSpacer.style.cssText = 'width:10px;min-width:10px;height:1px;flex:0 0 10px;';
    var keepButton = document.createElement('button');
    keepButton.type = 'button';
    keepButton.textContent = 'Keep watching';
    keepButton.style.cssText = '-webkit-appearance:none;appearance:none;font-size:20px;font-weight:bold;padding:12px 18px;border:0;border-radius:50px;outline:none;box-shadow:none;background:#333;color:#fff;';
    var jumpButton = document.createElement('button');
    jumpButton.type = 'button';
    jumpButton.textContent = 'Go to highlight';
    jumpButton.style.cssText = '-webkit-appearance:none;appearance:none;font-size:20px;font-weight:bold;padding:12px 18px;border:0;border-radius:50px;outline:none;box-shadow:none;background:#fff;color:#111;';
    var selected = 1;
    function updateSelection() {
      jumpButton.style.background = selected === 1 ? '#fff' : '#333';
      jumpButton.style.color = selected === 1 ? '#111' : '#fff';
      keepButton.style.background = selected === 0 ? '#fff' : '#333';
      keepButton.style.color = selected === 0 ? '#111' : '#fff';
    }
    function keepWatching() { dismissSegmentPrompt(); scheduleSkip(); }
    function jumpToPoi() {
      dismissSegmentPrompt();
      if (currentVideo && isFinite(poiStart)) { try { setSponsorVideoTime(currentVideo, Math.max(0, poiStart)); } catch(e) {} }
      scheduleSkip();
    }
    keepButton.onclick = function(event) { if (event) { event.preventDefault(); event.stopPropagation(); } keepWatching(); };
    jumpButton.onclick = function(event) { if (event) { event.preventDefault(); event.stopPropagation(); } jumpToPoi(); };
    var keyHandler = function(event) {
      if (!activePrompt) return;
      var key = event.key || '';
      var code = event.keyCode || event.which || 0;
      if (key === 'ArrowLeft' || key === 'ArrowRight' || code === 37 || code === 39) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        selected = selected === 0 ? 1 : 0;
        updateSelection();
        try { (selected === 1 ? jumpButton : keepButton).focus(); } catch(e) {}
        return;
      }
      var isBack = key === 'Escape' || key === 'Backspace' || key === 'o' || key === 'O' || code === 27 || code === 8 || code === 79;
      if (isBack) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        keepWatching();
        return;
      }
      var activate = key === 'Enter' || key === ' ' || key === 'Spacebar' || key === 'x' || key === 'X' || code === 13 || code === 32 || code === 88;
      if (activate) {
        if (event.preventDefault) event.preventDefault();
        if (event.stopPropagation) event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        if (selected === 1) jumpToPoi(); else keepWatching();
      }
    };
    overlay._mhKeyHandler = keyHandler;
    panel.appendChild(title);
    panel.appendChild(detail);
    panel.appendChild(buttons);
    buttons.appendChild(keepButton);
    buttons.appendChild(buttonSpacer);
    buttons.appendChild(jumpButton);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    activePrompt = overlay;
    document.addEventListener('keydown', keyHandler, true);
    updateSelection();
    try { jumpButton.focus(); } catch(e) {}
    activePromptTimeout = setTimeout(function() { keepWatching(); }, 10000);
  }


  function mhHasExclusiveAccessForCurrentVideo() {
    if (!sponsorBlockEnabled || !sponsorBlockConfigReady || !currentVideo ||
        !blockedCategories.includes('exclusive_access')) return false;
    return allSponsorSegments.some(function(segment) {
      return segment && segment.category === 'exclusive_access';
    });
  }

  // Use Cobalt's native player-disclosure renderer.

  // Add the paid-content field to the player response so Cobalt shows its native disclosure.
  function mhPatchPaidContentOverlay(playerResponse) {
    if (!playerResponse || typeof playerResponse !== 'object' ||
        !playerResponse.videoDetails || playerResponse.videoDetails.videoId !== currentVideoId ||
        !mhHasExclusiveAccessForCurrentVideo()) return false;
    if (!playerResponse.paidContentOverlay) {
      // durationMs controls the native disclosure timeout (10 seconds).
      playerResponse.paidContentOverlay = {
        paidContentOverlayRenderer: {
          text: { simpleText: 'SponsorBlock: Exclusive access' },
          durationMs: '10000',
          navigationEndpoint: {
            webviewEndpoint: {
              url: 'https://wiki.sponsor.ajay.app/w/Full_Video_Labels'
            }
          },
          icon: { iconType: 'MONEY_HAND' },
          showInPip: true
        }
      };
    }
    return true;
  }

  // Cobalt exposes the selected item as currentVideoEndpoint in
  // the watch-page response. This is more reliable than waiting for the hash
  // URL to change (manual Next/menu selections can update page data first).
  function mhFindCurrentVideoEndpointId(root) {
    var seen = [];
    var visited = 0;
    function walk(value, depth) {
      if (!value || typeof value !== 'object' || depth > 9 || visited++ > 2500) return null;
      if (seen.indexOf(value) !== -1) return null;
      seen.push(value);
      if (value.currentVideoEndpoint && value.currentVideoEndpoint.watchEndpoint &&
          value.currentVideoEndpoint.watchEndpoint.videoId) {
        return value.currentVideoEndpoint.watchEndpoint.videoId;
      }
      // Some Cobalt builds wrap the page response under data/contents.
      for (var key in value) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
        var found = walk(value[key], depth + 1);
        if (found) return found;
      }
      return null;
    }
    try { return walk(root, 0); } catch(e) { return null; }
  }

  function mhPatchPlayerResponse(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;

    var selectedId = mhFindCurrentVideoEndpointId(parsed);
    if (selectedId && selectedId !== currentVideoId) {
      mhBeginPendingVideo(selectedId);
    }

    if (parsed.videoDetails && parsed.videoDetails.videoId) {
      mhLastPlayerResponse = parsed;
      mhPatchPaidContentOverlay(parsed);
      if (mhPendingVideo && parsed.videoDetails.videoId === mhPendingVideo.id) {
        mhTryActivatePendingVideo();
      }
    }
  }

  function maybeShowExclusiveAccessOverlay() {
    if (!mhHasExclusiveAccessForCurrentVideo()) return;
    // Also patch the saved response in case segment data arrived after parsing.
    if (mhLastPlayerResponse) mhPatchPaidContentOverlay(mhLastPlayerResponse);
  }

  function maybeShowPoiPrompt() {
    if (!sponsorBlockEnabled || !sponsorBlockConfigReady || !currentVideo || poiPromptShownForVideo || !blockedCategories.includes('poi_highlight')) return;
    var poiSegments = allSponsorSegments.filter(function(segment) { return segment && segment.category === 'poi_highlight' && Array.isArray(segment.segment) && segment.segment.length >= 2 && isFinite(Number(segment.segment[0])); });
    if (!poiSegments.length) return;
    poiSegments.sort(function(a, b) { return Number(a.segment[0]) - Number(b.segment[0]); });
    poiPromptShownForVideo = true;
    showPoiPromptStyle1(poiSegments[0]);
  }

  // --------------------------------------------------------------------------
  // VOLUME CONTROL MODULE (inserted by the build)
  // --------------------------------------------------------------------------
  __MH_VOLUME_CONTROL_MODULE__

  // --------------------------------------------------------------------------
  // VIDEO ATTACHMENT AND NAVIGATION LIFECYCLE
  // --------------------------------------------------------------------------
  function detachVideo() {
    dismissSegmentPrompt();
    removeSponsorBlockBar();
    if (currentVideo) {
      currentVideo.removeEventListener('play', onScheduleSkip);
      currentVideo.removeEventListener('pause', onScheduleSkip);
      currentVideo.removeEventListener('timeupdate', onScheduleSkip);
      currentVideo.removeEventListener('loadedmetadata', renderSponsorBlockBar);
      currentVideo.removeEventListener('durationchange', renderSponsorBlockBar);
      currentVideo = null;
    }
    if (skipTimeout) {
      clearTimeout(skipTimeout);
      skipTimeout = null;
    }
  }


  function attachVideo() {
    detachVideo();
    var video = document.querySelector('video');
    if (!video) {
      setTimeout(attachVideo, 200);
      return;
    }
    currentVideo = video;
    sponsorVideoTimeOffset = 0;
    sponsorVideoDurationOverride = 0;
    sponsorVideoTimeOffsetCandidate = Number(video.currentTime) || 0;
    youtubeNativeVolume = video.volume;
    applySavedVolume(currentVideo);
    currentVideo.addEventListener('loadedmetadata', function() { applySavedVolume(video); });
    currentVideo.addEventListener('play', function() { applySavedVolume(video); });
    setTimeout(function() { applySavedVolume(video); }, 500);
    setTimeout(function() { applySavedVolume(video); }, 1500);
    currentVideo.addEventListener('play', onScheduleSkip);
    currentVideo.addEventListener('pause', onScheduleSkip);
    currentVideo.addEventListener('timeupdate', onScheduleSkip);
    currentVideo.addEventListener('loadedmetadata', renderSponsorBlockBar);
    currentVideo.addEventListener('durationchange', renderSponsorBlockBar);
    renderSponsorBlockBar();
    maybeShowPoiPrompt();
    maybeShowExclusiveAccessOverlay();
  }

  function mhTryActivatePendingVideo() {
    var pending = mhPendingVideo;
    if (!pending) return false;

    // Do not request segments just because Cobalt selected an item in its
    // page data. Wait until the watch URL identifies that item AND the new
    // media element has actually begun playback.
    var urlId = getVideoId();
    if (urlId !== pending.id) return false;

    var video = document.querySelector('video');
    if (!video || video.readyState < 1 || !isFinite(video.duration) || video.duration <= 0) return false;
    if (video.paused || video.ended) return false;

    var liveSource = video.currentSrc || video.src || '';
    var sourceChanged = !!pending.oldSource && !!liveSource && liveSource !== pending.oldSource;
    var durationChanged = isFinite(pending.oldDuration) &&
      Math.abs(video.duration - pending.oldDuration) > 1.5;
    var timeReset = isFinite(video.currentTime) && video.currentTime <= 2.5;
    var timeMovedBack = isFinite(pending.oldCurrentTime) &&
      video.currentTime < pending.oldCurrentTime - 0.25;

    // Cobalt commonly reuses the same <video> element and MediaSource URL.
    // In that case the reset to the new video's opening time is our signal.
    var mediaConfirmed = sourceChanged || durationChanged || timeMovedBack ||
      (timeReset && Date.now() - pending.startedAt >= 500);
    if (!mediaConfirmed) return false;

    // Cobalt's reused media element can retain the previous video's clock.
    // A changed duration plus an unchanged source and carried currentTime
    // distinguishes that case from an ordinary video opened at its own time.
    var clockCarriedAcrossTransition = !sourceChanged && !!pending.oldSource && !!liveSource &&
      liveSource === pending.oldSource && durationChanged &&
      isFinite(pending.oldCurrentTime) && pending.oldCurrentTime > 2.5 &&
      isFinite(video.currentTime) &&
      Math.abs(video.currentTime - pending.oldCurrentTime) <= 1.5;

    mhPendingVideo = null;
    if (mhPendingVideoActivationTimer) {
      clearInterval(mhPendingVideoActivationTimer);
      mhPendingVideoActivationTimer = null;
    }

    // The URL now names the playing video. Start the existing local proxy
    // request immediately; it forwards the video ID to SponsorBlock's API.
    currentVideoId = pending.id;
    attachVideo();
    sponsorVideoClockCarryoverConfirmed = clockCarriedAcrossTransition;
    if (sponsorBlockConfigReady && sponsorBlockEnabled) loadSponsorBlock(currentVideoId);
    renderSponsorBlockBar();
    return true;
  }

  function mhBeginPendingVideo(videoId) {
    var oldVideo = currentVideo || document.querySelector('video');
    var oldDuration = oldVideo && oldVideo.duration;
    var oldCurrentTime = oldVideo && oldVideo.currentTime;
    var oldSource = oldVideo && (oldVideo.currentSrc || oldVideo.src || '');
    currentVideoId = videoId;
    sponsorVideoClockCarryoverConfirmed = false;
    lastObservedTime = 0;
    openingRewindGraceUntil = 0;
    sponsorSegments = [];
    allSponsorSegments = [];
    removeSponsorBlockBar();
    handledSegments = {};
    poiPromptShownForVideo = false;
    dismissSegmentPrompt();
    detachVideo();
    mhPendingVideo = {
      id: videoId,
      previousId: getVideoId(),
      startedAt: Date.now(),
      oldDuration: oldDuration,
      oldCurrentTime: oldCurrentTime,
      oldSource: oldSource
    };
    if (!mhPendingVideoActivationTimer) {
      mhPendingVideoActivationTimer = setInterval(function() {
        mhTryActivatePendingVideo();
      }, 100);
    }
    mhTryActivatePendingVideo();
  }

  function onVideoChange() {
    var videoId = getVideoId();
    if (!videoId) return;
    if (mhPendingVideo) {
      // Do not let the old hash overwrite a newly selected currentVideoEndpoint.
      // On Cobalt, the selected endpoint/page data can lead URL synchronization.
      if (videoId === mhPendingVideo.previousId) return;
      if (videoId === mhPendingVideo.id) {
        mhTryActivatePendingVideo();
        return;
      }
    }
    if (videoId !== currentVideoId) mhBeginPendingVideo(videoId);
  }

  // Cobalt's URL can lead its actual media switch. Wait until the watch
  // metadata/player response and the media element agree before loading segments.
  window.addEventListener('hashchange', onVideoChange, false);
  window.addEventListener('popstate', onVideoChange, false);
  window.addEventListener('yt-navigate-start', onVideoChange, false);
  window.addEventListener('yt-navigate-finish', onVideoChange, false);
  window.addEventListener('yt-page-data-updated', onVideoChange, false);
  onVideoChange();

  setInterval(function() {
    onVideoChange();
    mhTryActivatePendingVideo();
    var liveVideo = document.querySelector('video');
    if (!mhPendingVideo && currentVideo && liveVideo && liveVideo !== currentVideo) {
      attachVideo();
    }
  }, 250);
