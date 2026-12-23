#include "controller_input.h"

#include <orbis/Pad.h>
#include <orbis/UserService.h>
#include <orbis/Sysmodule.h>
#include <stdio.h>
#include <string.h>

// YouTube may already have the standard controller port open. In that case
// scePadOpen returns ORBIS_PAD_ERROR_ALREADY_OPENED (0x80920004), and the
// existing handle must be obtained with scePadGetHandle().
static int g_pad_handle = -1;
static bool g_pad_handle_owned = false;
static bool g_pad_init_called = false;
static int g_pad_init_result = 0;
static int g_user_module_result = 0;
static int g_pad_module_result = 0;
static int g_user_init_result = 0;
static int g_user_result = 0;
static int g_open_result = 0;
static int g_get_handle_result = 0;
static const char* g_fail_stage = "not_started";

bool controller_input_init(void)
{
    if (g_pad_handle >= 0)
        return true;

    g_fail_stage = "load_user_service_module";
    g_user_module_result = (int)sceSysmoduleLoadModuleInternal(ORBIS_SYSMODULE_INTERNAL_USER_SERVICE);
    if (g_user_module_result < 0 && g_user_module_result != 0x80108005)
        return false;

    g_fail_stage = "load_pad_module";
    g_pad_module_result = (int)sceSysmoduleLoadModuleInternal(ORBIS_SYSMODULE_INTERNAL_PAD);
    if (g_pad_module_result < 0 && g_pad_module_result != 0x80108005)
        return false;

    if (!g_pad_init_called) {
        g_pad_init_result = scePadInit();
        g_pad_init_called = true;
        // Already initialized is also usable; continue to open/get the handle.
    }

    int user_id = -1;
    OrbisUserServiceInitializeParams params;
    memset(&params, 0, sizeof(params));
    params.priority = ORBIS_KERNEL_PRIO_FIFO_LOWEST;

    g_fail_stage = "user_service_initialize";
    g_user_init_result = sceUserServiceInitialize(&params);

    // Query the active user regardless of whether initialize succeeded:
    // YouTube may already own the process-wide UserService instance.
    g_fail_stage = "get_initial_user";
    g_user_result = sceUserServiceGetInitialUser(&user_id);
    if (g_user_result != 0)
        return false;

    g_fail_stage = "pad_open";
    g_open_result = scePadOpen(user_id, 0, 0, NULL);
    if (g_open_result >= 0) {
        g_pad_handle = g_open_result;
        g_pad_handle_owned = true;
        g_fail_stage = "ready";
        return true;
    }

    // 0x80920004 means this port is already open by the host app.
    // Reuse its existing handle instead of treating it as an initialization
    // failure. Do not close this borrowed handle when the PRX unloads.
    if ((unsigned)g_open_result == 0x80920004u) {
        g_fail_stage = "get_existing_pad_handle";
        g_get_handle_result = scePadGetHandle(user_id, 0, 0);
        if (g_get_handle_result >= 0) {
            g_pad_handle = g_get_handle_result;
            g_pad_handle_owned = false;
            g_fail_stage = "ready_existing_handle";
            return true;
        }
    }

    return false;
}

void controller_input_shutdown(void)
{
    if (g_pad_handle >= 0 && g_pad_handle_owned)
        scePadClose(g_pad_handle);
    g_pad_handle = -1;
    g_pad_handle_owned = false;
    // Do not terminate process-wide modules/services used by YouTube.
}

void controller_input_read_json(char* out, size_t out_size)
{
    if (!out || out_size == 0)
        return;

    if (g_pad_handle < 0) {
        snprintf(out, out_size,
          "{\"available\":false,\"stage\":\"%s\",\"pad_module\":%d,\"user_module\":%d,\"pad_init\":%d,\"user_init\":%d,\"user_result\":%d,\"open_result\":%d,\"get_handle_result\":%d}",
          g_fail_stage, g_pad_module_result, g_user_module_result,
          g_pad_init_result, g_user_init_result, g_user_result,
          g_open_result, g_get_handle_result);
        return;
    }

    OrbisPadData data;
    memset(&data, 0, sizeof(data));
    int read_result = scePadReadState(g_pad_handle, &data);
    if (read_result != 0) {
        snprintf(out, out_size,
          "{\"available\":false,\"stage\":\"pad_read\",\"read_result\":%d,\"handle\":%d}",
          read_result, g_pad_handle);
        return;
    }

    // Right-stick dead zone.
    const int STICK_LOW = 68;
    const int STICK_HIGH = 188;
    const bool up = data.rightStick.y < STICK_LOW;
    const bool down = data.rightStick.y > STICK_HIGH;
    const bool left = data.rightStick.x < STICK_LOW;
    const bool right = data.rightStick.x > STICK_HIGH;
    const bool r3 = (data.buttons & ORBIS_PAD_BUTTON_R3) != 0;
    const bool l3 = (data.buttons & ORBIS_PAD_BUTTON_L3) != 0;
    const bool touch_click = (data.buttons & ORBIS_PAD_BUTTON_TOUCH_PAD) != 0;
    const unsigned touch_fingers = (unsigned)data.touch.fingers;
    const unsigned touch0_x = touch_fingers > 0 ? (unsigned)data.touch.touch[0].x : 0;
    const unsigned touch0_y = touch_fingers > 0 ? (unsigned)data.touch.touch[0].y : 0;
    const unsigned touch0_id = touch_fingers > 0 ? (unsigned)data.touch.touch[0].finger : 0;
    snprintf(out, out_size,
      "{\"available\":true,\"stage\":\"ready\",\"up\":%s,\"down\":%s,\"left\":%s,\"right\":%s,\"r3\":%s,\"l3\":%s,\"rx\":%u,\"ry\":%u,\"buttons\":%u,\"touch_click\":%s,\"touch_fingers\":%u,\"touch0_x\":%u,\"touch0_y\":%u,\"touch0_id\":%u,\"handle\":%d,\"owned\":%s}",
      up ? "true" : "false", down ? "true" : "false",
      left ? "true" : "false", right ? "true" : "false", r3 ? "true" : "false", l3 ? "true" : "false",
      (unsigned)data.rightStick.x, (unsigned)data.rightStick.y,
      (unsigned)data.buttons, touch_click ? "true" : "false",
      touch_fingers, touch0_x, touch0_y, touch0_id,
      g_pad_handle, g_pad_handle_owned ? "true" : "false");
}
