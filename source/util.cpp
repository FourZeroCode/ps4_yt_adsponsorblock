#include "util.h"
#include <cctype>
#include <cstdlib>
#include "patch.h"
#include "version.h"

#include <algorithm>
#include <array>
#include <cstring>
#include <string>
#include <vector>
#include <orbis/libkernel.h>


extern "C" void mh_log(const char* fmt, ...);

#define MH_LOG(fmt, ...) mh_log("[minihook] " fmt "\n", ##__VA_ARGS__)

namespace {

    bool looks_printable_text(const uint8_t* data, size_t len, double min_ratio) {
        if (!data || len == 0) return false;
        size_t printable = 0;
        for (size_t i = 0; i < len; ++i) {
            uint8_t c = data[i];
            if ((c >= 0x20 && c < 0x7F) || c == '\t' || c == '\r' || c == '\n') {
                ++printable;
            }
        }
        return static_cast<double>(printable) / static_cast<double>(len) >= min_ratio;
    }

    std::vector<uint8_t> read_remote_buffer(uint64_t addr, size_t length) {
        std::vector<uint8_t> out(length, 0);
        if (!addr || length == 0 || !is_canonical_address(addr)) {
            return out;
        }
        sys_proc_ro(addr, out.data(), out.size());
        return out;
    }

    bool read_remote_ascii(uint64_t addr, size_t max_bytes, std::string& out) {
        if (!addr || !is_canonical_address(addr) || max_bytes == 0) {
            return false;
        }
        size_t fetch = std::min<size_t>(max_bytes, 2048);
        std::vector<char> buffer(fetch + 1, 0);
        sys_proc_ro(addr, buffer.data(), fetch);
        buffer[fetch] = '\0';

        size_t actual = strnlen(buffer.data(), fetch);
        if (!looks_printable_text(reinterpret_cast<const uint8_t*>(buffer.data()), actual, 0.55)) {
            return false;
        }
        out.assign(buffer.data(), actual);
        return true;
    }


