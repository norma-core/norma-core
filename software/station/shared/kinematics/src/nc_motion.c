#include "nc_motion.h"
#include "nc_internal.h"
#include <float.h>

#define SEARCH_STEPS 16
#define MAX_SAMPLES 200000u
/* Absolute and relative allowances for rounding and near-rigid transforms. */
#define MARGIN 1e-5
#define RELATIVE_MARGIN 1e-5

typedef struct {
    const nc_shape *shape;
    nc_pose world;
} placed_shape;

/* Point of the shape with the smallest projection on a unit direction. */
static void lowest_point(const placed_shape *s, const double d[3], double out[3]) {
    const nc_shape *shape = s->shape;
    const double *r = s->world.r;
    double l[3], p[3] = {0.0, 0.0, 0.0};
    for (int i = 0; i < 3; i++)
        l[i] = r[i] * d[0] + r[3 + i] * d[1] + r[6 + i] * d[2];
    switch (shape->kind) {
    case NC_SPHERE:
    case NC_CAPSULE: {
        const double *end = shape->kind == NC_CAPSULE && nc_dot(l, shape->b) < nc_dot(l, shape->a)
                                ? shape->b
                                : shape->a;
        for (int i = 0; i < 3; i++)
            p[i] = end[i] - shape->radius * l[i];
        break;
    }
    case NC_BOX:
        for (int i = 0; i < 3; i++)
            p[i] = l[i] > 0.0 ? -shape->half_extents[i] : shape->half_extents[i];
        break;
    case NC_CYLINDER: {
        const double radial = sqrt(l[0] * l[0] + l[1] * l[1]);
        if (radial > 0.0) {
            p[0] = -shape->radius * l[0] / radial;
            p[1] = -shape->radius * l[1] / radial;
        }
        p[2] = l[2] > 0.0 ? -shape->half_extents[2] : shape->half_extents[2];
        break;
    }
    default: {
        const double(*v)[3] = shape->mesh.vertices;
        double best = DBL_MAX;
        uint32_t index = 0;
        for (uint32_t i = 0; i < shape->mesh.vertex_count; i++) {
            const double value = l[0] * v[i][0] + l[1] * v[i][1] + l[2] * v[i][2];
            if (value < best) {
                best = value;
                index = i;
            }
        }
        for (int i = 0; i < 3; i++)
            p[i] = v[index][i];
    }
    }
    for (int i = 0; i < 3; i++)
        out[i] = r[3 * i] * p[0] + r[3 * i + 1] * p[1] + r[3 * i + 2] * p[2] + s->world.p[i];
}

/* Gap between the projections of a and b on a unit direction. Positive values bound
 * the distance from below. Also returns the point of a - b that defines it. */
static double projected_gap(const placed_shape *a, const placed_shape *b, const double d[3],
                            double w[3]) {
    const double opposite[3] = {-d[0], -d[1], -d[2]};
    double p[3], q[3];
    lowest_point(a, d, p);
    lowest_point(b, opposite, q);
    for (int i = 0; i < 3; i++)
        w[i] = p[i] - q[i];
    return nc_dot(d, w);
}

/* Search for a direction with a large gap. The direction is also the starting guess. */
static double distance_bound(const placed_shape *a, const placed_shape *b, double direction[3]) {
    double d[3] = {direction[0], direction[1], direction[2]}, v[3] = {0.0, 0.0, 0.0};
    double best = -DBL_MAX;
    for (int step = 0; step < SEARCH_STEPS; step++) {
        const double length = nc_norm(d);
        double w[3], gap;
        if (!(length > 1e-9))
            break;
        for (int i = 0; i < 3; i++)
            d[i] /= length;
        gap = projected_gap(a, b, d, w);
        if (gap > best) {
            best = gap;
            for (int i = 0; i < 3; i++)
                direction[i] = d[i];
        }
        if (step == 0) {
            for (int i = 0; i < 3; i++)
                v[i] = w[i];
        } else {
            /* Move v to the point closest to the origin on the segment from v to w. */
            double e[3], squared, t;
            for (int i = 0; i < 3; i++)
                e[i] = w[i] - v[i];
            squared = nc_dot(e, e);
            if (!(squared > 1e-18))
                break;
            t = nc_clamp(-nc_dot(v, e) / squared, 0.0, 1.0);
            for (int i = 0; i < 3; i++)
                v[i] += t * e[i];
        }
        if (best > 0.0 && best > 0.6 * nc_norm(v))
            break;
        for (int i = 0; i < 3; i++)
            d[i] = v[i];
    }
    return best;
}

