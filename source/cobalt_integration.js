  // --------------------------------------------------------------------------
  // COBALT SETTINGS AND COMMANDS
  // --------------------------------------------------------------------------
  (function installCobaltSettingsIntegration() {
    // Add AdlessTube entries to Cobalt Settings and register their actions.
    var MH_ACTION='MH_YT_SB_OPEN_SETTINGS';
    var MH_OPEN_SB_SETTINGS='MH_YT_SB_OPEN_SPONSORBLOCK_SETTINGS';
    var MH_OPEN_UPDATE_CENTER='MH_YT_SB_OPEN_UPDATE_CENTER';
    var MH_OPEN_UI_ELEMENTS='MH_YT_SB_OPEN_UI_ELEMENTS';
    var MH_CHECK_UPDATES='MH_YT_SB_CHECK_UPDATES';
    var MH_TOGGLE_STARTUP_UPDATE_CHECK='MH_YT_SB_TOGGLE_STARTUP_UPDATE_CHECK';
    var MH_TOGGLE_ADBLOCK='MH_YT_SB_TOGGLE_ADBLOCK';
    var MH_TOGGLE_SPONSORBLOCK='MH_YT_SB_TOGGLE_SPONSORBLOCK';
    // The Settings switch is separate from Volume Control's player-row button.
    var MH_TOGGLE_VOLUME_CONTROL='MH_YT_SB_TOGGLE_VOLUME_CONTROL';
    var MH_TOGGLE_END_CARDS='MH_YT_SB_TOGGLE_END_CARDS';
    var MH_TOGGLE_UP_NEXT='MH_YT_SB_TOGGLE_UP_NEXT';
    var MH_TOGGLE_HIDE_VOLUME_BUTTON='MH_YT_SB_TOGGLE_HIDE_VOLUME_BUTTON';
    var MH_TOGGLE='MH_YT_SB_TOGGLE_CATEGORY';
    var MH_OPEN_CATEGORIES='MH_YT_SB_OPEN_CATEGORIES';
    var MH_OPEN_OTHER_CATEGORIES='MH_YT_SB_OPEN_OTHER_CATEGORIES';
    var MH_OPEN_BUTTON_STYLE='MH_YT_SB_OPEN_BUTTON_STYLE';
    var MH_SELECT_BUTTON_STYLE='MH_YT_SB_SELECT_BUTTON_STYLE';
    var MH_MODE='MH_YT_SB_TOGGLE_SKIP_MODE';
    var MH_SELECT_MODE='MH_YT_SB_SELECT_SKIP_MODE';
    var MH_OPEN_MIN_DURATION='MH_YT_SB_OPEN_MIN_SEGMENT_DURATION';
    var MH_SELECT_MIN_DURATION='MH_YT_SB_SELECT_MIN_SEGMENT_DURATION';
    var mhCategoryLabels={
      sponsor:'Sponsor',intro:'Intro',outro:'Outro',selfpromo:'Self promotion',
      interaction:'Interaction reminder',music_offtopic:'Non-music section',
      preview:'Preview / recap',filler:'Filler',hook:'Hook'
    };
    var mhOtherCategoryLabels={poi_highlight:'POI highlight',chapter:'Chapter',exclusive_access:'Exclusive access'};
    // Add AdlessTube to Cobalt's Settings category list.
    function mhText(value) {
      if (!value) return '';
      if (value.simpleText) return value.simpleText;
      var runs = value.runs || [];
      var text = '';
      for (var i = 0; i < runs.length; i++) text += runs[i].text || '';
      return text;
    }
    function mhIsRestrictedModeSetting(entry){
      var setting=entry&&entry.settingBooleanRenderer;if(!setting)return false;
      var endpoints=[setting.enableServiceEndpoint,setting.disableServiceEndpoint];
      for(var i=0;i<endpoints.length;i++){
        var data=endpoints[i]&&endpoints[i].setClientSettingEndpoint&&endpoints[i].setClientSettingEndpoint.settingDatas;
        if(!Array.isArray(data))continue;
        for(var j=0;j<data.length;j++){
          var enumValue=data[j]&&data[j].clientSettingEnum;
          if(enumValue&&enumValue.item==='SAFETY_MODE')return true;
        }
      }
      return false;
    }
    // Settings entries arrive in JSON responses, so patch them through the shared parser hook.
    var MH_SETTINGS_ITEM_ID='YT_SPONSORBLOCK_SETTINGS';
    function mhPatchSettingsData(root){
      if(!root||typeof root!=='object')return root;
      var seen=[];
      function visit(node,depth){
        if(!node||typeof node!=='object'||depth>24||seen.indexOf(node)>=0)return;
        seen.push(node);
        if(Array.isArray(node)){
          for(var i=0;i<node.length;i++){
            var collection=node[i]&&node[i].settingCategoryCollectionRenderer;
            if(collection&&Array.isArray(collection.items)){
              var items=collection.items,restricted=-1,exists=false;
              for(var j=0;j<items.length;j++){
                var entry=items[j]||{},action=entry.settingActionRenderer,booleanSetting=entry.settingBooleanRenderer;
                var id=(action&&action.itemId)||(booleanSetting&&booleanSetting.itemId)||'';
                var label=mhText((action&&action.title)||(booleanSetting&&booleanSetting.title));
                if(id===MH_SETTINGS_ITEM_ID||label==='AdlessTube')exists=true;
                if(mhIsRestrictedModeSetting(entry))restricted=j;
              }
              if(!exists&&restricted>=0){
                items.splice(restricted+1,0,{settingActionRenderer:{
                  title:{runs:[{text:'AdlessTube'}]},
                  summary:{runs:[{text:'Configure AdlessTube settings'}]},
                  itemId:MH_SETTINGS_ITEM_ID,
                  serviceEndpoint:{signalAction:{customAction:{action:MH_ACTION,parameters:[]}}}
                }});
                exists=true;
              }
            }
            visit(node[i],depth+1);
          }
          return;
        }
        for(var key in node)if(Object.prototype.hasOwnProperty.call(node,key))visit(node[key],depth+1);
      }
      visit(root,0);return root;
    }
    function mhInstallSettingsJsonHook() {
      return mhRegisterJsonParsePatch(mhPatchSettingsData);
    }
    mhInstallSettingsJsonHook();
    var mhJsonHookAttempts = 0;
    var mhJsonHookTimer = setInterval(function() {
      mhJsonHookAttempts++;
      if (mhInstallSettingsJsonHook() || mhJsonHookAttempts >= 80) {
        clearInterval(mhJsonHookTimer);
      }
    }, 250);

    // Build the SponsorBlock submenu and its nested submenus.
    function mhOpenPopup(resolve, config, updateExisting){
      if(!resolve)return;
      var currentMode=(config&&(config.skipMode==='confirm'||config.skipMode==='silent'))?config.skipMode:'auto';
      var items=[{compactLinkRenderer:{
        title:{runs:[{text:'Segment skip mode'}]},
        icon:{iconType:'SKIP_NEXT'},
        subtitle:{simpleText:currentMode==='auto'?'Auto skip':(currentMode==='confirm'?'Ask for confirmation':'Auto without notifications')},
        secondaryIcon:{iconType:'CHEVRON_RIGHT'},
        serviceEndpoint:{signalAction:{customAction:{action:MH_MODE,parameters:[]}}}
      }},{compactLinkRenderer:{
        title:{runs:[{text:'Ignore Segments Under'}]},
        subtitle:{simpleText:(config&&typeof config.minSegmentDuration==='number'&&config.minSegmentDuration>0)?(config.minSegmentDuration+(config.minSegmentDuration===1?' second':' seconds')):'Disabled'},
        secondaryIcon:{iconType:'CHEVRON_RIGHT'},
        serviceEndpoint:{signalAction:{customAction:{action:MH_OPEN_MIN_DURATION,parameters:[]}}}
      }},{compactLinkRenderer:{
        title:{runs:[{text:'Skip categories'}]},
        subtitle:{simpleText:'Choose which categories to skip'},
        secondaryIcon:{iconType:'CHEVRON_RIGHT'},
        serviceEndpoint:{signalAction:{customAction:{action:MH_OPEN_CATEGORIES,parameters:[]}}}
      }},{compactLinkRenderer:{
        title:{runs:[{text:'Special categories'}]},
        subtitle:{simpleText:'Additional SponsorBlock categories'},
        secondaryIcon:{iconType:'CHEVRON_RIGHT'},
        serviceEndpoint:{signalAction:{customAction:{action:MH_OPEN_OTHER_CATEGORIES,parameters:[]}}}
      }}];
      var popup={
        openPopupAction:{
          popupType:'MODAL',
          popup:{
            overlaySectionRenderer:{
              overlay:{
                overlayTwoPanelRenderer:{
                  actionPanel:{
                    overlayPanelRenderer:{
                      header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'SponsorBlock'}]}}},
                      content:{overlayPanelItemListRenderer:{items:items}}
                    }
                  }
                }
              }
            }
          },
          backButton:{signalAction:{signal:'POPUP_BACK'}},
          dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},
          uniqueId:'yt-sponsorblock-settings',
          selectedIndex:0
        }
      };
      if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
      resolve(popup);
    }
    // AdlessTube main menu and Update Center submenu.

    // Plugins can register menu entries, command handlers and lifecycle callbacks.
    var mhPluginManager = (function() {
      var registeredPlugins = [];

      function register(plugin) {
        if (!plugin || typeof plugin !== 'object' ||
            typeof plugin.id !== 'string' || !plugin.id) return false;

        var replaced = false;
        for (var i = 0; i < registeredPlugins.length; i++) {
          if (registeredPlugins[i] && registeredPlugins[i].id === plugin.id) {
            registeredPlugins[i] = plugin;
            replaced = true;
            break;
          }
        }
        if (!replaced) registeredPlugins.push(plugin);

        try {
          if (typeof plugin.onLoad === 'function') plugin.onLoad(api);
        } catch (error) {
          try {
            if (window.console && window.console.error)
              window.console.error('[AdlessTube] Plugin onLoad failed:', plugin.id, error);
          } catch (ignore) {}
        }
        return true;
      }

      function getMenuItems() {
        var items = [];
        for (var i = 0; i < registeredPlugins.length; i++) {
          var plugin = registeredPlugins[i];
          if (!plugin || !Array.isArray(plugin.menuItems)) continue;
          for (var j = 0; j < plugin.menuItems.length; j++) {
            var item = plugin.menuItems[j];
            if (item && item.compactLinkRenderer) items.push(item);
          }
        }
        return items;
      }

      function dispatchCommand(command, dispatch) {
        var custom = (command && command.customAction) ||
          (command && command.signalAction && command.signalAction.customAction);

        for (var i = 0; i < registeredPlugins.length; i++) {
          var plugin = registeredPlugins[i];
          if (!plugin) continue;

          try {
            if (typeof plugin.onCommand === 'function' &&
                plugin.onCommand(command, dispatch) === true) return true;

            if (custom && custom.action && plugin.actions &&
                typeof plugin.actions[custom.action] === 'function') {
              if (plugin.actions[custom.action](
                    dispatch, custom.parameters || [], command) === true) return true;
            }
          } catch (error) {
            try {
              if (window.console && window.console.error)
                window.console.error('[AdlessTube] Plugin command handler failed:', plugin.id, error);
            } catch (ignore) {}
          }
        }
        return false;
      }

      function notifyNavigate() {
        for (var i = 0; i < registeredPlugins.length; i++) {
          var plugin = registeredPlugins[i];
          if (!plugin || typeof plugin.onNavigate !== 'function') continue;
          try {
            plugin.onNavigate();
          } catch (error) {
            try {
              if (window.console && window.console.error)
                window.console.error('[AdlessTube] Plugin navigation handler failed:', plugin.id, error);
            } catch (ignore) {}
          }
        }
      }

      var api = {
        register: register,
        getMenuItems: getMenuItems,
        dispatchCommand: dispatchCommand
      };

      window.addEventListener('yt-navigate-finish', notifyNavigate, false);
      return api;
    })();
    window.AdlessTubePlugins = mhPluginManager;

    function mhOpenAddonPopup(resolve,updateExisting){
      mhGetConfig().then(function(config){
        var adBlockEnabled=config.adBlockEnabled!==false;
        var adBlockItem={compactLinkRenderer:{
          title:{runs:[{text:'AdBlock'}]},
          subtitle:{simpleText:adBlockEnabled?'Enabled':'Disabled'},
          icon:{iconType:'PAID'},
          secondaryIcon:{iconType:adBlockEnabled?'CHECK_BOX':'CHECK_BOX_OUTLINE_BLANK'},
          serviceEndpoint:{signalAction:{customAction:{action:MH_TOGGLE_ADBLOCK,parameters:[]}}}
        }};
        var sponsorBlockEnabled=config.sponsorBlockEnabled!==false;
        var sponsorBlockToggleItem={compactLinkRenderer:{
          title:{runs:[{text:'SponsorBlock'}]},
          subtitle:{simpleText:sponsorBlockEnabled?'Enabled':'Disabled'},
          icon:{iconType:'MONEY_HAND'},
          secondaryIcon:{iconType:sponsorBlockEnabled?'CHECK_BOX':'CHECK_BOX_OUTLINE_BLANK'},
          serviceEndpoint:{signalAction:{customAction:{action:MH_TOGGLE_SPONSORBLOCK,parameters:[]}}}
        }};
        var volumeControlEnabled=config.volumeControlEnabled!==false;
        var volumeControlItem={compactLinkRenderer:{
          title:{runs:[{text:'Volume control'}]},
          subtitle:{simpleText:volumeControlEnabled?'Enabled':'Disabled'},
          icon:{iconType:'VOLUME_UP'},
          secondaryIcon:{iconType:volumeControlEnabled?'CHECK_BOX':'CHECK_BOX_OUTLINE_BLANK'},
          serviceEndpoint:{signalAction:{customAction:{action:MH_TOGGLE_VOLUME_CONTROL,parameters:[]}}}
        }};
        var item={compactLinkRenderer:{
          title:{runs:[{text:'SponsorBlock settings'}]},
          subtitle:{simpleText:'Skip mode and category settings'},
          icon:{iconType:'SETTINGS'},
          secondaryIcon:{iconType:'CHEVRON_RIGHT'},
          serviceEndpoint:{signalAction:{customAction:{action:MH_OPEN_SB_SETTINGS,parameters:[]}}}
        }};
        var uiElementsItem={compactLinkRenderer:{
          title:{runs:[{text:'UI elements'}]},
          subtitle:{simpleText:'Player interface and appearance settings'},
          icon:{iconType:'TV'},
          secondaryIcon:{iconType:'CHEVRON_RIGHT'},
          serviceEndpoint:{signalAction:{customAction:{action:MH_OPEN_UI_ELEMENTS,parameters:[]}}}
        }};
        var updateItem={compactLinkRenderer:{
          title:{runs:[{text:'Update Center'}]},
          subtitle:{simpleText:'Update and startup update settings'},
          icon:{iconType:'LANGUAGE'},
          secondaryIcon:{iconType:'CHEVRON_RIGHT'},
          serviceEndpoint:{signalAction:{customAction:{action:MH_OPEN_UPDATE_CENTER,parameters:[]}}}
        }};
        // Menu entries are optional; command-only plugins are supported too.
        var pluginMenuItems=[];
        try {
          pluginMenuItems=window.AdlessTubePlugins.getMenuItems();
        } catch(pluginMenuError) {}
        var popup={
          openPopupAction:{
            popupType:'MODAL',
            popup:{
              overlaySectionRenderer:{
                overlay:{
                  overlayTwoPanelRenderer:{
                    actionPanel:{
                      overlayPanelRenderer:{
                        header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'AdlessTube'}]}}},
                        content:{overlayPanelItemListRenderer:{items:[adBlockItem,sponsorBlockToggleItem,volumeControlItem,item,uiElementsItem].concat(pluginMenuItems,[updateItem])}}
                      }
                    }
                  }
                }
              }
            },
            backButton:{signalAction:{signal:'POPUP_BACK'}},
            dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},
            uniqueId:'ps4-yt-adsponsorblock',
            selectedIndex:0
          }
        };
        if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
        resolve(popup);
      }).catch(function(){
        var fallback={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'AdlessTube'}]}}},content:{overlayPanelItemListRenderer:{items:[]}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'ps4-yt-adsponsorblock',selectedIndex:0}};
        if(updateExisting){fallback.openPopupAction.updateAction=true;fallback.openPopupAction.shouldMatchUniqueId=true;}
        resolve(fallback);
      });
    }
    function mhOpenUIElements(resolve,updateExisting){
      mhGetConfig().then(function(config){
        var endCardsEnabled=config.endCardsEnabled!==false;
        var upNextEnabled=config.upNextEnabled!==false;
        var hideVolumeButton=config.hideVolumeButton===true;
        var skipButtonStyle=(config.skipButtonStyle==='style2'||config.skipButtonStyle==='style3')?config.skipButtonStyle:'style1';
        var skipButtonStyleLabel=skipButtonStyle==='style3'?'Style 3 (Dark Mode)':(skipButtonStyle==='style2'?'Style 2':'Style 1');
        var items=[
          {compactLinkRenderer:{
            title:{runs:[{text:'Hide End cards'}]},
            subtitle:{simpleText:endCardsEnabled?'Enabled':'Disabled'},
            icon:{iconType:'VISIBILITY_OFF'},
            secondaryIcon:{iconType:endCardsEnabled?'CHECK_BOX':'CHECK_BOX_OUTLINE_BLANK'},
            serviceEndpoint:{signalAction:{customAction:{action:MH_TOGGLE_END_CARDS,parameters:[]}}}
          }},
          {compactLinkRenderer:{
            title:{runs:[{text:'Hide Up next'}]},
            subtitle:{simpleText:upNextEnabled?'Enabled':'Disabled'},
            icon:{iconType:'VISIBILITY_OFF'},
            secondaryIcon:{iconType:upNextEnabled?'CHECK_BOX':'CHECK_BOX_OUTLINE_BLANK'},
            serviceEndpoint:{signalAction:{customAction:{action:MH_TOGGLE_UP_NEXT,parameters:[]}}}
          }},
          {compactLinkRenderer:{
            title:{runs:[{text:'Hide volume button'}]},
            subtitle:{simpleText:hideVolumeButton?'Enabled':'Disabled'},
            icon:{iconType:'VISIBILITY_OFF'},
            secondaryIcon:{iconType:hideVolumeButton?'CHECK_BOX':'CHECK_BOX_OUTLINE_BLANK'},
            serviceEndpoint:{signalAction:{customAction:{action:MH_TOGGLE_HIDE_VOLUME_BUTTON,parameters:[]}}}
          }},
          {compactLinkRenderer:{
            title:{runs:[{text:'Skip button style'}]},
            subtitle:{simpleText:skipButtonStyleLabel},
            icon:{iconType:'SUBSCRIPTIONS'},
            secondaryIcon:{iconType:'CHEVRON_RIGHT'},
            serviceEndpoint:{signalAction:{customAction:{action:MH_OPEN_BUTTON_STYLE,parameters:[]}}}
          }}
        ];
        var popup={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'UI elements'}]}}},content:{overlayPanelItemListRenderer:{items:items}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'ps4-yt-adsponsorblock-ui-elements',selectedIndex:0}};
        if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
        resolve(popup);
      }).catch(function(){
        var popup={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'UI elements'}]}}},content:{overlayPanelItemListRenderer:{items:[]}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'ps4-yt-adsponsorblock-ui-elements',selectedIndex:0}};
        if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
        resolve(popup);
      });
    }
    function mhOpenUpdateCenter(resolve,updateExisting){
      mhGetConfig().then(function(config){
        var enabled=config.checkUpdatesOnStartup!==false;
        var items=[
          {compactLinkRenderer:{
            title:{runs:[{text:'Check for updates'}]},
            subtitle:{simpleText:'Manually check for a new version'},
            serviceEndpoint:{signalAction:{customAction:{action:MH_CHECK_UPDATES,parameters:[]}}}
          }},
          {compactLinkRenderer:{
            title:{runs:[{text:'Check for updates on startup'}]},
            subtitle:{simpleText:enabled?'Enabled':'Disabled'},
            secondaryIcon:{iconType:enabled?'CHECK_BOX':'CHECK_BOX_OUTLINE_BLANK'},
            serviceEndpoint:{signalAction:{customAction:{action:MH_TOGGLE_STARTUP_UPDATE_CHECK,parameters:[]}}}
          }}
        ];
        var popup={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'Update Center'}]}}},content:{overlayPanelItemListRenderer:{items:items}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'ps4-yt-adsponsorblock-update-center',selectedIndex:0}};
        if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
        resolve(popup);
      }).catch(function(){
        var popup={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'Update Center'}]}}},content:{overlayPanelItemListRenderer:{items:[]}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'ps4-yt-adsponsorblock-update-center',selectedIndex:0}};
        resolve(popup);
      });
    }
    // Save setting changes and refresh the open submenu.
    function mhToggleConfigBoolean(resolve, key, refreshPopup) {
      mhGetConfig().then(function(config) {
        config[key] = config[key] === false;
        return mhSaveConfig(config);
      }).then(function() {
        return mhGetConfig();
      }).then(function() {
        refreshPopup(resolve, true);
      }).catch(function() {
        try {
          mhGetConfig().then(function() { refreshPopup(resolve, true); });
        } catch(e) {}
      });
      return true;
    }

    function mhToggleStartupUpdateCheck(resolve) {
      return mhToggleConfigBoolean(resolve, 'checkUpdatesOnStartup', mhOpenUpdateCenter);
    }
    function mhToggleAdBlock(resolve) {
      return mhToggleConfigBoolean(resolve, 'adBlockEnabled', mhOpenAddonPopup);
    }
    function mhToggleSponsorBlock(resolve) {
      return mhToggleConfigBoolean(resolve, 'sponsorBlockEnabled', mhOpenAddonPopup);
    }
    function mhToggleVolumeControl(resolve) {
      return mhToggleConfigBoolean(resolve, 'volumeControlEnabled', mhOpenAddonPopup);
    }
    function mhToggleEndCards(resolve) {
      return mhToggleConfigBoolean(resolve, 'endCardsEnabled', mhOpenUIElements);
    }
    function mhToggleUpNext(resolve) {
      return mhToggleConfigBoolean(resolve, 'upNextEnabled', mhOpenUIElements);
    }
    function mhToggleHideVolumeButton(resolve) {
      mhGetConfig().then(function(config) {
        config.hideVolumeButton = config.hideVolumeButton !== true;
        return mhSaveConfig(config);
      }).then(function() {
        return mhGetConfig();
      }).then(function(config) {
        if (typeof mhSetVolumeButtonHidden === 'function') {
          mhSetVolumeButtonHidden(config.hideVolumeButton === true);
        }
        mhOpenUIElements(resolve, true);
      }).catch(function() {
        try {
          mhGetConfig().then(function(config) {
            if (typeof mhSetVolumeButtonHidden === 'function') {
              mhSetVolumeButtonHidden(config.hideVolumeButton === true);
            }
            mhOpenUIElements(resolve, true);
          });
        } catch(e) {}
      });
      return true;
    }
    // SponsorBlock category, skip-mode, button-style and duration actions.
    function mhOpenNative(resolve) {
      mhGetConfig().then(function(config) {
        mhOpenPopup(resolve, config);
      }).catch(function() {
        mhOpenPopup(resolve, { categories: [] });
      });
    }
    function mhToggleCategory(resolve,id){
      if(!id||(!mhCategoryLabels[id]&&!mhOtherCategoryLabels[id]))return true;
      mhGetConfig().then(function(config){
        var enabled=Array.isArray(config.categories)?config.categories.slice():[];
        var at=enabled.indexOf(id);
        if(at>=0)enabled.splice(at,1);else enabled.push(id);
        config.categories=enabled;
        return mhSaveConfig(config);
      }).then(function(){
        return mhGetConfig();
      }).then(function(config){if(mhOtherCategoryLabels[id])mhOpenOtherCategoriesPopup(resolve,config,true);else mhOpenCategoriesPopup(resolve,config,true);})
        .catch(function(){try{mhGetConfig().then(function(config){if(mhOtherCategoryLabels[id])mhOpenOtherCategoriesPopup(resolve,config,true);else mhOpenCategoriesPopup(resolve,config,true);});}catch(e){}});
      return true;
    }
    function mhOpenMinDurationPopup(resolve,config,updateExisting){
      var current=(config&&typeof config.minSegmentDuration==='number'&&isFinite(config.minSegmentDuration)&&config.minSegmentDuration>=0)?config.minSegmentDuration:0;
      var choices=[0,1,2,3,4,5,6,7,8,9,10,15,20,30,40,50,60];
      var selectedIndex=choices.indexOf(current);if(selectedIndex<0)selectedIndex=0;
      var items=choices.map(function(value){var label=value===0?'Disabled':(value+(value===1?' second':' seconds'));return {compactLinkRenderer:{
        title:{runs:[{text:label}]},
        secondaryIcon:current===value?{iconType:'CHECK'}:undefined,
        serviceEndpoint:{signalAction:{customAction:{action:MH_SELECT_MIN_DURATION,parameters:[String(value)]}}}
      }};});
      var popup={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'Ignore Segments Under'}]}}},content:{overlayPanelItemListRenderer:{items:items,selectedIndex:selectedIndex}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'yt-sponsorblock-min-segment-duration'}};
      if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
      resolve(popup);
    }
    function mhOpenMinDuration(resolve){
      mhGetConfig().then(function(config){mhOpenMinDurationPopup(resolve,config);})
        .catch(function(){mhOpenMinDurationPopup(resolve,{minSegmentDuration:0});});
      return true;
    }
    function mhSelectMinDuration(resolve,value){
      var duration=Number(value);var choices=[0,1,2,3,4,5,6,7,8,9,10,15,20,30,40,50,60];
      if(!isFinite(duration)||choices.indexOf(duration)<0)return true;
      mhGetConfig().then(function(config){
        config.minSegmentDuration=duration;
        return mhSaveConfig(config);
      }).then(function(){return mhGetConfig();})
        .then(function(config){
          resolve({commandExecutorCommand:{commands:[{signalAction:{signal:'POPUP_BACK'}}]}});
          mhOpenPopup(resolve,config,true);
        })
        .catch(function(){try{mhGetConfig().then(function(config){resolve({commandExecutorCommand:{commands:[{signalAction:{signal:'POPUP_BACK'}}]}});mhOpenPopup(resolve,config,true);});}catch(e){}});
      return true;
    }
    function mhOpenCategoriesPopup(resolve,config,updateExisting){
      var enabled=(config&&Array.isArray(config.categories))?config.categories:[];
      var ids=Object.keys(mhCategoryLabels);
      var items=ids.map(function(id){
        var active=enabled.indexOf(id)>=0;
        return {compactLinkRenderer:{
          title:{runs:[{text:mhCategoryLabels[id]}]},
          subtitle:{simpleText:id},
          secondaryIcon:active?{iconType:'CHECK'}:undefined,
          serviceEndpoint:{signalAction:{customAction:{action:MH_TOGGLE,parameters:[id]}}}
        }};
      });
      var popup={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'Skip categories'}]}}},content:{overlayPanelItemListRenderer:{items:items}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'yt-sponsorblock-categories',selectedIndex:0}};
      if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
      resolve(popup);
    }
    function mhOpenCategories(resolve){
      mhGetConfig().then(function(config){mhOpenCategoriesPopup(resolve,config);})
        .catch(function(){mhOpenCategoriesPopup(resolve,{categories:[]});});
      return true;
    }
    function mhOpenOtherCategoriesPopup(resolve,config,updateExisting){
      var enabled=(config&&Array.isArray(config.categories))?config.categories:[];
      var ids=Object.keys(mhOtherCategoryLabels);
      var items=ids.map(function(id){
        var active=enabled.indexOf(id)>=0;
        return {compactLinkRenderer:{
          title:{runs:[{text:mhOtherCategoryLabels[id]}]},
          subtitle:{simpleText:id},
          secondaryIcon:active?{iconType:'CHECK'}:undefined,
          serviceEndpoint:{signalAction:{customAction:{action:MH_TOGGLE,parameters:[id]}}}
        }};
      });
      var popup={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'Special categories'}]}}},content:{overlayPanelItemListRenderer:{items:items}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'yt-sponsorblock-other-categories',selectedIndex:0}};
      if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
      resolve(popup);
    }
    function mhOpenOtherCategories(resolve){
      mhGetConfig().then(function(config){mhOpenOtherCategoriesPopup(resolve,config);})
        .catch(function(){mhOpenOtherCategoriesPopup(resolve,{categories:[]});});
      return true;
    }
    function mhOpenButtonStylePopup(resolve,config,updateExisting){
      var current=config&&(config.skipButtonStyle==='style2'||config.skipButtonStyle==='style3')?config.skipButtonStyle:'style1';
      var choices=[['style1','Style 1'],['style2','Style 2'],['style3','Style 3 (Dark Mode)']];
      var selectedIndex=current==='style3'?2:(current==='style2'?1:0);
      var items=choices.map(function(choice){return {compactLinkRenderer:{
        title:{runs:[{text:choice[1]}]},
        secondaryIcon:{iconType:current===choice[0]?'CHECK_BOX':'CHECK_BOX_OUTLINE_BLANK'},
        serviceEndpoint:{signalAction:{customAction:{action:MH_SELECT_BUTTON_STYLE,parameters:[choice[0]]}}}
      }};});
      var popup={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'Skip Button Style'}]}}},content:{overlayPanelItemListRenderer:{items:items,selectedIndex:selectedIndex}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'yt-sponsorblock-button-style'}};
      if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
      resolve(popup);
    }
    function mhOpenButtonStyle(resolve){
      mhGetConfig().then(function(config){mhOpenButtonStylePopup(resolve,config);})
        .catch(function(){mhOpenButtonStylePopup(resolve,{skipButtonStyle:'style1'});});
      return true;
    }
    function mhSelectButtonStyle(resolve,style){
      if(style!=='style1'&&style!=='style2'&&style!=='style3')return true;
      mhGetConfig().then(function(config){
        config.skipButtonStyle=style;
        return mhSaveConfig(config);
      }).then(function(){return mhGetConfig();})
        .then(function(){
          resolve({commandExecutorCommand:{commands:[{signalAction:{signal:'POPUP_BACK'}}]}});
          mhOpenUIElements(resolve,true);
        })
        .catch(function(){try{mhGetConfig().then(function(){resolve({commandExecutorCommand:{commands:[{signalAction:{signal:'POPUP_BACK'}}]}});mhOpenUIElements(resolve,true);});}catch(e){}});
      return true;
    }
    function mhOpenModePopup(resolve,config,updateExisting){
      var current=(config&&(config.skipMode==='confirm'||config.skipMode==='silent'))?config.skipMode:'auto';
      var choices=[['auto','Auto skip'],['silent','Auto without notifications'],['confirm','Ask for confirmation']];
      var selectedIndex=0;
      for(var i=0;i<choices.length;i++){if(current===choices[i][0]){selectedIndex=i;break;}}
      var items=choices.map(function(choice){return {compactLinkRenderer:{
        title:{runs:[{text:choice[1]}]},
        secondaryIcon:{iconType:current===choice[0]?'CHECK_BOX':'CHECK_BOX_OUTLINE_BLANK'},
        serviceEndpoint:{signalAction:{customAction:{action:MH_SELECT_MODE,parameters:[choice[0]]}}}
      }};});
      var popup={openPopupAction:{popupType:'MODAL',popup:{overlaySectionRenderer:{overlay:{overlayTwoPanelRenderer:{actionPanel:{overlayPanelRenderer:{header:{overlayPanelHeaderRenderer:{title:{runs:[{text:'Segment skip mode'}]}}},content:{overlayPanelItemListRenderer:{items:items,selectedIndex:selectedIndex}}}}}}}},backButton:{signalAction:{signal:'POPUP_BACK'}},dismissalCommand:{signalAction:{signal:'POPUP_BACK'}},uniqueId:'yt-sponsorblock-skip-mode'}};
      if(updateExisting){popup.openPopupAction.updateAction=true;popup.openPopupAction.shouldMatchUniqueId=true;}
      resolve(popup);
    }
    function mhOpenSkipMode(resolve){
      mhGetConfig().then(function(config){mhOpenModePopup(resolve,config);})
        .catch(function(){mhOpenModePopup(resolve,{skipMode:'auto'});});
      return true;
    }
    function mhSelectSkipMode(resolve,mode){
      if(['auto','confirm','silent'].indexOf(mode)<0)return true;
      mhGetConfig().then(function(config){
        config.skipMode=mode;
        return mhSaveConfig(config);
      }).then(function(){return mhGetConfig();})
        .then(function(config){
          resolve({commandExecutorCommand:{commands:[{signalAction:{signal:'POPUP_BACK'}}]}});
          mhOpenPopup(resolve,config,true);
        })
        .catch(function(){try{mhGetConfig().then(function(config){resolve({commandExecutorCommand:{commands:[{signalAction:{signal:'POPUP_BACK'}}]}});mhOpenPopup(resolve,config,true);});}catch(e){}});
      return true;
    }
    // Insert AdlessTube into Cobalt menus and route its commands.
    function mhIsVideoQualityItem(renderer) {
      if (!renderer) return false;
      var endpoint = renderer.serviceEndpoint;
      return !!(
        (endpoint && endpoint.openClientOverlayAction &&
          endpoint.openClientOverlayAction.type === 'CLIENT_OVERLAY_TYPE_VIDEO_QUALITY') ||
        (renderer.icon && renderer.icon.iconType === 'VIDEO_QUALITY')
      );
    }

    function mhIsAddonMenuItem(renderer) {
      var endpoint = renderer && renderer.serviceEndpoint;
      var custom = endpoint &&
        (endpoint.customAction || (endpoint.signalAction && endpoint.signalAction.customAction));
      return !!(custom && custom.action === MH_ACTION);
    }

    function mhFindArrays(node, depth, output) {
      if (!node || typeof node !== 'object' || depth > 12) return;
      if (Array.isArray(node)) {
        var hasQualityItem = false;
        var hasAddonItem = false;
        for (var i = 0; i < node.length; i++) {
          var renderer = node[i] && node[i].compactLinkRenderer;
          if (!renderer) continue;
          if (mhIsVideoQualityItem(renderer)) hasQualityItem = true;
          if (mhIsAddonMenuItem(renderer)) hasAddonItem = true;
        }
        if (hasQualityItem && !hasAddonItem) output.push(node);
        for (var j = 0; j < node.length; j++) mhFindArrays(node[j], depth + 1, output);
        return;
      }
      for (var key in node) {
        if (Object.prototype.hasOwnProperty.call(node, key)) {
          mhFindArrays(node[key], depth + 1, output);
        }
      }
    }

    function mhPatchPopup(command) {
      if (!command || !command.openPopupAction || !command.openPopupAction.popup) return;
      var arrays = [];
      mhFindArrays(command.openPopupAction.popup, 0, arrays);

      for (var a = 0; a < arrays.length; a++) {
        var items = arrays[a];
        var alreadyAdded = false;
        var qualityIndex = -1;
        for (var i = 0; i < items.length; i++) {
          var renderer = items[i] && items[i].compactLinkRenderer;
          if (!renderer) continue;
          if (mhIsAddonMenuItem(renderer)) alreadyAdded = true;
          if (mhIsVideoQualityItem(renderer)) qualityIndex = i;
        }
        if (alreadyAdded || qualityIndex < 0) continue;

        items.splice(qualityIndex, 0, { compactLinkRenderer: {
          title: { simpleText: 'AdlessTube' },
          icon: { iconType: 'NOT_INTERESTED' },
          secondaryIcon: { iconType: 'CHEVRON_RIGHT' },
          serviceEndpoint: { signalAction: { customAction: { action: MH_ACTION, parameters: [] } } }
        } });
      }
    }

    // Route shared Cobalt commands to the module that handles each feature.
    function mhInstallCommandHook() {
      var table = window._yttv;
      if (!table) return false;
      var didPatch = false;

      for (var key in table) {
        var instance = table[key] && table[key].instance;
        if (!instance || typeof instance.resolveCommand !== 'function' ||
            instance.resolveCommand.__mhSbPatched) continue;

        (function(target, original) {
          var dispatch = function(command) { return original.call(target, command); };
          var wrapped = function(command) {
            try {
              var custom = (command && command.customAction) ||
                (command && command.signalAction && command.signalAction.customAction);

              if (window.AdlessTubePlugins &&
                  window.AdlessTubePlugins.dispatchCommand(command, dispatch)) return true;

              if (custom) {
                if (custom.action === MH_ACTION) {
                  mhOpenAddonPopup(dispatch);
                  return true;
                }
                if (custom.action === MH_VOLUME_CONTROL_BUTTON_ACTION) {
                  return mhHandleVolumeControlCommand();
                }
                if (custom.action === MH_TOGGLE_ADBLOCK) return mhToggleAdBlock(dispatch);
                if (custom.action === MH_TOGGLE_SPONSORBLOCK) return mhToggleSponsorBlock(dispatch);
                if (custom.action === MH_TOGGLE_VOLUME_CONTROL) return mhToggleVolumeControl(dispatch);
                if (custom.action === MH_TOGGLE_END_CARDS) return mhToggleEndCards(dispatch);
                if (custom.action === MH_TOGGLE_UP_NEXT) return mhToggleUpNext(dispatch);
                if (custom.action === MH_TOGGLE_HIDE_VOLUME_BUTTON) return mhToggleHideVolumeButton(dispatch);
                if (custom.action === MH_OPEN_UI_ELEMENTS) {
                  mhOpenUIElements(dispatch);
                  return true;
                }
                if (custom.action === MH_OPEN_SB_SETTINGS) {
                  mhOpenNative(dispatch);
                  return true;
                }
                if (custom.action === MH_OPEN_UPDATE_CENTER) {
                  mhOpenUpdateCenter(dispatch);
                  return true;
                }
                if (custom.action === MH_CHECK_UPDATES) {
                  mhManualCheckForUpdates();
                  return true;
                }
                if (custom.action === MH_TOGGLE_STARTUP_UPDATE_CHECK) return mhToggleStartupUpdateCheck(dispatch);
                if (custom.action === MH_TOGGLE) return mhToggleCategory(dispatch, custom.parameters && custom.parameters[0]);
                if (custom.action === MH_OPEN_MIN_DURATION) return mhOpenMinDuration(dispatch);
                if (custom.action === MH_SELECT_MIN_DURATION) return mhSelectMinDuration(dispatch, custom.parameters && custom.parameters[0]);
                if (custom.action === MH_OPEN_CATEGORIES) return mhOpenCategories(dispatch);
                if (custom.action === MH_OPEN_OTHER_CATEGORIES) return mhOpenOtherCategories(dispatch);
                if (custom.action === MH_OPEN_BUTTON_STYLE) return mhOpenButtonStyle(dispatch);
                if (custom.action === MH_SELECT_BUTTON_STYLE) return mhSelectButtonStyle(dispatch, custom.parameters && custom.parameters[0]);
                if (custom.action === MH_MODE) return mhOpenSkipMode(dispatch);
                if (custom.action === MH_SELECT_MODE) return mhSelectSkipMode(dispatch, custom.parameters && custom.parameters[0]);
              }

              mhPatchPopup(command);
            } catch(error) {}
            return original.apply(this, arguments);
          };

          wrapped.__mhSbPatched = true;
          target.resolveCommand = wrapped;
        })(instance, instance.resolveCommand);

        didPatch = true;
      }
      return didPatch;
    }

    // Native controller entry points. These invoke Cobalt commands directly,
    // without synthesizing keyboard events.
    function mhFindCommandResolver() {
      var table = window._yttv;
      if (!table) return null;
      for (var key in table) {
        var instance = table[key] && table[key].instance;
        if (instance && typeof instance.resolveCommand === 'function') return instance;
      }
      return null;
    }

    window.__mhOpenAdlessTubeMenu = function() {
      var instance = mhFindCommandResolver();
      if (!instance) return false;
      try {
        instance.resolveCommand({signalAction:{customAction:{action:MH_ACTION,parameters:[]}}});
        return true;
      } catch (e) { return false; }
    };

    window.__mhOpenPlaybackSpeedMenu = function() {
      var instance = mhFindCommandResolver();
      if (!instance) return false;
      try {
        instance.resolveCommand({openClientOverlayAction:{type:'CLIENT_OVERLAY_TYPE_VIDEO_PLAYBACK_SPEED'}});
        return true;
      } catch (e) { return false; }
    };

    window.__mhSetNormalPlaybackSpeed = function() {
      var instance = mhFindCommandResolver();
      if (!instance) return false;
      try {
        // Playback speed back to normal.
        instance.resolveCommand({commandExecutorCommand:{commands:[
          {signalAction:{signal:'POPUP_BACK'}},
          {setClientSettingEndpoint:{settingDatas:[
            {clientSettingEnum:{item:'PLAYBACK_SPEED'},intValue:'1'}
          ]}}
        ]}});
        return true;
      } catch (e) { return false; }
    };

    var mhPatchAttempts = 0;
    var mhPatchTimer = setInterval(function() {
      mhPatchAttempts++;
      if (mhInstallCommandHook() || mhPatchAttempts >= 80) clearInterval(mhPatchTimer);
    }, 250);
    mhInstallCommandHook();
    window.addEventListener('yt-navigate-finish', mhInstallCommandHook, false);
  })();