    // Create the user's initial config only when no config.json exists.
    // Existing files are never opened for writing or modified.
    bool ensure_default_config_file() {
        const char* path = "/data/youtube/config.json";
        int existing_fd = sceKernelOpen(path, 0, 0);
        if (existing_fd >= 0) {
            sceKernelClose(existing_fd);
            return true;
        }

        static const char kDefaultConfig[] = R"json({
  "categories": [
    "sponsor",
    "intro",
    "outro",
    "selfpromo",
    "interaction",
    "music_offtopic",
    "preview",
    "filler",
    "hook"
  ],
  "skipMode": "confirm",
  "skipButtonStyle": "style3",
  "minSegmentDuration": 0.000000,
  "checkUpdatesOnStartup": true,
  "adBlockEnabled": true,
  "sponsorBlockEnabled": true,
  "volumeControlEnabled": true,
  "endCardsEnabled": false,
  "upNextEnabled": false,
  "hideVolumeButton": false
}
)json";

        int fd = sceKernelOpen(path, 0x601, 0666); // O_WRONLY | O_CREAT | O_TRUNC
        if (fd < 0) {
            MH_LOG("Could not create default config.json (%d)", fd);
            return false;
        }

        const size_t length = sizeof(kDefaultConfig) - 1;
        const size_t written = sceKernelWrite(fd, kDefaultConfig, length);
        sceKernelClose(fd);
        if (written != length) {
            MH_LOG("Default config.json write incomplete (%zu/%zu)", written, length);
            return false;
        }

        MH_LOG("Created default config.json (%zu bytes)", length);
        return true;
    }

    // Fallback categories used when config.json cannot be read or is invalid.
    // Keep this empty to leave SponsorBlock disabled until categories are enabled
    // in config.json. To add built-in fallback categories, uncomment IDs below and
	// delete or add more entries as needed.
    const std::vector<std::string> kDefaultCategories = {
        // "sponsor", "intro", "outro", "music_offtopic"
    };
    std::vector<std::string> load_categories(std::string* out_skip_mode, bool* out_valid = nullptr) {
        ensure_default_config_file();
        if (out_skip_mode) *out_skip_mode = "auto";
        if (out_valid) *out_valid = false;
        const char* path = "/data/youtube/config.json";
        int fd = sceKernelOpen(path, 0, 0);
        if (fd < 0) {
            MH_LOG("config.json open failed (%d); using empty fallback categories", fd);
            return kDefaultCategories;
        }

        // config.json skipMode and categories, read until EOF.
        std::string content;
        content.reserve(1024);
        char chunk[512];
        bool read_error = false;
        for (;;) {
            size_t n = sceKernelRead(fd, chunk, sizeof(chunk));
            if (n == 0) break; // EOF
            if (n > sizeof(chunk)) {
                read_error = true;
                MH_LOG("config.json read returned invalid size %zu", n);
                break;
            }
            if (content.size() + n > 16384) {
                read_error = true;
                MH_LOG("config.json exceeds 16384 bytes");
                break;
            }
            content.append(chunk, n);
        }
        sceKernelClose(fd);

        if (read_error || content.empty()) {
            MH_LOG("config.json read failed/empty (%zu bytes); using empty fallback categories", content.size());
            return kDefaultCategories;
        }
        MH_LOG("config.json read %zu bytes", content.size());

        // Require a recognizable categories array before accepting a live reload.
        const size_t categories_key = content.find("\"categories\"");
        if (categories_key == std::string::npos) {
            MH_LOG("config.json has no categories key; retaining active settings");
            return kDefaultCategories;
        }
        const size_t categories_open = content.find('[', categories_key);
        const size_t categories_close = categories_open == std::string::npos ? std::string::npos : content.find(']', categories_open + 1);
        if (categories_open == std::string::npos || categories_close == std::string::npos) {
            MH_LOG("config.json categories array is incomplete; retaining active settings");
            return kDefaultCategories;
        }
        const std::string categories_content = content.substr(categories_open + 1, categories_close - categories_open - 1);
        if (out_valid) *out_valid = true;

        // The PS4 config is read as raw bytes until EOF;
        if (content.size() >= 3 &&
            static_cast<unsigned char>(content[0]) == 0xEF &&
            static_cast<unsigned char>(content[1]) == 0xBB &&
            static_cast<unsigned char>(content[2]) == 0xBF) {
            content.erase(0, 3);
        }

        // Read skipMode from the config file. Unknown/missing values
        // deliberately default to automatic skipping for backwards compatibility.
        if (out_skip_mode) {
            const size_t key_pos = content.find("\"skipMode\"");
            if (key_pos != std::string::npos) {
                const size_t colon = content.find(':', key_pos + 10);
                if (colon != std::string::npos) {
                    const size_t value_quote = content.find('"', colon + 1);
                    if (value_quote != std::string::npos) {
                        const size_t value_end = content.find('"', value_quote + 1);
                        if (value_end != std::string::npos) {
                            const std::string value = content.substr(value_quote + 1, value_end - value_quote - 1);
                            if (value == "confirm" || value == "silent") *out_skip_mode = value;
                            else *out_skip_mode = "auto";
                        }
                    }
                }
            }
            MH_LOG("SponsorBlock skipMode: %s", out_skip_mode->c_str());
        }

        // Match every supported SponsorBlock category ID, including the three
        // exposed in the separate native "Other categories" submenu. Menu grouping
        // must never remove categories from config loading or segment filtering.
        // Iterating this unique list also prevents duplicate JS array entries.
        const char* known[] = {
          "sponsor", "intro", "outro", "selfpromo", "interaction",
          "music_offtopic", "preview", "filler", "exclusive_access",
          "poi_highlight", "chapter", "hook"
        };

        std::vector<std::string> categories;
        for (const char* candidate : known) {
            const std::string quoted_id = std::string("\"") + candidate + "\"";
            if (categories_content.find(quoted_id) != std::string::npos) {
                categories.push_back(candidate);
            }
        }

        if (categories.empty()) {
            MH_LOG("config.json contains no enabled recognized SponsorBlock categories");
            return categories;
        }

        MH_LOG("Found %zu recognized category IDs in config.json", categories.size());
        return categories;
    }

    std::string categories_to_js_array(const std::vector<std::string>& categories) {
        std::string result = "[";
        for (size_t i = 0; i < categories.size(); ++i) {
            if (i != 0) result += ", ";
            // Category parser only permits lowercase letters, digits, and underscores.
            result += "'" + categories[i] + "'";
        }
        result += "]";
        return result;
    }


}  // namespace

