#pragma once
#include <stdbool.h>
#include <stddef.h>

bool controller_input_init(void);
void controller_input_shutdown(void);
void controller_input_read_json(char* out, size_t out_size);