/* Estimate of the overlap as a negative gap, over directions fixed to each shape. This
 * includes the face normals of boxes, so the depth below a table is exact. */
static double overlap(const placed_shape *a, const placed_shape *b) {
    double best = -DBL_MAX;
    for (int k = 0; k < 54; k++) {
        const int code = k % 27;
        const double *r = k < 27 ? a->world.r : b->world.r;
        const double l[3] = {code % 3 - 1, code / 3 % 3 - 1, code / 9 - 1};
        const double length = nc_norm(l);
        double d[3], w[3];
        if (code == 13)
            continue;
        for (int i = 0; i < 3; i++)
            d[i] = nc_dot(r + 3 * i, l) / length;
        best = fmax(best, projected_gap(a, b, d, w));
    }
    return best;
}

/* Largest distance from the link frame to a point of the shape. */
static double link_extent(const nc_shape *s) {
    const double(*points)[3] = s->mesh.vertices;
    const double ends[2][3] = {{s->a[0], s->a[1], s->a[2]}, {s->b[0], s->b[1], s->b[2]}};
    uint32_t count = s->mesh.vertex_count;
    double extent = 0.0, radius = 0.0;
    if (s->kind == NC_BOX)
        return nc_norm(s->local.p) + nc_norm(s->half_extents);
    if (s->kind == NC_CYLINDER)
        return nc_norm(s->local.p) + s->radius + s->half_extents[2];
    if (s->kind == NC_SPHERE || s->kind == NC_CAPSULE) {
        points = ends;
        count = s->kind == NC_CAPSULE ? 2 : 1;
        radius = s->radius;
    }
    for (uint32_t i = 0; i < count; i++) {
        double p[3];
        for (int k = 0; k < 3; k++)
            p[k] = nc_dot(s->local.r + 3 * k, points[i]) + s->local.p[k];
        extent = fmax(extent, nc_dot(p, p));
    }
    return sqrt(extent) + radius;
}

/* Upper bound on the travel of any point of the shape relative to a lower link. */
static double relative_travel(const nc_model *m, int32_t base, int32_t link, double extent,
                              const double *start, const double *goal) {
    double travel = 0.0;
    for (int32_t j = link; j > base; j--) {
        const double change = fabs(goal[j] - start[j]);
        if (m->joints[j].kind == NC_PRISMATIC) {
            travel += change;
            extent += fmax(fabs(start[j]), fabs(goal[j]));
        } else {
            travel += change * extent;
        }
        extent += nc_norm(m->joints[j].origin.p);
    }
    return travel * (1.0 + RELATIVE_MARGIN);
}

static void place(const nc_shape *s, const nc_ik_workspace *w, placed_shape *out) {
    out->shape = s;
    if (s->link < 0)
        out->world = s->local;
    else
        nc_compose(&w->links[s->link], &s->local, &out->world);
}