// Supplies the embedded JavaScript with the configured SponsorBlock category list
// and skip mode without exposing util.cpp's internal config parser.
bool get_sponsorblock_js_config(std::string& categories_js, std::string& skip_mode) {
    skip_mode = "auto";
    std::vector<std::string> categories = load_categories(&skip_mode);
    if (categories.empty()) {
        MH_LOG("No SponsorBlock categories enabled; using the empty fallback list");
        categories = kDefaultCategories;
    }
    MH_LOG("Active SponsorBlock categories (%zu): %s",
        categories.size(), categories_to_js_array(categories).c_str());
    categories_js = categories_to_js_array(categories);
    return true;
}

bool get_sponsorblock_config_json(char* out, size_t out_size) {
    if (!out || out_size == 0) return false;
    std::string skip_mode = "auto";
    bool valid = false;
    const std::vector<std::string> categories = load_categories(&skip_mode, &valid);
    if (!valid) return false;

    // Emit standard JSON strings for the JavaScript configuration bridge.
    std::string json = "{\"categories\":[";
    for (size_t i = 0; i < categories.size(); ++i) {
        if (i) json += ",";
        json += "\"" + categories[i] + "\"";
    }
    bool check_updates_on_startup = true;
    bool ad_block_enabled = true;
    bool sponsor_block_enabled = true;
    bool volume_control_enabled = true;
    bool end_cards_enabled = true;
    bool up_next_enabled = true;
    bool hide_volume_button = false;
    std::string skip_button_style = "style1";
    double min_segment_duration = 0.0;
    const char* config_path = "/data/youtube/config.json";
    int config_fd = sceKernelOpen(config_path, 0, 0);
    if (config_fd >= 0) {
        std::string config_content;
        char config_chunk[512];
        for (;;) {
            size_t n = sceKernelRead(config_fd, config_chunk, sizeof(config_chunk));
            if (n == 0 || n > sizeof(config_chunk) || config_content.size() + n > 16384) break;
            config_content.append(config_chunk, n);
        }
        sceKernelClose(config_fd);
        const size_t setting_key = config_content.find("\"checkUpdatesOnStartup\"");
        if (setting_key != std::string::npos) {
            const size_t colon = config_content.find(':', setting_key);
            if (colon != std::string::npos) {
                const size_t value = config_content.find_first_not_of(" \t\r\n", colon + 1);
                if (value != std::string::npos && config_content.compare(value, 5, "false") == 0)
                    check_updates_on_startup = false;
            }
        }
        const size_t ad_block_key = config_content.find("\"adBlockEnabled\"");
        if (ad_block_key != std::string::npos) {
            const size_t colon = config_content.find(':', ad_block_key);
            if (colon != std::string::npos) {
                const size_t value = config_content.find_first_not_of(" \t\r\n", colon + 1);
                if (value != std::string::npos && config_content.compare(value, 5, "false") == 0)
                    ad_block_enabled = false;
            }
        }
        const size_t sponsor_block_key = config_content.find("\"sponsorBlockEnabled\"");
        if (sponsor_block_key != std::string::npos) {
            const size_t colon = config_content.find(':', sponsor_block_key);
            if (colon != std::string::npos) {
                const size_t value = config_content.find_first_not_of(" \t\r\n", colon + 1);
                if (value != std::string::npos && config_content.compare(value, 5, "false") == 0)
                    sponsor_block_enabled = false;
            }
        }
        const size_t volume_control_key = config_content.find("\"volumeControlEnabled\"");
        if (volume_control_key != std::string::npos) {
            const size_t colon = config_content.find(':', volume_control_key);
            if (colon != std::string::npos) {
                const size_t value = config_content.find_first_not_of(" \t\r\n", colon + 1);
                if (value != std::string::npos && config_content.compare(value, 5, "false") == 0)
                    volume_control_enabled = false;
            }
        }
        const size_t end_cards_key = config_content.find("\"endCardsEnabled\"");
        if (end_cards_key != std::string::npos) {
            const size_t colon = config_content.find(':', end_cards_key);
            if (colon != std::string::npos) {
                const size_t value = config_content.find_first_not_of(" \t\r\n", colon + 1);
                if (value != std::string::npos && config_content.compare(value, 5, "false") == 0)
                    end_cards_enabled = false;
            }
        }
        const size_t up_next_key = config_content.find("\"upNextEnabled\"");
        if (up_next_key != std::string::npos) {
            const size_t colon = config_content.find(':', up_next_key);
            if (colon != std::string::npos) {
                const size_t value = config_content.find_first_not_of(" \t\r\n", colon + 1);
                if (value != std::string::npos && config_content.compare(value, 5, "false") == 0)
                    up_next_enabled = false;
            }
        }
        const size_t hide_volume_button_key = config_content.find("\"hideVolumeButton\"");
        if (hide_volume_button_key != std::string::npos) {
            const size_t colon = config_content.find(':', hide_volume_button_key);
            if (colon != std::string::npos) {
                const size_t value = config_content.find_first_not_of(" \t\r\n", colon + 1);
                if (value != std::string::npos && config_content.compare(value, 4, "true") == 0)
                    hide_volume_button = true;
            }
        }
        const size_t style_key = config_content.find("\"skipButtonStyle\"");
        if (style_key != std::string::npos) {
            const size_t colon = config_content.find(':', style_key);
            const size_t value_quote = colon == std::string::npos ? std::string::npos : config_content.find('"', colon + 1);
            const size_t value_end = value_quote == std::string::npos ? std::string::npos : config_content.find('"', value_quote + 1);
            if (value_quote != std::string::npos && value_end != std::string::npos) {
                const std::string value = config_content.substr(value_quote + 1, value_end - value_quote - 1);
                if (value == "style1" || value == "style2" || value == "style3") skip_button_style = value;
            }
        }
        const size_t min_duration_key = config_content.find("\"minSegmentDuration\"");
        if (min_duration_key != std::string::npos) {
            const size_t colon = config_content.find(':', min_duration_key);
            if (colon != std::string::npos) {
                const size_t value = config_content.find_first_not_of(" \t\r\n", colon + 1);
                if (value != std::string::npos) {
                    char* end_ptr = nullptr;
                    const double parsed = std::strtod(config_content.c_str() + value, &end_ptr);
                    if (end_ptr != config_content.c_str() + value && parsed >= 0.0 && parsed <= 3600.0)
                        min_segment_duration = parsed;
                }
            }
        }
    }
    json += "],\"skipMode\":\"" + skip_mode + "\",\"skipButtonStyle\":\"" + skip_button_style + "\",\"minSegmentDuration\":" + std::to_string(min_segment_duration) + ",\"checkUpdatesOnStartup\":" + (check_updates_on_startup ? "true" : "false") + ",\"adBlockEnabled\":" + (ad_block_enabled ? "true" : "false") + ",\"sponsorBlockEnabled\":" + (sponsor_block_enabled ? "true" : "false") + ",\"volumeControlEnabled\":" + (volume_control_enabled ? "true" : "false") + ",\"endCardsEnabled\":" + (end_cards_enabled ? "true" : "false") + ",\"upNextEnabled\":" + (up_next_enabled ? "true" : "false") + ",\"hideVolumeButton\":" + (hide_volume_button ? "true" : "false") + "}";
    if (json.size() + 1 > out_size) return false;
    memcpy(out, json.c_str(), json.size() + 1);
    return true;
}

