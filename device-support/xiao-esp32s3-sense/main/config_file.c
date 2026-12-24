#include "config_file.h"
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include "card.h"
#include "esp_attr.h"
#include "esp_log.h"

#define FILE_ "/sd/station.yaml"
static const char *TAG = "config";
static EXT_RAM_BSS_ATTR struct config now, tried;
static char problem[140];

const struct config *config_now(void) { return &now; }
const char *config_problem(void) { return problem; }

static bool put(const char *text, size_t n)
{
    FILE *f = fopen(FILE_ ".new", "wb");
    if (!f) return false;
    bool ok = fwrite(text, 1, n, f) == n && fflush(f) == 0 && fsync(fileno(f)) == 0;
    ok = fclose(f) == 0 && ok;
    if (ok) { unlink(FILE_); ok = rename(FILE_ ".new", FILE_) == 0; }
    if (!ok) unlink(FILE_ ".new");
    return ok;
}

void config_load(void)
{
    static EXT_RAM_BSS_ATTR char text[CONFIG_MAX + 1];
    char why[100];
    struct stat st;
    config_parse(config_default, strlen(config_default), &now, why, sizeof why);
    if (!card_info().ok) { snprintf(problem, sizeof problem, "no card: defaults"); ESP_LOGW(TAG, "%s", problem); return; }
    if (stat(FILE_, &st) != 0 && errno == ENOENT) rename(FILE_ ".new", FILE_);     // the power went between the two steps of put()
    FILE *f = fopen(FILE_, "rb");
    if (!f) {
        if (errno != ENOENT) snprintf(problem, sizeof problem, "station.yaml cannot be read: defaults");
        else if (!put(config_default, strlen(config_default))) snprintf(problem, sizeof problem, "station.yaml cannot be written: defaults");
        else ESP_LOGI(TAG, "station.yaml written, with the defaults");
        if (*problem) ESP_LOGE(TAG, "%s", problem);
        return;
    }
    size_t n = fread(text, 1, sizeof text, f);
    bool ok = !ferror(f);
    fclose(f);
    if (!ok) snprintf(why, sizeof why, "cannot be read");
    else if (n > CONFIG_MAX) { ok = false; snprintf(why, sizeof why, "larger than %d bytes", CONFIG_MAX); }
    else ok = config_parse(text, n, &tried, why, sizeof why);
    memset(text, 0, sizeof text);                        // it may hold keys
    if (ok) now = tried;
    memset(&tried, 0, sizeof tried);
    if (ok) { ESP_LOGI(TAG, "station.yaml read"); return; }
    snprintf(problem, sizeof problem, "station.yaml: %s; defaults", why);          // the real station would not start: here nobody could mend it over Wi-Fi then
    ESP_LOGE(TAG, "%s", problem);
}

bool config_save(const char *text, size_t n, char *why, size_t cap)
{
    static EXT_RAM_BSS_ATTR struct config c;             // only the web task comes here
    bool ok = config_parse(text, n, &c, why, cap);
    memset(&c, 0, sizeof c);
    if (!ok) return false;
    if (card_info().ok && put(text, n)) return true;
    snprintf(why, cap, "not written");
    return false;
}
