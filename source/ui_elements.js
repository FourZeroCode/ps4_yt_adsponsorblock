  // --------------------------------------------------------------------------
  // UI ELEMENT FILTERING
  // Remove end-screen and player-overlay data from parsed responses.
  // --------------------------------------------------------------------------
  var endCardsEnabled = true;
  var upNextEnabled = true;

  function mhPatchEndCardsResponse(parsed) {
    if (!endCardsEnabled || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    if (parsed.endscreen) delete parsed.endscreen;
  }

  function mhPatchUpNextResponse(parsed) {
    if (!upNextEnabled || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    if (parsed.playerOverlays) delete parsed.playerOverlays;
  }

  mhRegisterJsonParsePatch(mhPatchEndCardsResponse);
  mhRegisterJsonParsePatch(mhPatchUpNextResponse);