bool is_update_check_on_startup_enabled(void) {
    const char* path = "/data/youtube/config.json";
    int fd = sceKernelOpen(path, 0, 0);
    if (fd < 0) return true; // Enabled by default for existing installations.
    std::string content;
    char chunk[512];
    for (;;) {
        size_t n = sceKernelRead(fd, chunk, sizeof(chunk));
        if (n == 0 || n > sizeof(chunk) || content.size() + n > 16384) break;
        content.append(chunk, n);
    }
    sceKernelClose(fd);
    const size_t key = content.find("\"checkUpdatesOnStartup\"");
    if (key == std::string::npos) return true;
    const size_t colon = content.find(':', key);
    if (colon == std::string::npos) return true;
    const size_t value = content.find_first_not_of(" \t\r\n", colon + 1);
    if (value == std::string::npos) return true;
    return content.compare(value, 5, "false") != 0;
}

bool save_sponsorblock_config_json(const char* json, size_t length) {
    if (!json || length == 0 || length > 2048) return false;
    std::string content(json, length);
    if (content.find("\"categories\"") == std::string::npos) return false;
    if (content.find("\"skipMode\":\"auto\"") == std::string::npos &&
        content.find("\"skipMode\":\"confirm\"") == std::string::npos &&
        content.find("\"skipMode\":\"silent\"") == std::string::npos) return false;
    const char* known[] = {"sponsor", "intro", "outro", "selfpromo", "interaction", "music_offtopic", "preview", "filler", "exclusive_access", "poi_highlight", "chapter", "hook"};
    // Validate that every category token in the array belongs to the supported set.
    size_t key = content.find("\"categories\"");
    size_t open = content.find('[', key), close = content.find(']', open == std::string::npos ? key : open + 1);
    if (open == std::string::npos || close == std::string::npos) return false;
    std::string arr = content.substr(open + 1, close - open - 1);
    std::vector<std::string> categories;
    for (size_t i = 0; i < arr.size();) {
        while (i < arr.size() && (std::isspace(static_cast<unsigned char>(arr[i])) || arr[i] == ',')) ++i;
        if (i == arr.size()) break;
        if (arr[i] != '"') return false;
        size_t end = arr.find('"', i + 1);
        if (end == std::string::npos) return false;
        std::string id = arr.substr(i + 1, end - i - 1);
        bool valid = false;
        for (const char* candidate : known) if (id == candidate) valid = true;
        if (!valid) return false;
        categories.push_back(id);
        i = end + 1;
        while (i < arr.size() && std::isspace(static_cast<unsigned char>(arr[i]))) ++i;
        if (i < arr.size() && arr[i] != ',') return false;
    }

    // Keep config.json human-readable: write one category per line.
    std::string skip_mode = content.find("\"skipMode\":\"silent\"") != std::string::npos ? "silent" :
                            content.find("\"skipMode\":\"confirm\"") != std::string::npos ? "confirm" : "auto";
    std::string skip_button_style = "style1";
    auto read_button_style = [](const std::string& source) {
        const size_t style_key = source.find("\"skipButtonStyle\"");
        if (style_key == std::string::npos) return std::string();
        const size_t colon = source.find(':', style_key);
        const size_t value_quote = colon == std::string::npos ? std::string::npos : source.find('"', colon + 1);
        const size_t value_end = value_quote == std::string::npos ? std::string::npos : source.find('"', value_quote + 1);
        if (value_quote == std::string::npos || value_end == std::string::npos) return std::string();
        std::string value = source.substr(value_quote + 1, value_end - value_quote - 1);
        return (value == "style1" || value == "style2" || value == "style3") ? value : std::string();
    };
    std::string formatted = "{\n  \"categories\": [";
    if (!categories.empty()) formatted += "\n";
    for (size_t i = 0; i < categories.size(); ++i) {
        formatted += "    \"" + categories[i] + "\"";
        if (i + 1 < categories.size()) formatted += ",";
        formatted += "\n";
    }
    bool check_updates_on_startup = true;
    bool ad_block_enabled = true;
    bool sponsor_block_enabled = true;
    bool volume_control_enabled = true;
    bool end_cards_enabled = true;
    bool up_next_enabled = true;
    bool hide_volume_button = false;
    auto read_boolean_setting = [](const std::string& source, const char* name, bool default_value) {
        const std::string key = std::string("\"") + name + "\"";
        const size_t setting_key = source.find(key);
        if (setting_key == std::string::npos) return default_value;
        const size_t colon = source.find(':', setting_key + key.size());
        if (colon == std::string::npos) return default_value;
        const size_t value = source.find_first_not_of(" \t\r\n", colon + 1);
        if (value == std::string::npos) return default_value;
        return source.compare(value, 5, "false") != 0;
    };
    std::string existing_content;
    if (content.find("\"checkUpdatesOnStartup\"") == std::string::npos ||
        content.find("\"adBlockEnabled\"") == std::string::npos ||
        content.find("\"sponsorBlockEnabled\"") == std::string::npos ||
        content.find("\"volumeControlEnabled\"") == std::string::npos ||
        content.find("\"endCardsEnabled\"") == std::string::npos ||
        content.find("\"upNextEnabled\"") == std::string::npos ||
        content.find("\"hideVolumeButton\"") == std::string::npos ||
        content.find("\"skipButtonStyle\"") == std::string::npos ||
        content.find("\"minSegmentDuration\"") == std::string::npos) {
        const char* existing_path = "/data/youtube/config.json";
        int existing_fd = sceKernelOpen(existing_path, 0, 0);
        if (existing_fd >= 0) {
            char existing_chunk[512];
            for (;;) {
                size_t n = sceKernelRead(existing_fd, existing_chunk, sizeof(existing_chunk));
                if (n == 0 || n > sizeof(existing_chunk) || existing_content.size() + n > 16384) break;
                existing_content.append(existing_chunk, n);
            }
            sceKernelClose(existing_fd);
        }
    }
    skip_button_style = read_button_style(content);
    if (skip_button_style.empty()) skip_button_style = read_button_style(existing_content);
    if (skip_button_style.empty()) skip_button_style = "style1";
    auto read_min_segment_duration = [](const std::string& source, double default_value) {
        const size_t setting_key = source.find("\"minSegmentDuration\"");
        if (setting_key == std::string::npos) return default_value;
        const size_t colon = source.find(':', setting_key);
        if (colon == std::string::npos) return default_value;
        const size_t value = source.find_first_not_of(" \t\r\n", colon + 1);
        if (value == std::string::npos) return default_value;
        char* end_ptr = nullptr;
        const double parsed = std::strtod(source.c_str() + value, &end_ptr);
        if (end_ptr == source.c_str() + value || parsed < 0.0 || parsed > 3600.0) return default_value;
        return parsed;
    };
    const double min_segment_duration = read_min_segment_duration(
        content, read_min_segment_duration(existing_content, 0.0));
    check_updates_on_startup = read_boolean_setting(
        content, "checkUpdatesOnStartup",
        read_boolean_setting(existing_content, "checkUpdatesOnStartup", true));
    ad_block_enabled = read_boolean_setting(
        content, "adBlockEnabled",
        read_boolean_setting(existing_content, "adBlockEnabled", true));
    sponsor_block_enabled = read_boolean_setting(
        content, "sponsorBlockEnabled",
        read_boolean_setting(existing_content, "sponsorBlockEnabled", true));
    volume_control_enabled = read_boolean_setting(
        content, "volumeControlEnabled",
        read_boolean_setting(existing_content, "volumeControlEnabled", true));
    end_cards_enabled = read_boolean_setting(
        content, "endCardsEnabled",
        read_boolean_setting(existing_content, "endCardsEnabled", true));
    up_next_enabled = read_boolean_setting(
        content, "upNextEnabled",
        read_boolean_setting(existing_content, "upNextEnabled", true));
    hide_volume_button = read_boolean_setting(
        content, "hideVolumeButton",
        read_boolean_setting(existing_content, "hideVolumeButton", false));
    formatted += "  ],\n  \"skipMode\": \"" + skip_mode +
                 "\",\n  \"skipButtonStyle\": \"" + skip_button_style +
                 "\",\n  \"minSegmentDuration\": " + std::to_string(min_segment_duration) +
                 ",\n  \"checkUpdatesOnStartup\": " + (check_updates_on_startup ? "true" : "false") +
                 ",\n  \"adBlockEnabled\": " + (ad_block_enabled ? "true" : "false") +
                 ",\n  \"sponsorBlockEnabled\": " + (sponsor_block_enabled ? "true" : "false") +
                 ",\n  \"volumeControlEnabled\": " + (volume_control_enabled ? "true" : "false") +
                 ",\n  \"endCardsEnabled\": " + (end_cards_enabled ? "true" : "false") +
                 ",\n  \"upNextEnabled\": " + (up_next_enabled ? "true" : "false") +
                 ",\n  \"hideVolumeButton\": " + (hide_volume_button ? "true" : "false") + "\n}\n";

    const char* path = "/data/youtube/config.json";
    int fd = sceKernelOpen(path, 0x601, 0666); // O_WRONLY | O_CREAT | O_TRUNC
    if (fd < 0) return false;
    size_t written = sceKernelWrite(fd, formatted.data(), formatted.size());
    sceKernelClose(fd);
    if (written != formatted.size()) return false;
    MH_LOG("Saved SponsorBlock config.json (%zu bytes)", formatted.size());
    return true;
}

