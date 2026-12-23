#pragma once
// Links this station to a workspace in NormaCore Cloud, as software/station/bin/station/src/cloud does: a pairing code that the owner approves
// on their site, then a token, then a registration signed with the mesh key. No sockets, files or tasks here: they come in through the port.
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define CLOUD_ID 48
#define CLOUD_PK 1952
#define CLOUD_EK 1184
#define CLOUD_SIG 3309
#define CLOUD_TOKEN 64
#define CLOUD_NAME 160
#define CLOUD_IO 8192                    // a registration is 6.7 kB

struct cloud_port {
    const char *origin;                  // "https://cloud.normacore.dev", no slash at the end
    const uint8_t *id, *pk, *ek;         // the mesh identity: 48, 1952 and 1184 bytes
    // POST <origin>/exec. bearer: NULL or the text after "Bearer ". Gives the HTTP status, 0: no answer. An answer longer than cap: *got = 0.
    int (*post)(const char *bearer, const uint8_t *body, size_t n, uint8_t *reply, size_t cap, size_t *got);
    bool (*save)(const void *d, size_t n);                                 // n 0: delete. True only when it is on the card
    size_t (*load)(void *d, size_t cap);
    void (*random)(uint8_t *d, size_t n);
    bool (*sign)(const uint8_t *msg, size_t n, uint8_t sig[CLOUD_SIG]);
    void (*pause)(uint32_t ms);
};

enum cloud_state { CLOUD_READY, CLOUD_PAIRING, CLOUD_LINKED };
enum cloud_registration { CLOUD_REGISTERING, CLOUD_REGISTERED, CLOUD_RETRYING, CLOUD_STOPPED };

struct cloud_saved {                     // SECRET: the token is in it
    uint32_t magic, state;
    uint64_t expires_ms;
    uint8_t id[CLOUD_ID], pairing[16], token[CLOUD_TOKEN];
    char code[12], name[CLOUD_NAME + 4], origin[64];                      // the token goes to the cloud that gave it and to no other
    uint8_t check[32];
};

struct cloud {
    struct cloud_port port;
    struct cloud_saved s;
    enum cloud_registration registration;
    bool has_viewer;                     // the one mesh peer that may ask for access for a browser
    uint8_t viewer[CLOUD_ID];
    uint64_t next_ms;
    uint32_t delay_ms;
    const char *problem;                 // the last one, for the log
    uint8_t out[CLOUD_IO], in[CLOUD_IO];
};

void cloud_init(struct cloud *c, const struct cloud_port *port);           // the struct is large: not on a stack
void cloud_step(struct cloud *c, uint64_t now_ms);                         // does what is due: may take 30 s and needs 24 kB of stack
int cloud_command(struct cloud *c, const char *json, size_t n, char *out, size_t cap);    // the viewer's POST. Gives the HTTP status, and JSON in out
void cloud_status(const struct cloud *c, char *out, size_t cap);           // the viewer's GET, as JSON; 512 bytes are enough
