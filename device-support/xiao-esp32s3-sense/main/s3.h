#pragma once
// Copies finished store files to an S3 bucket (normfs-lite/lib/nl_s3.c): all queues but the pictures. Off until it has settings, page /s3 on port 80.
// The settings with the secret key lie in the chip's flash, not on the card.
#include "nl_s3.h"
struct config_s3;
void s3_start(struct nl_store *store, const struct config_s3 *c);                 // after card_start. When station.yaml has the settings, they count and not the saved ones
struct s3_view { bool on, file; struct nl_s3_config cfg; uint32_t files, already, errors, stack; uint64_t bytes, left; char problem[120]; };
void s3_look(struct s3_view *v);                         // without the secret key
// NULL: saved and in use, else what is wrong. An empty secret keeps the old one; forget deletes all. The caller's stack must be internal RAM.
const char *s3_set(struct nl_s3_config *c, bool on, bool forget);