bool is_canonical_address(uint64_t addr) {
    return (addr & 0xFFFF800000000000ull) == 0;
}

void log_preview_bounded(const uint8_t* b, size_t n, size_t max_chars) {
    size_t take = n < max_chars ? n : max_chars;
    char buf[256 + 1];
    if (take > 256) take = 256;
    for (size_t i = 0; i < take; ++i) {
        uint8_t c = b[i];
        buf[i] = (c >= 0x20 && c < 0x7F) ? (char)c : '.';
    }
    buf[take] = 0;
    MH_LOG("[execute.preview 0..%zu] %s", take, buf);
}

void clear_script_cache() {
    // Empty stub - kept for API compatibility
}

void clear_context_tracking() {
    // Empty stub - kept for API compatibility
}

static uint32_t pattern_to_byte(const char* pattern, uint8_t* bytes) {
    uint32_t count = 0;
    const char* start = pattern;
    const char* end = pattern + strlen(pattern);

    for (const char* current = start; current < end; ++current) {
        if (*current == '?') {
            ++current;
            if (*current == '?') {
                ++current;
            }
            bytes[count++] = 0xff;
        }
        else {
            bytes[count++] = strtoul(current, (char**)&current, 16);
        }
    }
    return count;
}

uint8_t* pattern_scan(uint64_t module_base, uint32_t module_size, const char* signature) {
    if (!module_base || !module_size) {
        return nullptr;
    }

    constexpr uint32_t MAX_PATTERN_LENGTH = 256;
    uint8_t patternBytes[MAX_PATTERN_LENGTH] = { 0 };
    int32_t patternLength = pattern_to_byte(signature, patternBytes);

    if (!patternLength || patternLength >= MAX_PATTERN_LENGTH) {
        MH_LOG("Pattern length too large or invalid! %d", patternLength);
        return nullptr;
    }

    mh_log("[pattern_scan] Scanning module base=0x%lx size=0x%x pattern_len=%d\n",
        module_base, module_size, patternLength);
    mh_log("[pattern_scan] First 16 pattern bytes: %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x\n",
        patternBytes[0], patternBytes[1], patternBytes[2], patternBytes[3],
        patternBytes[4], patternBytes[5], patternBytes[6], patternBytes[7],
        patternBytes[8], patternBytes[9], patternBytes[10], patternBytes[11],
        patternBytes[12], patternBytes[13], patternBytes[14], patternBytes[15]);

    uint8_t* scanBytes = (uint8_t*)module_base;

    for (uint64_t i = 0; i < module_size; ++i) {
        bool found = true;
        for (int32_t j = 0; j < patternLength; ++j) {
            if (scanBytes[i + j] != patternBytes[j] && patternBytes[j] != 0xff) {
                found = false;
                break;
            }
        }
        if (found) {
            mh_log("[pattern_scan] Match found at offset 0x%lx (addr 0x%lx)\n", i, module_base + i);
            mh_log("[pattern_scan] First 16 bytes at match: %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x %02x\n",
                scanBytes[i], scanBytes[i + 1], scanBytes[i + 2], scanBytes[i + 3],
                scanBytes[i + 4], scanBytes[i + 5], scanBytes[i + 6], scanBytes[i + 7],
                scanBytes[i + 8], scanBytes[i + 9], scanBytes[i + 10], scanBytes[i + 11],
                scanBytes[i + 12], scanBytes[i + 13], scanBytes[i + 14], scanBytes[i + 15]);
            return &scanBytes[i];
        }
    }
    return nullptr;
}

