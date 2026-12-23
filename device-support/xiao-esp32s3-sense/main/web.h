#pragma once
// Port 80: files onto the card (PUT /files/...), a picture (/jpg), a new firmware (POST /update), and for a lamp its REST interface and
// its MCP server, as the lamp's own firmware has them. The station itself with the viewer is on another port.
#include <stdbool.h>
#include <stdint.h>
bool web_start(uint16_t station_port);
bool web_updating(void);
void web_keep_log(void);                 // first thing at a start: GET /api/log gives the last 6 kB, for a board without a cable
const char *web_reset_reason(void);
extern const char web_page[];            // what the station port shows when the card has no viewer
