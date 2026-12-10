/* Several processes, one unconnected UDP socket each, connected in a mesh.

     mesh-demo keygen NAME
         writes NAME.seed (secret) and NAME.pub
     mesh-demo run [--roam] NAME LOCAL_PORT PEER.pub[@HOST:PORT] ...
         connects to every listed peer on one socket via mesh_hub_receive,
         exchanges a message each way with each peer, optionally rebinds its
         UDP socket to a fresh ephemeral port mid-session and validates the
         new route (--roam), and exits 0 once all exchanges complete.
     mesh-demo run NAME PEER.pub LOCAL_PORT PEER_HOST PEER_PORT [SECONDS]
         legacy two-peer form.

   IPv4 only. A demonstration of the calling pattern, not a tool: it trusts
   the files it is given and keeps its sequence numbers in plain files. */
#define _POSIX_C_SOURCE 200809L

#include <arpa/inet.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

#include "mesh/crypto.h"
#include "mesh/mesh.h"

#define MAX_PEERS 8u
#define POOL_SIZE 16u

typedef struct {
    char label[64];
    char seq_file[512];
    char floor_file[512];
    uint8_t pk[MESH_PK_SIZE];
    int have_addr;
    struct sockaddr_in initial;
    int said;
    int heard;
    int migrated;
    int post_said;
    int post_heard;
} peer_slot;

static mesh_node node;
static mesh_link links[MAX_PEERS];
static mesh_entry pool[POOL_SIZE];
static peer_slot peers[MAX_PEERS];
static uint8_t own_pk[MESH_PK_SIZE];

static void die(const char *what)
{
    fprintf(stderr, "mesh-demo: %s\n", what);
    exit(2);
}

static void read_exact(const char *path, uint8_t *out, size_t n)
{
    FILE *f = fopen(path, "rb");
    if (!f || fread(out, 1, n, f) != n || fgetc(f) != EOF) {
        fprintf(stderr, "mesh-demo: %s is not a %zu-byte file\n", path, n);
        exit(2);
    }
    fclose(f);
}

/* Replaces the file and waits until the bytes are on disk. */
static void write_durable(const char *path, const uint8_t *data, size_t n,
                          mode_t mode)
{
    int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, mode);
    if (fd < 0 || write(fd, data, n) != (ssize_t)n || fsync(fd) != 0 ||
        close(fd) != 0) {
        fprintf(stderr, "mesh-demo: cannot write %s\n", path);
        exit(2);
    }
}

static uint64_t read_counter(const char *path, uint64_t fallback)
{
    unsigned long long v = fallback;
    FILE *f = fopen(path, "r");
    if (f) {
        if (fscanf(f, "%llu", &v) != 1) {
            die("unreadable counter file");
        }
        fclose(f);
    }
    return v;
}

static void write_counter(const char *path, uint64_t v)
{
    char text[32];
    int n = snprintf(text, sizeof text, "%llu\n", (unsigned long long)v);
    write_durable(path, (const uint8_t *)text, (size_t)n, 0600);
}

/* Milliseconds that keep counting while the machine is suspended. */
static uint64_t clock_ms(void)
{
    struct timespec t;
#ifdef CLOCK_BOOTTIME
    clock_gettime(CLOCK_BOOTTIME, &t);
#else
    clock_gettime(CLOCK_MONOTONIC, &t);
#endif
    return (uint64_t)t.tv_sec * 1000u + (uint64_t)t.tv_nsec / 1000000u;
}

static int keygen(const char *name)
{
    uint8_t seed[MESH_SEED_SIZE];
    char path[512];

    if (mesh_crypto_random(seed, sizeof seed) != MESH_OK ||
        mesh_crypto_sign_public_key(own_pk, seed) != MESH_OK) {
        die("key generation failed");
    }
    snprintf(path, sizeof path, "%s.seed", name);
    write_durable(path, seed, sizeof seed, 0600);
    snprintf(path, sizeof path, "%s.pub", name);
    write_durable(path, own_pk, sizeof own_pk, 0644);
    mesh_crypto_wipe(seed, sizeof seed);
    printf("wrote %s.seed and %s.pub\n", name, name);
    return 0;
}