bool try_extract_script_from_candidate(uint64_t candidate, std::string& out,
    StringLikeLayout* out_layout) {
    out.clear();
    if (out_layout) {
        out_layout->valid = false;
    }
    if (!candidate || !is_canonical_address(candidate)) {
        return false;
    }

    constexpr size_t kProbe = 0x100;
    std::array<uint8_t, kProbe> header{};
    sys_proc_ro(candidate, header.data(), header.size());

    auto read_u64 = [&](size_t offset) -> uint64_t {
        if (offset + sizeof(uint64_t) > header.size()) {
            return 0;
        }
        uint64_t value = 0;
        std::memcpy(&value, header.data() + offset, sizeof(value));
        return value;
        };

    auto try_pointer_and_length = [&](size_t d_off, size_t n_off, size_t c_off) -> bool {
        uint64_t data_ptr = read_u64(d_off);
        uint64_t len = read_u64(n_off);
        uint64_t cap = read_u64(c_off);
        if (!data_ptr || !is_canonical_address(data_ptr)) {
            return false;
        }
        if (len == 0 || len > (1ULL << 20)) {
            return false;
        }
        if (cap < len || cap >(1ULL << 20)) {
            return false;
        }
        std::vector<uint8_t> temp = read_remote_buffer(data_ptr, static_cast<size_t>(len));
        if (temp.empty()) {
            return false;
        }
        size_t sample = std::min<size_t>(temp.size(), 512);
        if (!looks_printable_text(temp.data(), sample, 0.55)) {
            return false;
        }
        out.assign(reinterpret_cast<const char*>(temp.data()), temp.size());
        if (out_layout) {
            out_layout->valid = true;
            out_layout->data_off = d_off;
            out_layout->size_off = n_off;
            out_layout->cap_off = c_off;
            out_layout->header_span = std::max<size_t>(0x40, std::max({ d_off, n_off, c_off }) + 8);
            MH_LOG("[extract.layout] found at data@0x%zx size@0x%zx cap@0x%zx ptr=%p len=%llu cap=%llu",
                d_off, n_off, c_off, (void*)data_ptr,
                static_cast<unsigned long long>(len), static_cast<unsigned long long>(cap));
        }
        return true;
        };

    // Try common offsets for pointer+size+cap pattern
    for (size_t base = 0; base + 24 <= 0x80; base += 8) {
        if (try_pointer_and_length(base, base + 8, base + 16)) {
            return true;
        }
    }

    // Try additional specific offsets
    const size_t offsets[] = { 0x18, 0x20, 0x28, 0x30, 0x38,
                              0x40, 0x48, 0x50, 0x58, 0x60,
                              0x68, 0x70, 0x78, 0x80, 0x88,
                              0x90, 0x98, 0xa0, 0xa8, 0xb0,
                              0xb8, 0xc0, 0xc8, 0xd0, 0xd8,
                              0xe0, 0xe8, 0xf0 };
    for (size_t off : offsets) {
        if (try_pointer_and_length(off, off + 8, off + 16)) {
            return true;
        }
    }

    // Try fallback: scan for any pointer that points to ASCII
    for (size_t off = 0; off + sizeof(uint64_t) <= header.size(); off += sizeof(uint64_t)) {
        uint64_t maybe_ptr = read_u64(off);
        if (read_remote_ascii(maybe_ptr, 2048, out)) {
            MH_LOG("[extract.fallback] found string via pointer at offset 0x%zx -> %p len=%zu",
                off, (void*)maybe_ptr, out.size());
            if (out_layout && !out.empty()) {
                // Try to infer layout from pointer
                if (off + 24 <= header.size()) {
                    uint64_t maybe_size = read_u64(off + 8);
                    uint64_t maybe_cap = read_u64(off + 16);
                    if (maybe_cap > 0 && maybe_cap <= (1ULL << 20) &&
                        (maybe_size == 0 || (maybe_size <= (1ULL << 20) && maybe_cap >= maybe_size))) {
                        out_layout->valid = true;
                        out_layout->data_off = off;
                        out_layout->size_off = off + 8;
                        out_layout->cap_off = off + 16;
                        out_layout->header_span = std::max<size_t>(0x40, off + 24);
                    }
                }
            }
            return true;
        }
    }

    return false;
}
