/* Two processes, one UDP socket each, one mesh link between them.

     mesh-demo keygen NAME
         writes NAME.seed (secret) and NAME.pub
     mesh-demo run NAME PEER.pub LOCAL_PORT PEER_HOST PEER_PORT [SECONDS]
         connects to the peer, sends one message, prints what arrives, and
         exits with 0 once it has received the peer's message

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

static mesh_node node;
static mesh_link link_;
static uint8_t own_pk[MESH_PK_SIZE], peer_pk[MESH_PK_SIZE];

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
static void write_durable(const char *path, const uint8_t *data, size_t n, mode_t mode)
{
    int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, mode);
    if (fd < 0 || write(fd, data, n) != (ssize_t)n || fsync(fd) != 0 || close(fd) != 0) {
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

static int run(const char *name, const char *peer_pub, const char *local_port,
               const char *peer_host, const char *peer_port, uint64_t seconds)
{
    uint8_t seed[MESH_SEED_SIZE], boot[MESH_BOOT_ID_SIZE], socket_id[16];
    uint8_t path[MESH_PATH_MAX_SIZE], in[2048], out[MESH_UDP_CAP];
    uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160], event;
    uint32_t path_len = 0, n = 0, pt_len = 0, reply_len = 0;
    char file[512], seq_file[512], floor_file[512], message[64];
    struct sockaddr_in local = {0}, peer = {0};
    socklen_t local_len = sizeof local;
    int fd, said = 0, heard = 0;
    uint64_t now = clock_ms(), end = now + seconds * 1000u;

    snprintf(file, sizeof file, "%s.seed", name);
    read_exact(file, seed, sizeof seed);
    read_exact(peer_pub, peer_pk, sizeof peer_pk);
    snprintf(seq_file, sizeof seq_file, "%s.seq", name);
    snprintf(floor_file, sizeof floor_file, "%s.floor", name);
    if (mesh_crypto_sign_public_key(own_pk, seed) != MESH_OK ||
        mesh_crypto_random(boot, sizeof boot) != MESH_OK ||
        mesh_crypto_random(socket_id, sizeof socket_id) != MESH_OK) {
        die("crypto backend failed");
    }

    local.sin_family = AF_INET;
    local.sin_port = htons((uint16_t)atoi(local_port));
    peer.sin_family = AF_INET;
    peer.sin_port = htons((uint16_t)atoi(peer_port));
    if (inet_pton(AF_INET, peer_host, &peer.sin_addr) != 1) {
        die("peer host must be an IPv4 address");
    }
    fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0 || bind(fd, (struct sockaddr *)&local, sizeof local) != 0 ||
        connect(fd, (struct sockaddr *)&peer, sizeof peer) != 0 ||
        getsockname(fd, (struct sockaddr *)&local, &local_len) != 0) {
        die("cannot set up the socket");
    }
    /* The route as this side sees it. Interface 1 stands in for a lookup. */
    if (mesh_path_encode(path, &path_len, socket_id, 1, 4, (const uint8_t *)&local.sin_addr,
                         ntohs(local.sin_port), (const uint8_t *)&peer.sin_addr,
                         ntohs(peer.sin_port), NULL, 0) != MESH_OK) {
        die("cannot describe the route");
    }

    mesh_node_init(&node, own_pk, boot, 64, 20, 1u << 20, now);
    if (mesh_link_init(&link_, seed, own_pk, peer_pk, read_counter(floor_file, 1)) != MESH_OK) {
        die("the peer key is our own");
    }
    mesh_crypto_wipe(seed, sizeof seed);
    /* A DATA record carries 15 to 1038 bytes; the link does not look inside. */
    snprintf(message, sizeof message, "hello from %s, over mesh", name);
    printf("%s: side %s, port %s\n", name, link_.local_is_a ? "A (starts)" : "B (answers)",
           local_port);

    while (now < end && !(said && heard)) {
        struct pollfd p = {fd, POLLIN, 0};

        if (mesh_link_connect_due(&link_, now)) {
            /* The sequence number is on disk before it is used. */
            uint64_t seq = read_counter(seq_file, 1);
            write_counter(seq_file, seq + 1);
            if (mesh_link_connect(&link_, seq, path, path_len, now) != MESH_OK) {
                die("cannot start a handshake");
            }
        }
        while (mesh_link_poll(&link_, out, &n, now) == MESH_OK) {
            (void)send(fd, out, n, 0);
        }
        if (poll(&p, 1, 20) > 0) {
            ssize_t got = recv(fd, in, sizeof in, 0);
            now = clock_ms();
            if (got > 0 && mesh_link_receive(&node, &link_, in, (uint32_t)got, path, path_len,
                                             pt, sizeof pt, &pt_len, reply, &reply_len,
                                             &event, now) == MESH_OK) {
                if (event == MESH_LINK_FLOOR) {
                    write_counter(floor_file, link_.floor);
                } else if (event == MESH_LINK_CONNECTED) {
                    printf("%s: connected\n", name);
                } else if (event == MESH_LINK_DATA) {
                    printf("%s: received \"%.*s\"\n", name, (int)pt_len, (const char *)pt);
                    heard = 1;
                }
                if (reply_len) {
                    (void)send(fd, reply, reply_len, 0);
                }
            }
        }
        now = clock_ms();
        /* Side A waits until the peer has confirmed the session, so that the
           message cannot overtake READY. */
        if (!said && (!link_.local_is_a || link_.session.confirmed) &&
            mesh_link_send(&link_, out, sizeof out, &n, (const uint8_t *)message,
                           (uint32_t)strlen(message), now) == MESH_OK) {
            (void)send(fd, out, n, 0);
            said = 1;
        }
    }
    mesh_link_wipe(&link_);
    close(fd);
    if (!(said && heard)) {
        fprintf(stderr, "%s: no exchange within %llu s\n", name, (unsigned long long)seconds);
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
    if ((argc == 7 || argc == 8) && strcmp(argv[1], "run") == 0) {
        return run(argv[2], argv[3], argv[4], argv[5], argv[6],
                   argc == 8 ? (uint64_t)atoi(argv[7]) : 15);
    }
    fprintf(stderr, "usage: mesh-demo keygen NAME\n"
                    "       mesh-demo run NAME PEER.pub LOCAL_PORT PEER_HOST PEER_PORT [SECONDS]\n");
    return 2;
}
