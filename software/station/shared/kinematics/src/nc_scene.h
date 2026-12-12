#ifndef NC_SCENE_H
#define NC_SCENE_H
#include "nc_internal.h"

/* Definitions shared by the contracts of nc_scene_check and its callers. This file contains no
   executable code, lemmas or axioms. */

/* Shapes and projections. The certificate takes the pose as a value, so it survives reuse of
   the pose buffers. */
/*@ predicate readable_convex_vertices{L}(nc_shape *s) =
        s->mesh.vertices != \null && 1 <= s->mesh.vertex_count <= 65536 &&
        (\forall integer row; 0 <= row < s->mesh.vertex_count ==>
            \valid_read(s->mesh.vertices[row]+(0..2)) &&
            \initialized(s->mesh.vertices[row]+(0..2)));
    logic real represented_dot{L}(double *a,double *b) =
        (real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2];
    logic real represented_norm{L}(double *a) = \sqrt(represented_dot(a,a));
    predicate shape_radius_covers{L}(nc_shape *s,real radius) =
      0 <= radius &&
      (s->kind == NC_BOX ==> represented_norm(s->half_extents+0) <= radius) &&
      (s->kind == NC_CYLINDER ==>
          \sqrt((real)s->radius*s->radius+
              (real)s->half_extents[2]*s->half_extents[2]) <= radius) &&
      (s->kind == NC_SPHERE || s->kind == NC_CAPSULE ==>
          represented_norm(s->a+0)+(real)s->radius <= radius) &&
      (s->kind == NC_CAPSULE ==> represented_norm(s->b+0)+(real)s->radius <= radius) &&
      (s->kind == NC_CONVEX ==>
          (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
            represented_norm(s->mesh.vertices[j]+0) <= radius));
    logic real project_components{L}(double *a,real x,real y,real z) =
        (real)a[0]*x + (real)a[1]*y + (real)a[2]*z;
    logic real component_square_sum(real x,real y,real z) =
        x*x + y*y + z*z;
    predicate nominal_projection_covers{L}(nc_shape *s,real x,real y,real z,real upper) =
        (s->kind == NC_BOX ==>
            (real)s->half_extents[0]*\abs(x) + (real)s->half_extents[1]*\abs(y) +
                (real)s->half_extents[2]*\abs(z) <= upper) &&
        (s->kind == NC_CYLINDER ==>
            (real)s->radius*\sqrt(x*x+y*y) + (real)s->half_extents[2]*\abs(z) <= upper) &&
        (s->kind == NC_SPHERE || s->kind == NC_CAPSULE ==>
            project_components(s->a+0,x,y,z) +
                (real)s->radius*\sqrt(component_square_sum(x,y,z)) <= upper) &&
        (s->kind == NC_CAPSULE ==>
            project_components(s->b+0,x,y,z) +
                (real)s->radius*\sqrt(component_square_sum(x,y,z)) <= upper) &&
        (s->kind == NC_CONVEX ==>
            (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
                project_components(s->mesh.vertices[j]+0,x,y,z) <= upper));
    logic real pose_column_projection(nc_pose t,integer k,real ux,real uy,real uz) =
        (real)t.r[k]*ux+(real)t.r[3+k]*uy+(real)t.r[6+k]*uz;
    logic real pose_column_error_sum(nc_pose t,real ux,real uy,real uz,real x,real y,real z) =
        \abs(x-pose_column_projection(t,0,ux,uy,uz)) +
        \abs(y-pose_column_projection(t,1,ux,uy,uz)) +
        \abs(z-pose_column_projection(t,2,ux,uy,uz));
    logic real pose_value_row_inner(nc_pose t,integer i,integer j) =
        (real)t.r[3*i]*t.r[3*j]+(real)t.r[3*i+1]*t.r[3*j+1]+(real)t.r[3*i+2]*t.r[3*j+2];
    logic real pose_value_determinant(nc_pose t) =
        (real)t.r[0]*((real)t.r[4]*t.r[8]-(real)t.r[5]*t.r[7]) +
        (real)t.r[1]*((real)t.r[5]*t.r[6]-(real)t.r[3]*t.r[8]) +
        (real)t.r[2]*((real)t.r[3]*t.r[7]-(real)t.r[4]*t.r[6]);
    logic real pose_value_projection(nc_pose t,real ux,real uy,real uz) =
        (real)t.p[0]*ux+(real)t.p[1]*uy+(real)t.p[2]*uz;
    predicate projection_value_terms{L}(nc_shape *s,nc_pose t,real ux,real uy,real uz,
      real rotation_error,real position_error,real upper,real radius,
      real x,real y,real z,real u_norm,real dot_error,real polar_error,
      real nominal,real translation) =
        0 <= rotation_error && 0 <= position_error &&
        0 <= u_norm && 0 <= dot_error && 0 <= polar_error &&
        shape_radius_covers(s,radius) &&
        nominal_projection_covers(s,x,y,z,nominal) &&
        component_square_sum(ux,uy,uz) <= u_norm*u_norm &&
        pose_column_error_sum(t,ux,uy,uz,x,y,z) <= dot_error &&
        (\forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
            4*\abs(pose_value_row_inner(t,i,j)-(i == j ? 1 : 0)) <= polar_error) &&
        pose_value_determinant(t) > 0 &&
        pose_value_projection(t,ux,uy,uz) <= translation &&
        nominal + translation +
            radius*((polar_error+rotation_error)*u_norm+dot_error) +
            position_error*u_norm <= upper;
    predicate projection_value_certificate{L}(nc_shape *s,nc_pose t,real ux,real uy,real uz,
      real rotation_error,real position_error,real upper,real radius) =
        \exists real x,y,z,u_norm,dot_error,polar_error,nominal,translation;
          projection_value_terms(s,t,ux,uy,uz,rotation_error,position_error,upper,radius,
              x,y,z,u_norm,dot_error,polar_error,nominal,translation);
*/

