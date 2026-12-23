# Library metadata.

DEBUG_FLAGS = -D__FINAL__=1
LOG_TYPE =
BUILD_TYPE = _final

ifeq ($(DEBUG),1)
    DEBUG_FLAGS = -D__FINAL__=0
    LOG_TYPE = -D__DEBUG_LOG__=1
    BUILD_TYPE = _debug
endif

TYPE         := $(BUILD_TYPE)
FINAL        := $(DEBUG_FLAGS)
BUILD_FOLDER := $(shell pwd)/../../bin/plugins
OUTPUT_PRX   := $(shell basename $(CURDIR))
TARGET       := $(BUILD_FOLDER)/prx$(TYPE)/$(OUTPUT_PRX)
TARGET_ELF   := $(BUILD_FOLDER)/elf$(TYPE)/$(OUTPUT_PRX)
TARGETSTUB   := $(OUTPUT_PRX).so

# Libraries linked into the ELF.
LIBS := -lSceLibcInternal -lGoldHEN_Hook -lkernel -lSceSysmodule -lScePad -lSceUserService -lc++ -lc -lSceSysUtil -lSceHttp -lSceSsl -lSceNet

EXTRAFLAGS := $(DEBUG_FLAGS) $(LOG_TYPE) -fcolor-diagnostics -Wall -D__PRX_BUILD__

# You likely won't need to touch anything below this point.
# Root vars
TOOLCHAIN     := $(OO_PS4_TOOLCHAIN)
GH_SDK        := $(GOLDHEN_SDK)
EXTERNAL_DIR  := ../../external
PROJDIR       := ../$(shell basename $(CURDIR))/source
INTDIR        := ../$(shell basename $(CURDIR))/build
INCLUDEDIR    := ../$(shell basename $(CURDIR))/include
JS_EMBED_AWK := $(CURDIR)/tools/embed_js.awk
JS_PAYLOAD_HEADER := $(INTDIR)/js_payloads.h
JS_PAYLOAD_SOURCES := $(PROJDIR)/util_js.js $(PROJDIR)/images.js $(PROJDIR)/adblock.js $(PROJDIR)/update_manager.js $(PROJDIR)/sponsorblock.js $(PROJDIR)/volume_control.js $(PROJDIR)/ui_elements.js $(PROJDIR)/legacy_menu.js $(PROJDIR)/controller_legend.js $(PROJDIR)/screen_dimmer.js $(PROJDIR)/controller_input.js $(PROJDIR)/cobalt_integration.js
COMMON_DIR    := ../../common