static int bind_udp(uint16_t port, struct sockaddr_in *local_out)
{
    struct sockaddr_in local = {0};
    socklen_t local_len = sizeof local;
    int fd = socket(AF_INET, SOCK_DGRAM, 0);

    local.sin_family = AF_INET;
    local.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    local.sin_port = htons(port);
    if (fd < 0 || bind(fd, (struct sockaddr *)&local, sizeof local) != 0 ||
        getsockname(fd, (struct sockaddr *)&local, &local_len) != 0) {
        die("cannot bind UDP socket");
    }
    *local_out = local;
    return fd;
}

static void encode_v4_path(uint8_t *out, uint32_t *out_len,
                           const uint8_t *socket_id,
                           const struct sockaddr_in *local,
                           const struct sockaddr_in *remote)
{
    uint8_t laddr[16] = {0}, raddr[16] = {0};

    memcpy(laddr, &local->sin_addr, 4);
    memcpy(raddr, &remote->sin_addr, 4);
    if (mesh_path_encode(out, out_len, socket_id, 1, 4, laddr,
                         ntohs(local->sin_port), raddr,
                         ntohs(remote->sin_port), NULL, 0) != MESH_OK) {
        die("cannot encode route");
    }
}

static void send_on_path(int fd, const uint8_t *d, uint32_t len,
                         const uint8_t *path, uint32_t path_len)
{
    mesh_path p;
    struct sockaddr_in to = {0};

    if (mesh_path_decode(path, path_len, &p) != MESH_OK || p.family != 4) {
        die("cannot decode outgoing route");
    }
    to.sin_family = AF_INET;
    memcpy(&to.sin_addr, p.remote, 4);
    to.sin_port = htons(p.remote_port);
    (void)sendto(fd, d, len, 0, (const struct sockaddr *)&to, sizeof to);
}

/* Parses "PEER.pub" or "PEER.pub@HOST:PORT". */
static void parse_peer(peer_slot *slot, const char *own_name, const char *spec)
{
    char copy[512];
    char *at, *colon;
    const char *base, *dot;
    size_t n;

    if (strlen(spec) >= sizeof copy) {
        die("peer specification too long");
    }
    strcpy(copy, spec);
    at = strchr(copy, '@');
    if (at) {
        *at++ = '\0';
        colon = strchr(at, ':');
        if (!colon) {
            die("expected HOST:PORT after @");
        }
        *colon++ = '\0';
        slot->initial.sin_family = AF_INET;
        slot->initial.sin_port = htons((uint16_t)atoi(colon));
        if (inet_pton(AF_INET, at, &slot->initial.sin_addr) != 1 ||
            slot->initial.sin_port == 0) {
            die("invalid IPv4 HOST:PORT");
        }
        slot->have_addr = 1;
    }
    read_exact(copy, slot->pk, sizeof slot->pk);
    base = strrchr(copy, '/');
    base = base ? base + 1 : copy;
    dot = strrchr(base, '.');
    n = dot ? (size_t)(dot - base) : strlen(base);
    if (n == 0 || n >= sizeof slot->label) {
        n = sizeof slot->label - 1;
    }
    memcpy(slot->label, base, n);
    slot->label[n] = '\0';
    snprintf(slot->seq_file, sizeof slot->seq_file, "%s-%s.seq", own_name,
             slot->label);
    snprintf(slot->floor_file, sizeof slot->floor_file, "%s-%s.floor", own_name,
             slot->label);
}

static int all_done(uint32_t count, int roam, int wait_roam, int roamed)
{
    int saw_roamer = 0;

    if (roam && !roamed) {
        return 0;
    }
    for (uint32_t i = 0; i < count; i++) {
        if (!peers[i].said || !peers[i].heard) {
            return 0;
        }
        if (roam && (!peers[i].migrated || !peers[i].post_said ||
                     !peers[i].post_heard)) {
            return 0;
        }
        if (peers[i].migrated && peers[i].post_heard && peers[i].post_said) {
            saw_roamer = 1;
        }
    }
    if (wait_roam && !saw_roamer) {
        return 0;
    }
    return 1;
}

