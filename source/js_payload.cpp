#include "util.h"
#include "version.h"
#include "js_payloads.h"

#include <string>
#include <cstdio>
#include <sys/stat.h>

extern "C" void mh_log(const char* fmt, ...);

#define MH_LOG(fmt, ...) mh_log("[minihook] " fmt "\n", ##__VA_ARGS__)

namespace {
    const char* const kPluginDirectory = "/data/ytadsponsorblock/plugins";
    const size_t kMaxPluginFileSize = 256 * 1024;
    const size_t kMaxTotalPluginSize = 1024 * 1024;

    std::string g_js_payload;
    bool g_js_payload_loaded = false;

    bool replace_required_marker(const char* marker, const char* replacement,
                                 const char* description) {
        const std::string key(marker);
        const size_t pos = g_js_payload.find(key);
        if (pos == std::string::npos) {
            MH_LOG("Could not find %s marker in JavaScript source", description);
            return false;
        }
        g_js_payload.replace(pos, key.size(), replacement);
        return true;
    }

    bool read_plugin_file(const char* path, std::string& output) {
        output.clear();

        FILE* file = std::fopen(path, "rb");
        if (!file) {
            return false;
        }

        if (std::fseek(file, 0, SEEK_END) != 0) {
            std::fclose(file);
            return false;
        }

        const long file_size = std::ftell(file);
        if (file_size < 0 || static_cast<size_t>(file_size) > kMaxPluginFileSize) {
            std::fclose(file);
            return false;
        }

        if (std::fseek(file, 0, SEEK_SET) != 0) {
            std::fclose(file);
            return false;
        }

        output.resize(static_cast<size_t>(file_size));
        if (file_size > 0) {
            const size_t bytes_read = std::fread(&output[0], 1,
                                                static_cast<size_t>(file_size), file);
            if (bytes_read != static_cast<size_t>(file_size) || std::ferror(file)) {
                output.clear();
                std::fclose(file);
                return false;
            }
        }

        std::fclose(file);
        return true;
    }

    void inject_runtime_plugins() {
        // Create directory if it does not exist. No directory
        // enumeration is used: only these five preconfigured filenames load.
        mkdir("/data/ytadsponsorblock", 0777);
        mkdir(kPluginDirectory, 0777);

        size_t total_plugin_bytes = 0;
        for (unsigned int slot = 1; slot <= 5; ++slot) {
            char path[128];
            char marker[32];
            char description[32];

            std::snprintf(path, sizeof(path), "%s/plugin_%u.js", kPluginDirectory, slot);
            std::snprintf(marker, sizeof(marker), "__MH_PLUGIN_%u__", slot);
            std::snprintf(description, sizeof(description), "plugin_%u.js", slot);

            std::string plugin_source;
            if (!read_plugin_file(path, plugin_source)) {
                MH_LOG("Plugin slot %u not loaded (missing, unreadable, or larger than %zu bytes)",
                       slot, kMaxPluginFileSize);
                if (!replace_required_marker(marker, "", description)) {
                    // A missing marker means the main JS payload is incompatible.
                    continue;
                }
                continue;
            }

            if (plugin_source.empty()) {
                MH_LOG("Plugin slot %u is empty", slot);
                replace_required_marker(marker, "", description);
                continue;
            }

            if (total_plugin_bytes + plugin_source.size() > kMaxTotalPluginSize) {
                MH_LOG("Plugin slot %u skipped: total plugin size limit (%zu bytes) reached",
                       slot, kMaxTotalPluginSize);
                replace_required_marker(marker, "", description);
                continue;
            }
            total_plugin_bytes += plugin_source.size();

            // Isolate each plugin's local declarations and runtime exceptions.
            // A syntax error in a plugin can still invalidate the whole combined
            // JavaScript payload, so use syntactically valid JS in each slot.
            std::string wrapped_plugin;
            wrapped_plugin += "try { (function(){\n";
            wrapped_plugin += plugin_source;
            wrapped_plugin += "\n}).call(window); } catch (e) { ";
            wrapped_plugin += "try { if (window.console && window.console.error) ";
            wrapped_plugin += "window.console.error('[AdlessTube] ";
            wrapped_plugin += description;
            wrapped_plugin += " failed:', e); } catch (ignore) {} }";

            if (replace_required_marker(marker, wrapped_plugin.c_str(), description)) {
                MH_LOG("Loaded runtime plugin %s (%zu bytes)", description, plugin_source.size());
            }
        }

        MH_LOG("Runtime plugins loaded: %zu bytes total", total_plugin_bytes);
    }
}

bool ensure_js_payload_loaded() {
    if (g_js_payload_loaded) {
        return true;
    }

    // Main AdlessTube modules are embedded in the PRX. User plugin slots are
    // read from the PS4 filesystem at startup.
    g_js_payload.assign(kUtilJs, sizeof(kUtilJs) - 1);

    if (!replace_required_marker("__MH_IMAGES_MODULE__", kImagesJs, "images") ||
        !replace_required_marker("__MH_UI_ELEMENTS_MODULE__", kUIElementsJs, "ui-elements") ||
        !replace_required_marker("__MH_ADBLOCK_MODULE__", kAdblockJs, "AdBlock") ||
        !replace_required_marker("__MH_UPDATE_MANAGER_MODULE__", kUpdateManagerJs, "update-manager") ||
        !replace_required_marker("__MH_SPONSORBLOCK_MODULE__", kSponsorBlockJs, "SponsorBlock") ||
        !replace_required_marker("__MH_LEGACY_MENU_MODULE__", kLegacyMenuJs, "legacy-menu") ||
        !replace_required_marker("__MH_CONTROLLER_LEGEND_MODULE__", kControllerLegendJs, "controller-legend") ||
        !replace_required_marker("__MH_SCREEN_DIMMER_MODULE__", kScreenDimmerJs, "screen-dimmer") ||
        !replace_required_marker("__MH_CONTROLLER_INPUT_MODULE__", kControllerInputJs, "controller-input") ||
        !replace_required_marker("__MH_COBALT_INTEGRATION_MODULE__", kCobaltIntegrationJs, "cobalt-integration") ||
        !replace_required_marker("__MH_VOLUME_CONTROL_MODULE__", kVolumeControlJs, "volume-control") ||
        !replace_required_marker("__MH_VERSION_STRING__", PS4_YT_ADSPONSORBLOCK_VERSION, "version")) {
        return false;
    }

    inject_runtime_plugins();

    // Load the category list and skip mode through util.cpp's config bridge.
    std::string skip_mode = "auto";
    std::string categories_js;
    get_sponsorblock_js_config(categories_js, skip_mode);

    const std::string default_js_list = "['__MH_SPONSORBLOCK_CATEGORIES__']";
    const size_t list_pos = g_js_payload.find(default_js_list);
    if (list_pos != std::string::npos) {
        g_js_payload.replace(list_pos, default_js_list.size(), categories_js);
        MH_LOG("Injected SponsorBlock category array into JavaScript source");
    } else {
        MH_LOG("Could not find category marker in JavaScript source; SponsorBlock categories remain empty");
    }

    if (!replace_required_marker("__MH_SPONSORBLOCK_SKIP_MODE__", skip_mode.c_str(), "skip-mode")) {
        return false;
    }

    g_js_payload_loaded = true;
    MH_LOG("[execute.inject] loaded JavaScript payloads (%zu bytes)", g_js_payload.size());
    return true;
}

const std::string& get_js_payload() {
    return g_js_payload;
}

void reset_js_payload_state() {
    g_js_payload.clear();
    g_js_payload_loaded = false;
}