# Define objects to build
CFILES      := $(wildcard $(PROJDIR)/*.c)
CPPFILES    := $(wildcard $(PROJDIR)/*.cpp)
COMMONFILES := $(filter-out $(COMMON_DIR)/plugin_common.cpp,$(wildcard $(COMMON_DIR)/*.cpp))
PLUGIN_COMMON_SOURCE := $(COMMON_DIR)/plugin_common.c
PLUGIN_COMMON_OBJ := $(INTDIR)/plugin_common.o
PLUGIN_COMMON_STUB := $(INTDIR)/plugin_common.o.stub

# HDE's x86-64 decoder lives in a subdirectory, so the top-level source
# wildcard above does not pick it up. mini_hook.c calls hde64_disasm().
HDE64_SOURCE := $(PROJDIR)/hde/hde64.cpp
HDE64_OBJ    := $(INTDIR)/hde64.o
HDE64_STUB   := $(INTDIR)/hde64.o.stub

OBJS        := $(patsubst $(PROJDIR)/%.c, $(INTDIR)/%.o, $(CFILES)) $(patsubst $(PROJDIR)/%.cpp, $(INTDIR)/%.o, $(CPPFILES)) $(patsubst $(COMMON_DIR)/%.cpp, $(INTDIR)/%.o, $(COMMONFILES)) $(PLUGIN_COMMON_OBJ) $(HDE64_OBJ)
STUBOBJS    := $(patsubst $(PROJDIR)/%.c, $(INTDIR)/%.o, $(CFILES)) $(patsubst $(PROJDIR)/%.cpp, $(INTDIR)/%.o.stub, $(CPPFILES)) $(patsubst $(COMMON_DIR)/%.cpp, $(INTDIR)/%.o.stub, $(COMMONFILES)) $(PLUGIN_COMMON_STUB) $(HDE64_STUB)

# Define final C/C++ flags
CFLAGS      := $(FINAL) --target=x86_64-pc-freebsd12-elf -fPIC -funwind-tables -c $(EXTRAFLAGS) -isysroot $(TOOLCHAIN) -isystem $(TOOLCHAIN)/include -I$(GH_SDK)/include -I$(INCLUDEDIR) -I$(INTDIR) -I$(EXTERNAL_DIR) -I$(COMMON_DIR) $(O_FLAG)
CXXFLAGS    := $(CFLAGS) -isystem $(TOOLCHAIN)/include/c++/v1

LDFLAGS     := -m elf_x86_64 -pie --script $(TOOLCHAIN)/link.x -e _init --eh-frame-hdr -L$(TOOLCHAIN)/lib -L$(GH_SDK) $(LIBS) 

# Create the intermediate directory incase it doesn't already exist.
_unused     := $(shell mkdir -p $(INTDIR))

# Check for linux vs macOS and account for clang/ld path
UNAME_S     := $(shell uname -s)

ifeq ($(UNAME_S),Linux)
        CC      := clang
        CCX     := clang++
        LD      := ld.lld
        CDIR    := linux
endif
ifeq ($(UNAME_S),Darwin)
        CC      := /usr/local/opt/llvm/bin/clang
        CCX     := /usr/local/opt/llvm/bin/clang++
        LD      := /usr/local/opt/llvm/bin/ld.lld
        CDIR    := macos
endif

$(TARGET): $(OBJS)
	$(LD) $(GH_SDK)/build/crtprx.o $(INTDIR)/*.o -o $(TARGET_ELF).elf $(LDFLAGS)
	$(TOOLCHAIN)/bin/$(CDIR)/create-fself -in=$(TARGET_ELF).elf -out=$(TARGET_ELF).oelf --lib=$(TARGET).prx --paid 0x3800000000000011

$(TARGETSTUB): $(STUBOBJS)
	$(CC) $(INTDIR)/*.o.stub -o $(TARGETSTUB) -target x86_64-pc-linux-gnu -shared -fuse-ld=lld -ffreestanding -nostdlib -fno-builtin -L$(TOOLCHAIN)/lib $(LIBS)

$(INTDIR)/%.o: $(PROJDIR)/%.c
	$(CC) $(CFLAGS) -o $@ $<

# Embed the built-in JavaScript modules. User plugin slots are loaded from disk at runtime.
$(JS_PAYLOAD_HEADER): $(JS_PAYLOAD_SOURCES) $(JS_EMBED_AWK)
	@mkdir -p $(dir $@)
	awk -v util=$(PROJDIR)/util_js.js -v images=$(PROJDIR)/images.js -v adblock=$(PROJDIR)/adblock.js -v update_manager=$(PROJDIR)/update_manager.js -v sponsorblock=$(PROJDIR)/sponsorblock.js -v volume=$(PROJDIR)/volume_control.js -v ui_elements=$(PROJDIR)/ui_elements.js -v legacy_menu=$(PROJDIR)/legacy_menu.js -v controller_legend=$(PROJDIR)/controller_legend.js -v screen_dimmer=$(PROJDIR)/screen_dimmer.js -v controller_input=$(PROJDIR)/controller_input.js -v cobalt=$(PROJDIR)/cobalt_integration.js -f $(JS_EMBED_AWK) > $@.tmp
	mv $@.tmp $@

$(INTDIR)/js_payload.o $(INTDIR)/js_payload.o.stub: $(JS_PAYLOAD_HEADER)

$(INTDIR)/%.o: $(PROJDIR)/%.cpp
	$(CCX) $(CXXFLAGS) -o $@ $<

$(INTDIR)/%.o: $(COMMON_DIR)/%.cpp
	$(CCX) $(CXXFLAGS) -o $@ $<

# Compile the shared C source as C++ without renaming or modifying it.
$(PLUGIN_COMMON_OBJ): $(PLUGIN_COMMON_SOURCE)
	$(CCX) $(CXXFLAGS) -x c++ -o $@ $<

$(PLUGIN_COMMON_STUB): $(PLUGIN_COMMON_SOURCE)
	$(CCX) -target x86_64-pc-linux-gnu -ffreestanding -nostdlib -fno-builtin -fPIC $(O_FLAG) -s -x c++ -c -o $@ $<

# Build the HDE64 decoder explicitly from its subdirectory.
$(HDE64_OBJ): $(HDE64_SOURCE)
	$(CCX) $(CXXFLAGS) -o $@ $<

$(HDE64_STUB): $(HDE64_SOURCE)
	$(CCX) -target x86_64-pc-linux-gnu -ffreestanding -nostdlib -fno-builtin -fPIC $(O_FLAG) -s -c -o $@ $<

$(INTDIR)/%.o.stub: $(PROJDIR)/%.c
	$(CC) -target x86_64-pc-linux-gnu -ffreestanding -nostdlib -fno-builtin -fPIC $(O_FLAG) -s -c -o $@ $<

$(INTDIR)/%.o.stub: $(PROJDIR)/%.cpp
	$(CCX) -target x86_64-pc-linux-gnu -ffreestanding -nostdlib -fno-builtin -fPIC $(O_FLAG) -s -c -o $@ $<

$(INTDIR)/%.o.stub: $(COMMON_DIR)/%.cpp
	$(CCX) -target x86_64-pc-linux-gnu -ffreestanding -nostdlib -fno-builtin -fPIC $(O_FLAG) -s -c -o $@ $<

.PHONY: all clean
.DEFAULT_GOAL := all

all: $(TARGET)

clean:
	rm -rf $(TARGET) $(TARGETSTUB) $(INTDIR) $(OBJS)