static int first_round_done(uint32_t count)
{
    for (uint32_t i = 0; i < count; i++) {
        if (!peers[i].said || !peers[i].heard) {
            return 0;
        }
    }
    return 1;
}

static int run_hub(const char *name, uint16_t port, uint32_t count, int roam,
                   int wait_roam, uint64_t seconds)
{
    uint8_t seed[MESH_SEED_SIZE], boot[MESH_BOOT_ID_SIZE], socket_id[16];
    uint8_t path[MESH_PATH_MAX_SIZE], in[2048], out[MESH_UDP_CAP];
    uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160], event = 0;
    uint32_t path_len = 0, n = 0, pt_len = 0, reply_len = 0, which = 0;
    char file[512], message[64];
    struct sockaddr_in local = {0};
    int fd, roamed = 0;
    uint64_t now = clock_ms(), end = now + seconds * 1000u;

    snprintf(file, sizeof file, "%s.seed", name);
    read_exact(file, seed, sizeof seed);
    if (mesh_crypto_sign_public_key(own_pk, seed) != MESH_OK ||
        mesh_crypto_random(boot, sizeof boot) != MESH_OK ||
        mesh_crypto_random(socket_id, sizeof socket_id) != MESH_OK) {
        die("crypto backend failed");
    }
    fd = bind_udp(port, &local);
    mesh_node_init(&node, own_pk, boot, 128, 10, 1u << 20, now);
    mesh_pool_init(pool, POOL_SIZE);
    for (uint32_t i = 0; i < count; i++) {
        uint64_t floor = read_counter(peers[i].floor_file, 1);
        if (mesh_link_init(&links[i], seed, own_pk, peers[i].pk, floor) !=
            MESH_OK) {
            die("invalid peer public key");
        }
        if (links[i].local_is_a && !peers[i].have_addr) {
            die("side A needs HOST:PORT for its peer");
        }
        printf("%s -> %s: side %s, port %u\n", name, peers[i].label,
               links[i].local_is_a ? "A (starts)" : "B (answers)",
               (unsigned)ntohs(local.sin_port));
    }
    mesh_crypto_wipe(seed, sizeof seed);

    while (now < end && !all_done(count, roam, wait_roam, roamed)) {
        struct pollfd pfd = {fd, POLLIN, 0};

        if (roam && !roamed && first_round_done(count)) {
            /* Close the socket, bind a new ephemeral UDP port, and probe the
               new route on every active link before sending post-roam data. */
            close(fd);
            fd = bind_udp(0, &local);
            if (mesh_crypto_random(socket_id, sizeof socket_id) != MESH_OK) {
                die("crypto backend failed");
            }
            printf("%s: rebound socket to port %u\n", name,
                   (unsigned)ntohs(local.sin_port));
            for (uint32_t i = 0; i < count; i++) {
                mesh_path cur;
                struct sockaddr_in peer_addr = {0};
                if (mesh_link_route(&links[i], path, &path_len) != MESH_OK ||
                    mesh_path_decode(path, path_len, &cur) != MESH_OK) {
                    die("missing active route before roam");
                }
                peer_addr.sin_family = AF_INET;
                memcpy(&peer_addr.sin_addr, cur.remote, 4);
                peer_addr.sin_port = htons(cur.remote_port);
                encode_v4_path(path, &path_len, socket_id, &local, &peer_addr);
                if (mesh_link_probe_path(&links[i], path, path_len, now) !=
                    MESH_OK) {
                    die("cannot probe rebound route");
                }
            }
            roamed = 1;
            pfd.fd = fd;
        }

        for (uint32_t i = 0; i < count; i++) {
            if (mesh_link_connect_due(&links[i], now)) {
                uint64_t seq = read_counter(peers[i].seq_file, 1);
                write_counter(peers[i].seq_file, seq + 1);
                if (mesh_link_route(&links[i], path, &path_len) != MESH_OK) {
                    encode_v4_path(path, &path_len, socket_id, &local,
                                   &peers[i].initial);
                }
                if (mesh_link_connect(&links[i], seq, path, path_len, now) !=
                    MESH_OK) {
                    die("cannot start a handshake");
                }
            }
            while (mesh_link_poll_to(&links[i], out, &n, path, &path_len,
                                     now) == MESH_OK) {
                send_on_path(fd, out, n, path, path_len);
            }
        }

        if (poll(&pfd, 1, 20) > 0) {
            struct sockaddr_in src = {0};
            socklen_t src_len = sizeof src;
            ssize_t got = recvfrom(fd, in, sizeof in, 0,
                                   (struct sockaddr *)&src, &src_len);
            now = clock_ms();
            if (got > 0 && src.sin_family == AF_INET && src.sin_port != 0) {
                encode_v4_path(path, &path_len, socket_id, &local, &src);
                (void)mesh_hub_receive(&node, links, count, pool, POOL_SIZE, 4,
                                       in, (uint32_t)got, path, path_len, pt,
                                       sizeof pt, &pt_len, reply, &reply_len,
                                       &event, &which, now);
                if (reply_len) {
                    (void)sendto(fd, reply, reply_len, 0,
                                 (const struct sockaddr *)&src, sizeof src);
                }
                if (which < count) {
                    if (event == MESH_LINK_FLOOR) {
                        write_counter(peers[which].floor_file,
                                      links[which].floor);
                    } else if (event == MESH_LINK_CONNECTED) {
                        printf("%s: connected with %s\n", name,
                               peers[which].label);
                    } else if (event == MESH_LINK_MIGRATED) {
                        printf("%s: migrated route with %s\n", name,
                               peers[which].label);
                        peers[which].migrated = 1;
                    } else if (event == MESH_LINK_DATA) {
                        printf("%s: received from %s: \"%.*s\"\n", name,
                               peers[which].label, (int)pt_len,
                               (const char *)pt);
                        if (!peers[which].heard) {
                            peers[which].heard = 1;
                        } else {
                            peers[which].post_heard = 1;
                        }
                    }
                }
            }
        }

        now = clock_ms();
        for (uint32_t i = 0; i < count; i++) {
            if (!peers[i].said &&
                (!links[i].local_is_a || links[i].session.confirmed) &&
                mesh_link_route(&links[i], path, &path_len) == MESH_OK) {
                snprintf(message, sizeof message, "hello from %s, over mesh",
                         name);
                if (mesh_link_send(&links[i], out, sizeof out, &n,
                                   (const uint8_t *)message,
                                   (uint32_t)strlen(message), now) == MESH_OK) {
                    send_on_path(fd, out, n, path, path_len);
                    peers[i].said = 1;
                }
            } else if (roam && roamed && peers[i].migrated &&
                       !peers[i].post_said &&
                       mesh_link_route(&links[i], path, &path_len) == MESH_OK) {
                snprintf(message, sizeof message, "roamed from %s, over mesh",
                         name);
                if (mesh_link_send(&links[i], out, sizeof out, &n,
                                   (const uint8_t *)message,
                                   (uint32_t)strlen(message), now) == MESH_OK) {
                    send_on_path(fd, out, n, path, path_len);
                    peers[i].post_said = 1;
                }
            } else if (wait_roam && peers[i].migrated &&
                       peers[i].post_heard && !peers[i].post_said &&
                       mesh_link_route(&links[i], path, &path_len) == MESH_OK) {
                snprintf(message, sizeof message,
                         "welcome on new port from %s", name);
                if (mesh_link_send(&links[i], out, sizeof out, &n,
                                   (const uint8_t *)message,
                                   (uint32_t)strlen(message), now) == MESH_OK) {
                    send_on_path(fd, out, n, path, path_len);
                    peers[i].post_said = 1;
                }
            }
        }
    }

    /* Let any queued READY_ACK or PATH_RESPONSE drain briefly before exit. */
    for (int tail = 0; tail < 3; tail++) {
        struct pollfd pfd = {fd, POLLIN, 0};
        if (poll(&pfd, 1, 15) > 0) {
            struct sockaddr_in src = {0};
            socklen_t src_len = sizeof src;
            ssize_t got = recvfrom(fd, in, sizeof in, 0,
                                   (struct sockaddr *)&src, &src_len);
            now = clock_ms();
            if (got > 0 && src.sin_family == AF_INET && src.sin_port != 0) {
                encode_v4_path(path, &path_len, socket_id, &local, &src);
                (void)mesh_hub_receive(&node, links, count, pool, POOL_SIZE, 4,
                                       in, (uint32_t)got, path, path_len, pt,
                                       sizeof pt, &pt_len, reply, &reply_len,
                                       &event, &which, now);
                if (reply_len) {
                    (void)sendto(fd, reply, reply_len, 0,
                                 (const struct sockaddr *)&src, sizeof src);
                }
            }
        }
        for (uint32_t i = 0; i < count; i++) {
            while (mesh_link_poll_to(&links[i], out, &n, path, &path_len,
                                     now) == MESH_OK) {
                send_on_path(fd, out, n, path, path_len);
            }
        }
    }

    for (uint32_t i = 0; i < count; i++) {
        mesh_link_wipe(&links[i]);
    }
    close(fd);
    if (!all_done(count, roam, wait_roam, roamed)) {
        fprintf(stderr, "%s: incomplete exchange within %llu s\n", name,
                (unsigned long long)seconds);
        return 1;
    }
    return 0;
}

