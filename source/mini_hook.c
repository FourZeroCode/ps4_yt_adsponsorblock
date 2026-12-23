#include "mini_hook.h"
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
#include <limits.h>
#include <sys/mman.h>


void* mh_trampoline_of(mh_hook_t *h) { return h ? h->tramp_mem : NULL; }
int   mh_is_installed(mh_hook_t *h)  { return h && h->installed; }

// ---- Logging ---------------------------------------------------------------
void mh_log(const char *fmt, ...) {
    char buf[1024];
    va_list ap; va_start(ap, fmt);
    vsnprintf(buf, sizeof(buf), fmt, ap);
    va_end(ap);
    sceKernelDebugOutText(0, buf);
}

void mh_bind_thunk_slot(void **slot_addr, void *trampoline) {
    *slot_addr = trampoline;
}

// ---- Disassembly helper ----------------------------------------------------
size_t mh_calc_prologue_len(uintptr_t addr, size_t min_size) {
    size_t total = 0;
    while (total < min_size && total < MH_MAX_PROLOGUE) {
        hde64s hs;
        uint32_t len = hde64_disasm((void *)(addr + total), &hs);
        if (hs.flags & F_ERROR || len == 0) {
            mh_log("[mini_hook] HDE64 decode error.\n");
            return 0;
        }
        total += len;
    }
    return (total >= min_size) ? total : 0;
}

// ---- Internal: write absolute RIP-relative JMP stub ------------------------
// Encoding: FF 25 00 00 00 00  [qword target]
// Size: 14 bytes; write NOPs to pad if needed.
static void emit_abs_jmp_stub(uint8_t *dst, uint64_t target) {
    dst[0] = 0xFF; dst[1] = 0x25; dst[2] = 0; dst[3] = 0; dst[4] = 0; dst[5] = 0;
    memcpy(dst + 6, &target, sizeof(target));
}

// ---- Instruction relocation ------------------------------------------------
// HDE supplies instruction metadata; it does not relocate instructions. Keep
// the stolen block the same size and repair the address-dependent operands.
// If an operand cannot be represented at the trampoline address, fail closed
// rather than install a trampoline that would execute the wrong address.
typedef struct mh_insn {
    size_t offset;
    size_t length;
    hde64s decoded;
} mh_insn_t;

static size_t hde_imm_size(const hde64s *hs) {
    if (hs->flags & F_IMM64) return 8;
    if (hs->flags & F_IMM32) return 4;
    if (hs->flags & F_IMM16) return 2;
    if (hs->flags & F_IMM8)  return 1;
    return 0;
}

static size_t hde_disp_size(const hde64s *hs) {
    if (hs->flags & F_DISP32) return 4;
    if (hs->flags & F_DISP16) return 2;
    if (hs->flags & F_DISP8)  return 1;
    return 0;
}

static int fits_i8(int64_t v)  { return v >= INT8_MIN  && v <= INT8_MAX; }
static int fits_i32(int64_t v) { return v >= INT32_MIN && v <= INT32_MAX; }