static nc_motion_status check_pair(const nc_model *m, const nc_scene *scene, uint32_t index,
                                   const double *start, const double *goal, nc_ik_workspace *k,
                                   nc_collision_workspace *g, nc_motion_result *out) {
    const nc_collision_pair *pair = &scene->pairs[index];
    const nc_shape *a = &scene->shapes[pair->a], *b = &scene->shapes[pair->b];
    const nc_scene single = {scene->shapes, scene->shape_count, pair, 1};
    const double extent_a = link_extent(a), extent_b = link_extent(b);
    const double margin = MARGIN + RELATIVE_MARGIN * (extent_a + extent_b);
    const double travel = a->link < b->link
                              ? relative_travel(m, a->link, b->link, extent_b, start, goal)
                              : relative_travel(m, b->link, a->link, extent_a, start, goal);
    double direction[3] = {0.0, 0.0, 1.0}, s = 0.0, least_overlap = 0.0;
    int contact = 0;
    /* Without relative motion, the goal check covers the whole motion. */
    if (travel == 0.0)
        return NC_MOTION_CLEAR;
    out->pair = index;
    for (uint32_t sample = 0; sample < MAX_SAMPLES; sample++) {
        double q[NC_IK_MAX_DOF] = {0.0}, free_travel;
        placed_shape pa, pb;
        out->fraction = s;
        for (uint32_t i = 0; i < m->count; i++)
            q[i] = nc_clamp(start[i] + (goal[i] - start[i]) * s, fmin(start[i], goal[i]),
                            fmax(start[i], goal[i]));
        if (!nc_fk(m, q, k))
            return NC_MOTION_INVALID;
        place(a, k, &pa);
        place(b, k, &pb);
        free_travel = distance_bound(&pa, &pb, direction) - margin;
        if (free_travel > 0.0) {
            contact = 0;
        } else {
            out->collision = nc_scene_check(m, &single, q, k, g, NULL);
            if (out->collision == NC_COLLISION_INVALID)
                return NC_MOTION_INVALID;
            if (out->collision == NC_COLLISION_CLEAR) {
                contact = 0;
            } else {
                const double depth = overlap(&pa, &pb);
                if (sample == 0) {
                    contact = 1;
                    least_overlap = depth;
                }
                if (!contact || !(depth >= -NC_MOTION_START_OVERLAP) ||
                    !(depth >= least_overlap - 0.5 * NC_MOTION_RESOLUTION))
                    return NC_MOTION_BLOCKED;
                least_overlap = fmax(least_overlap, depth);
            }
        }
        if (!(free_travel >= NC_MOTION_RESOLUTION)) {
            free_travel = NC_MOTION_RESOLUTION;
            out->sampled++;
        }
        s += free_travel / travel;
        if (s >= 1.0)
            return NC_MOTION_CLEAR;
    }
    out->collision = NC_COLLISION_INDETERMINATE;
    return NC_MOTION_BLOCKED;
}

nc_motion_status nc_motion_check(const nc_model *m, const nc_scene *scene,
                                 const double start[NC_IK_MAX_DOF],
                                 const double goal[NC_IK_MAX_DOF], nc_ik_workspace *k,
                                 nc_collision_workspace *g, nc_motion_result *out) {
    if (!out)
        return NC_MOTION_INVALID;
    *out = (nc_motion_result){1.0, UINT32_MAX, NC_COLLISION_INVALID, 0};
    if (!nc_model_valid(m) || !nc_configuration_valid(m, start))
        return NC_MOTION_INVALID;
    /* A clear goal also shows that every shape in a pair is valid and supported. */
    out->collision = nc_scene_check(m, scene, goal, k, g, &out->pair);
    if (out->collision != NC_COLLISION_CLEAR)
        return out->collision == NC_COLLISION_INVALID ? NC_MOTION_INVALID : NC_MOTION_BLOCKED;
    for (uint32_t i = 0; i < scene->pair_count; i++) {
        const nc_motion_status status = check_pair(m, scene, i, start, goal, k, g, out);
        if (status != NC_MOTION_CLEAR)
            return status;
    }
    out->fraction = 1.0;
    out->pair = UINT32_MAX;
    out->collision = NC_COLLISION_CLEAR;
    return NC_MOTION_CLEAR;
}
