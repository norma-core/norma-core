#pragma once
#include "config.h"
void config_load(void);                                  // once, with the card open. No file: writes config_default. A bad one: works with the defaults, and says so
const struct config *config_now(void);
const char *config_problem(void);
bool config_save(const char *text, size_t n, char *why, size_t cap);             // for the next start