/* Shape parameters that shape_valid accepts. */
/*@ predicate shape_extent(double v) = \is_finite(v) && 0 <= v <= 1e6;
    predicate shape_coordinate_vector{L}(double *v) =
        \is_finite(v[0]) && -1e6 <= v[0] <= 1e6 &&
        \is_finite(v[1]) && -1e6 <= v[1] <= 1e6 &&
        \is_finite(v[2]) && -1e6 <= v[2] <= 1e6;
    predicate shape_parameters_numeric{L}(nc_shape *s) =
        ((s->kind == NC_SPHERE || s->kind == NC_CAPSULE) &&
            shape_coordinate_vector(s->a+0) && shape_coordinate_vector(s->b+0) &&
            shape_extent(s->radius)) ||
        (s->kind == NC_BOX &&
            (\forall integer j; 0 <= j < 3 ==> shape_extent(s->half_extents[j]))) ||
        (s->kind == NC_CYLINDER && shape_extent(s->radius) && shape_extent(s->half_extents[2])) ||
        (s->kind == NC_CONVEX &&
            (\forall integer row; 0 <= row < s->mesh.vertex_count ==>
                shape_coordinate_vector(s->mesh.vertices[row]+0)));
    predicate shape_parameters_valid{L}(nc_shape *s) =
        shape_parameters_numeric(s) &&
        (s->kind == NC_CONVEX ==> readable_convex_vertices(s));
*/

/* Evidence for one placed shape. The pose is a value because the next pair reuses the buffers.
   World shapes use their stored pose. Attached shapes compose the link computed by forward
   kinematics with the local pose, and the two allowances bound the error of that chain. */