static int mh_relocate_block(uintptr_t source, uint8_t *destination,
                             size_t stolen, size_t *instruction_count_out) {
    mh_insn_t insns[MH_MAX_PROLOGUE];
    size_t count = 0;
    size_t off = 0;

    // First pass: decode and retain exact instruction boundaries.
    while (off < stolen) {
        hde64s hs;
        unsigned int len = hde64_disasm((const void *)(source + off), &hs);
        if (!len || (hs.flags & F_ERROR) || len > stolen - off ||
            count >= (sizeof(insns) / sizeof(insns[0]))) {
            mh_log("[mini_hook] relocation decode failed at +0x%zx.\n", off);
            return -1;
        }
        insns[count].offset = off;
        insns[count].length = len;
        insns[count].decoded = hs;
        ++count;
        off += len;
    }
    if (off != stolen) return -1;

    // Copy bytes first; operands below are patched in-place.
    memcpy(destination, (const void *)source, stolen);

    for (size_t i = 0; i < count; ++i) {
        const mh_insn_t *in = &insns[i];
        const hde64s *hs = &in->decoded;
        const uintptr_t old_ip = source + in->offset;
        const uintptr_t new_ip = (uintptr_t)destination + in->offset;
        const size_t imm_size = hde_imm_size(hs);
        const size_t disp_size = hde_disp_size(hs);

        // Relative CALL/JMP/Jcc immediate. Map branches targeting another
        // instruction in the stolen block to the corresponding trampoline
        // instruction. Branches into the middle of an instruction are rejected.
        if (hs->flags & F_RELATIVE) {
            if ((imm_size != 1 && imm_size != 4) || imm_size > in->length) {
                mh_log("[mini_hook] unsupported relative operand at +0x%zx.\n", in->offset);
                return -2;
            }
            const size_t operand_off = in->length - imm_size;
            int64_t old_disp = 0;
            if (imm_size == 1) {
                int8_t v; memcpy(&v, destination + in->offset + operand_off, 1); old_disp = v;
            } else {
                int32_t v; memcpy(&v, destination + in->offset + operand_off, 4); old_disp = v;
            }
            uintptr_t branch_target = old_ip + in->length + old_disp;
            uintptr_t relocated_target = branch_target;

            if (branch_target >= source && branch_target <= source + stolen) {
                int mapped = 0;
                if (branch_target == source + stolen) {
                    relocated_target = (uintptr_t)destination + stolen;
                    mapped = 1;
                } else {
                    for (size_t j = 0; j < count; ++j) {
                        if (branch_target == source + insns[j].offset) {
                            relocated_target = (uintptr_t)destination + insns[j].offset;
                            mapped = 1;
                            break;
                        }
                    }
                }
                if (!mapped) {
                    mh_log("[mini_hook] branch enters middle of stolen instruction (+0x%zx).\n", in->offset);
                    return -3;
                }
            }

            int64_t new_disp = (int64_t)relocated_target - (int64_t)(new_ip + in->length);
            if ((imm_size == 1 && !fits_i8(new_disp)) ||
                (imm_size == 4 && !fits_i32(new_disp))) {
                mh_log("[mini_hook] relative branch out of range at +0x%zx.\n", in->offset);
                return -4;
            }
            if (imm_size == 1) {
                int8_t v = (int8_t)new_disp;
                memcpy(destination + in->offset + operand_off, &v, 1);
            } else {
                int32_t v = (int32_t)new_disp;
                memcpy(destination + in->offset + operand_off, &v, 4);
            }
            continue;
        }

        // x86-64 RIP-relative memory operand: ModRM mod=00, r/m=101,
        // with no address-size override. Do not remap data references into
        // the stolen bytes: they still refer to the original data/code bytes.
        if (disp_size == 4 && (hs->flags & F_MODRM) &&
            hs->modrm_mod == 0 && hs->modrm_rm == 5 && !hs->p_67) {
            if (disp_size + imm_size > in->length) return -5;
            const size_t disp_off = in->length - imm_size - disp_size;
            int32_t old_disp;
            memcpy(&old_disp, destination + in->offset + disp_off, 4);
            uintptr_t absolute_target = old_ip + in->length + (int64_t)old_disp;
            int64_t new_disp = (int64_t)absolute_target - (int64_t)(new_ip + in->length);
            if (!fits_i32(new_disp)) {
                mh_log("[mini_hook] RIP-relative operand out of range at +0x%zx.\n", in->offset);
                return -6;
            }
            int32_t v = (int32_t)new_disp;
            memcpy(destination + in->offset + disp_off, &v, 4);
        }
    }

    if (instruction_count_out) *instruction_count_out = count;
    return 0;
}