int main(int argc, char **argv)
{
    setvbuf(stdout, NULL, _IOLBF, 0);
    if (argc == 3 && strcmp(argv[1], "keygen") == 0) {
        return keygen(argv[2]);
    }
    /* Legacy 2-peer form: run NAME PEER.pub LOCAL_PORT HOST PORT [SECONDS] */
    if ((argc == 7 || argc == 8) && strcmp(argv[1], "run") == 0 &&
        strchr(argv[3], '.') != NULL && strchr(argv[3], '@') == NULL &&
        strchr(argv[5], '.') != NULL) {
        char spec[512];
        snprintf(spec, sizeof spec, "%s@%s:%s", argv[3], argv[5], argv[6]);
        memset(peers, 0, sizeof peers);
        parse_peer(&peers[0], argv[2], spec);
        return run_hub(argv[2], (uint16_t)atoi(argv[4]), 1, 0, 0,
                       argc == 8 ? (uint64_t)atoi(argv[7]) : 15);
    }
    /* Multi-peer form: run [--roam|--wait-roam] NAME LOCAL_PORT PEER.pub[@HOST:PORT] ... */
    if (argc >= 5 && strcmp(argv[1], "run") == 0) {
        int argi = 2, roam = 0, wait_roam = 0;
        const char *name;
        uint16_t port;
        uint32_t count = 0;

        if (strcmp(argv[argi], "--roam") == 0) {
            roam = 1;
            argi++;
        } else if (strcmp(argv[argi], "--wait-roam") == 0) {
            wait_roam = 1;
            argi++;
        }
        if (argc - argi < 3) {
            die("expected NAME LOCAL_PORT PEER.pub[@HOST:PORT] ...");
        }
        name = argv[argi++];
        port = (uint16_t)atoi(argv[argi++]);
        memset(peers, 0, sizeof peers);
        while (argi < argc) {
            if (count >= MAX_PEERS) {
                die("too many peers");
            }
            parse_peer(&peers[count++], name, argv[argi++]);
        }
        return run_hub(name, port, count, roam, wait_roam, 15);
    }
    fprintf(stderr,
            "usage: mesh-demo keygen NAME\n"
            "       mesh-demo run [--roam] NAME LOCAL_PORT PEER.pub[@HOST:PORT] ...\n");
    return 2;
}