/*@ predicate scene_placement{L}(nc_model *m,double *q,nc_ik_workspace *w,nc_shape *s,
        nc_pose t,real rotation,real position) =
        pose_quality(&s->local) &&
        (s->link == -1 || 0 <= s->link < m->count) &&
        (s->link == -1 ==> fk_trace_equal(s->local,t) && rotation == 0 && position == 0) &&
        (s->link != -1 ==> fk_trace_compose(w->links[s->link],s->local,t) &&
          budget_trace_complete(m,q,s->link+1,&s->local,rotation,position));
    predicate pair_value_separated{L}(nc_shape *a,nc_pose ta,nc_shape *b,nc_pose tb,
        real ar,real ap,real br,real bp) =
        \exists real ux,uy,uz,upper_a,radius_a,upper_b,radius_b;
          projection_value_certificate(a,ta,ux,uy,uz,ar,ap,upper_a,radius_a) &&
          projection_value_certificate(b,tb,-ux,-uy,-uz,br,bp,upper_b,radius_b) &&
          upper_a+upper_b < 0;
    predicate shapes_certified{L}(nc_model *m,double *q,nc_ik_workspace *w,nc_shape *a,nc_shape *b) =
        \exists nc_pose ta,tb; \exists real ar,ap,br,bp;
          scene_placement(m,q,w,a,ta,ar,ap) && scene_placement(m,q,w,b,tb,br,bp) &&
          pair_value_separated(a,ta,b,tb,ar,ap,br,bp);
    predicate scene_pair_certified{L}(nc_model *m,double *q,nc_ik_workspace *w,nc_scene *scene,
        integer i) =
        scene->pairs[i].a < scene->shape_count && scene->pairs[i].b < scene->shape_count &&
        scene->pairs[i].a != scene->pairs[i].b &&
        shapes_certified(m,q,w,&scene->shapes[scene->pairs[i].a],&scene->shapes[scene->pairs[i].b]);
*/

/* Memory layout that a scene query needs. */
/*@ predicate scene_local_pose{L}(nc_shape *s) =
        \valid_read(s) && \initialized(s) && \initialized(&s->local) &&
        \initialized(s->local.r+(0..8)) && \initialized(s->local.p+(0..2)) &&
        \separated(&s->local+(..),&__fc_errno);
    predicate scene_operand{L}(nc_shape *s,nc_collision_workspace *g) =
        scene_local_pose(s) && \separated(s,&__fc_errno) && \separated(s,g) &&
        (s->kind == NC_CONVEX && s->mesh.vertices != \null && 1 <= s->mesh.vertex_count <= 65536 ==>
          readable_convex_vertices(s)) &&
        (s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \separated(s->mesh.vertices[j]+(0..2),&__fc_errno) &&
          \separated(s->mesh.vertices[j]+(0..2),g)));
    predicate scene_buffers{L}(nc_model *m,double *q,nc_ik_workspace *w,nc_collision_workspace *g) =
        \valid(g) && \separated(g,&__fc_errno) && \separated(g,m) && \separated(g,w) &&
        \separated(g,q+(0..15));
    predicate scene_layout{L}(nc_scene *scene,nc_collision_workspace *g) =
        \valid_read(scene) && \initialized(scene) && \separated(scene,g) &&
        (scene->shape_count > 0 ==> \valid_read(scene->shapes+(0..scene->shape_count-1))) &&
        (\forall integer j; 0 <= j < scene->shape_count ==> scene_operand(&scene->shapes[j],g)) &&
        (scene->pair_count > 0 ==> \valid_read(scene->pairs+(0..scene->pair_count-1))) &&
        (\forall integer j; 0 <= j < scene->pair_count ==> \initialized(&scene->pairs[j]) &&
          \separated(&scene->pairs[j],g));
    predicate scene_shape_apart{L}(nc_shape *s,nc_ik_workspace *w,uint32_t *index) =
      \separated(s,w) && (s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(s->mesh.vertices[j]+(0..2),w))) && (index == \null || \separated(s,index));
    predicate scene_apart{L}(nc_scene *scene,nc_ik_workspace *w,uint32_t *index) =
      \separated(scene,w) && (index == \null || \separated(scene,index)) &&
      (\forall integer j; 0 <= j < scene->shape_count ==>
        scene_shape_apart(&scene->shapes[j],w,index)) &&
      (\forall integer j; 0 <= j < scene->pair_count ==> \separated(&scene->pairs[j],w) &&
        (index == \null || \separated(&scene->pairs[j],index)));
    predicate scene_sizes{L}(nc_scene *scene) =
      scene->shape_count <= 1024 && scene->pair_count <= 65536 &&
      (scene->shape_count > 0 ==> scene->shapes != \null) &&
      (scene->pair_count > 0 ==> scene->pairs != \null);
*/
#endif
