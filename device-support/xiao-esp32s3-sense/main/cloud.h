#pragma once
// The task that links this station to NormaCore Cloud, and the answers for the viewer's Cloud page. See cloud_core.h.
#include <stdbool.h>
#include <stdint.h>
#include "nl_net.h"
#ifndef CLOUD_ORIGIN
#define CLOUD_ORIGIN "https://cloud.normacore.dev"
#endif
extern const struct nl_api cloud_api;    // for struct nl_net_config
bool cloud_start(const uint8_t *id, const uint8_t *pk, const uint8_t *ek, bool (*sign)(const uint8_t *msg, size_t n, uint8_t *sig));
bool cloud_is_viewer(const uint8_t id[48]);              // is this the mesh peer through which the cloud lets browsers in? Known after the registration
uint32_t cloud_link(void);               // another number whenever that peer changed or is gone
const char *cloud_text(void);            // one line for the log