// ---- Install ---------------------------------------------------------------
int mh_install(mh_hook_t *h) {
    //if (!h || !h->target_addr || !h->user_impl) return -1;
    
    // After — allow wrapper (no user_impl) and thunk (both provided)
    if (!h || !h->target_addr ){//|| !h->user_thunk) {
        mh_log("[mini_hook] bad args: h=%p tgt=%p thunk=%p impl=%p\n",
           (void*)h, (void*)h->target_addr, h ? h->user_thunk : 0, h ? h->user_impl : 0);
        return -1;
    }
    if (h->installed) return 0;

    // 1) Determine how many bytes to steal (>= 14 for abs jmp)
    size_t stolen = mh_calc_prologue_len(h->target_addr, 14);
    if (!stolen || stolen > MH_MAX_PROLOGUE) {
        mh_log("[mini_hook] invalid prologue size (%zu).\n", stolen);
        return -2;
    }
    h->stolen_len = stolen;

    // 2) Save original bytes
    memcpy(h->original, (void *)h->target_addr, stolen);

    // 3) Allocate executable trampoline page
    // NOTE: On PPPwn, must use address hint in library space (not 0)
    void *tramp = NULL;
    void *addr_hint = (void*)0x0000000900000000ULL;
    int ret = sceKernelMmap(addr_hint, 4096, PROT_READ | PROT_WRITE | PROT_EXEC,
                            MAP_PRIVATE | MAP_ANONYMOUS, -1, 0, &tramp);
    if (ret < 0 || !tramp) {
        mh_log("[mini_hook] sceKernelMmap failed: ret=0x%X tramp=%p\n", ret, tramp);
        return -3;
    }
    h->tramp_mem = tramp;

    // 4) Build a relocated trampoline. HDE gives instruction boundaries and
    // operand metadata; mh_relocate_block fixes RIP-relative and relative
    // branch displacements. Unsupported/out-of-range cases abort installation.
    uint8_t *tramp_code = (uint8_t *)tramp;
    size_t decoded_count = 0;
    int reloc_ret = mh_relocate_block((uintptr_t)h->target_addr, tramp_code,
                                      stolen, &decoded_count);
    if (reloc_ret != 0) {
        mh_log("[mini_hook] trampoline relocation failed: %d.\n", reloc_ret);
        sceKernelMunmap(tramp, 4096);
        h->tramp_mem = NULL;
        return -5;
    }

    uint64_t return_addr = (uint64_t)(h->target_addr + stolen);
    emit_abs_jmp_stub(tramp_code + stolen, return_addr);
    h->tramp_size = stolen + 14;

    // CRITICAL: On PPPwn, mmap doesn't properly set execute permissions
    // even when PROT_EXEC is specified. Must call mprotect explicitly.
    if (mprotect(tramp, 4096, PROT_READ | PROT_WRITE | PROT_EXEC) != 0) {
        mh_log("[mini_hook] mprotect failed to set RWX!\n");
        sceKernelMunmap(tramp, 4096);
        return -4;
    }

    // 5) Decide patch entry point:
    //    - Thunk mode: entry = user_thunk (assembly thunk does pre-work, tail-jumps to tramp)
    //    - Wrapper mode: entry = user_impl (C wrapper calls h->orig_fn to reach tramp/original)
    void* entry;
    if (h->user_thunk) {
        // ---- Thunk mode
        entry        = h->user_thunk;
        h->orig_fn   = tramp;             // still expose tramp as callable if someone wants it
        h->mode      = MH_MODE_THUNK;
    } else {
        // ---- Wrapper mode
        entry        = h->user_impl;      // patch jumps straight to user C function
        h->orig_fn   = tramp;             // user calls this to reach original
        h->mode      = MH_MODE_WRAPPER;
    }

    // 6) Patch the target prologue with absolute jmp to 'entry'
    uint8_t patch[MH_MAX_PROLOGUE] = {0};
    emit_abs_jmp_stub(patch, (uint64_t)entry);
    if (stolen > 14) memset(patch + 14, 0x90, stolen - 14);

    sys_proc_rw(h->target_addr, patch, stolen);

    // 7) Thunk mode only: user’s thunk ends with `jmp *slot(%rip)`. Bind slot -> trampoline.
    if (h->mode == MH_MODE_THUNK && h->thunk_slot) {
        // write the trampoline pointer into the slot
        *(volatile void**)h->thunk_slot = h->tramp_mem;
        // (If you can’t directly write here, add a proc_rw variant to do so safely.)
    }

    h->installed = true;
    return 0;
}

// ---- Remove ---------------------------------------------------------------
int mh_remove(mh_hook_t *h) {
    if (!h || !h->installed) return 0;

    // Restore original bytes
    sys_proc_rw(h->target_addr, h->original, h->stolen_len);

    // Unmap trampoline
    if (h->tramp_mem) {
        sceKernelMunmap(h->tramp_mem, 4096);
        h->tramp_mem = NULL;
    }
    h->orig_fn = NULL;
    h->installed = false;
    return 0;
}
