#include "nc_internal.h"

/*@ predicate support_vector_bounded{L}(double *v,real bound) =
      \is_finite(v[0]) && -bound <= v[0] <= bound &&
      \is_finite(v[1]) && -bound <= v[1] <= bound &&
      \is_finite(v[2]) && -bound <= v[2] <= bound;
*/

/*@ requires \valid_read(input+(0..2)) && \initialized(input+(0..2));
    requires \valid(out+(0..2));
    requires out == input || \separated(out+(0..2),input+(0..2));
    requires support_vector_bounded((double*)input,1e100);
    terminates \true; exits \false; assigns out[0..2];
    ensures copy_ready: \initialized(out+(0..2));
    ensures copy_unwritten_point:
      \forall double *row; \valid_read{Pre}(row+(0..2)) &&
        \initialized{Pre}(row+(0..2)) && support_vector_bounded{Pre}(row,1e9) &&
        \separated(row+(0..2),out+(0..2)) ==>
        \initialized(row+(0..2)) && support_vector_bounded(row,1e9);
    ensures copy_1e9: \old(support_vector_bounded((double*)input,1e9)) ==>
        support_vector_bounded(out,1e9);
    ensures copy_components: \forall integer j; 0 <= j < 3 ==>
        \is_finite(out[j]) && (real)out[j] == \old((real)input[j]);
*/
static void copy3(double out[3], const double input[3]) {
    out[0] = input[0];
    out[1] = input[1];
    out[2] = input[2];
}
/*@ requires \valid_read(a+(0..2)) && \initialized(a+(0..2));
    requires \valid_read(b+(0..2)) && \initialized(b+(0..2));
    requires \valid(out+(0..2)) && \separated(out+(0..2),a+(0..2)) &&
        \separated(out+(0..2),b+(0..2));
    requires support_vector_bounded((double*)a,1e9) && support_vector_bounded((double*)b,1e9);
    terminates \true; exits \false; assigns out[0..2];
    ensures subtract_ready: \initialized(out+(0..2));
    ensures subtract_bounded: support_vector_bounded(out,2.1e9);
    ensures subtract_world_support_bounded:
      \old(support_vector_bounded((double*)a,1.1e7) && support_vector_bounded((double*)b,1.1e7)) ==>
        support_vector_bounded(out,2.3e7);
    ensures subtract_pose_offset_bounded:
      \old(support_vector_bounded((double*)a,1e6) && support_vector_bounded((double*)b,1e6)) ==>
        support_vector_bounded(out,2.1e6);
    ensures subtract_components: \forall integer j; 0 <= j < 3 ==>
        (real)out[j] == \old((real)\round_double(\NearestEven,(real)a[j]-b[j]));
*/
static void subtract(const double a[3], const double b[3], double out[3]) {
    out[0] = a[0] - b[0];
    out[1] = a[1] - b[1];
    out[2] = a[2] - b[2];
}
/*@ requires \valid_read(input+(0..2)) && \initialized(input+(0..2));
    requires \valid(out+(0..2));
    requires out == input || \separated(out+(0..2),input+(0..2));
    requires support_vector_bounded((double*)input,1e100);
    terminates \true; exits \false; assigns out[0..2];
    ensures negate_ready: \initialized(out+(0..2));
    ensures negate_support_direction_range:
      \old(support_vector_bounded((double*)input,2.1e6)) ==> support_vector_bounded(out,2.1e6);
    ensures negate_1e9: \old(support_vector_bounded((double*)input,1e9)) ==>
        support_vector_bounded(out,1e9);
    ensures negate_components: \forall integer j; 0 <= j < 3 ==>
        \is_finite(out[j]) && (real)out[j] == -\old((real)input[j]);
*/
static void negate(const double input[3], double out[3]) {
    out[0] = -input[0];
    out[1] = -input[1];
    out[2] = -input[2];
}
/*@ requires \valid_read(a+(0..2)) && \initialized(a+(0..2));
    requires \valid_read(b+(0..2)) && \initialized(b+(0..2));
    requires \valid_read(c+(0..2)) && \initialized(c+(0..2));
    requires \valid(out+(0..2));
    requires \separated(out+(0..2),a+(0..2)) &&
        \separated(out+(0..2),b+(0..2)) && \separated(out+(0..2),c+(0..2));
    requires support_vector_bounded((double*)a,3e9) && support_vector_bounded((double*)b,3e9) &&
        support_vector_bounded((double*)c,3e9);
    terminates \true; exits \false; assigns out[0..2];
    ensures triple_finite_frame:
        \forall double *p; \valid_read{Pre}(p) && \initialized{Pre}(p) &&
          \is_finite(\old(*p)) && \separated(p,out+(0..2)) ==>
          \initialized(p) && \is_finite(*p) && (real)*p == \old((real)*p);
    ensures triple_ready: \initialized(out+(0..2));
    ensures triple_scalar_ready:
        \initialized(out+0) && \initialized(out+1) && \initialized(out+2);
    ensures triple_bounded: support_vector_bounded(out,1.3e29);
    ensures triple_result_numeric:
        \is_finite(out[0]) && -1.3e29 <= out[0] <= 1.3e29 &&
        \is_finite(out[1]) && -1.3e29 <= out[1] <= 1.3e29 &&
        \is_finite(out[2]) && -1.3e29 <= out[2] <= 1.3e29;
*/
static void triple(const double a[3], const double b[3], const double c[3], double out[3]) {
    /*@ assert triple_first_input_components:
        \is_finite(a[0]) && -3e9 <= a[0] <= 3e9 &&
        \is_finite(a[1]) && -3e9 <= a[1] <= 3e9 &&
        \is_finite(a[2]) && -3e9 <= a[2] <= 3e9; */
    /*@ assert triple_second_input_components:
        \is_finite(b[0]) && -3e9 <= b[0] <= 3e9 &&
        \is_finite(b[1]) && -3e9 <= b[1] <= 3e9 &&
        \is_finite(b[2]) && -3e9 <= b[2] <= 3e9; */
    double t[3] = {0.0, 0.0, 0.0};
    nc_cross(a, b, t);
    /*@ assert triple_intermediate_components:
        \is_finite(t[0]) && -2e19 <= t[0] <= 2e19 &&
        \is_finite(t[1]) && -2e19 <= t[1] <= 2e19 &&
        \is_finite(t[2]) && -2e19 <= t[2] <= 2e19; */
    /*@ assert triple_third_input_components:
        \is_finite(c[0]) && -3e9 <= c[0] <= 3e9 &&
        \is_finite(c[1]) && -3e9 <= c[1] <= 3e9 &&
        \is_finite(c[2]) && -3e9 <= c[2] <= 3e9; */
    /*@ assert triple_local_cross_frame:
        \forall double *p; \valid_read{Pre}(p) && \initialized{Pre}(p) &&
           \is_finite(\at(*p,Pre)) ==> \valid_read(p) && \initialized(p) &&
           \is_finite(*p) && (real)*p == \at((real)*p,Pre); */
    nc_cross(t, c, out);
    /*@ assert triple_result_components:
        \is_finite(out[0]) && -1.3e29 <= out[0] <= 1.3e29 &&
        \is_finite(out[1]) && -1.3e29 <= out[1] <= 1.3e29 &&
        \is_finite(out[2]) && -1.3e29 <= out[2] <= 1.3e29; */
}

/*@ predicate shape_extent(double v) = \is_finite(v) && 0 <= v <= 1e6;
    predicate shape_coordinate_vector{L}(double *v) =
        \is_finite(v[0]) && -1e6 <= v[0] <= 1e6 &&
        \is_finite(v[1]) && -1e6 <= v[1] <= 1e6 &&
        \is_finite(v[2]) && -1e6 <= v[2] <= 1e6;
    predicate readable_convex_vertices{L}(nc_shape *s) =
        s->mesh.vertices != \null && 1 <= s->mesh.vertex_count <= 65536 &&
        (\forall integer row; 0 <= row < s->mesh.vertex_count ==>
            \valid_read(s->mesh.vertices[row]+(0..2)) &&
            \initialized(s->mesh.vertices[row]+(0..2)));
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
/*@ requires s == \null || (\valid_read(s) && \initialized(s));
    requires s != \null && s->kind == NC_CONVEX &&
        s->mesh.vertices != \null && 1 <= s->mesh.vertex_count <= 65536 ==>
        readable_convex_vertices(s);
    terminates \true;
    exits \false;
    assigns \nothing;
    ensures shape_validation_status: \result == NC_COLLISION_CLEAR ||
        \result == NC_COLLISION_INVALID || \result == NC_COLLISION_UNSUPPORTED;
    ensures supported_shape: \result == NC_COLLISION_CLEAR ==>
        s != \null && pose_quality(&s->local) && shape_parameters_valid(s);
    ensures mesh_only_unsupported: \result == NC_COLLISION_UNSUPPORTED ==>
        s != \null && pose_quality(&s->local) && s->kind == NC_TRIANGLE_MESH;
    ensures no_implicit_mesh_approval: s != \null && s->kind == NC_TRIANGLE_MESH ==>
        \result != NC_COLLISION_CLEAR;
*/
static nc_collision_status shape_valid(const nc_shape *s) {
    uint32_t i;
    if (!s || !nc_pose_valid(&s->local))
        return NC_COLLISION_INVALID;
    switch (s->kind) {
    case NC_SPHERE:
    case NC_CAPSULE:
        if (!nc_vector_finite(s->a, 3) || !nc_vector_finite(s->b, 3) ||
            !(s->radius >= 0.0 && s->radius <= 1e6))
            return NC_COLLISION_INVALID;
        /*@ assert shape_rounded_parameters:
              shape_extent(s->radius) && shape_coordinate_vector(s->a+0) &&
              shape_coordinate_vector(s->b+0); */
        break;
    case NC_BOX:
        /*@ loop invariant 0 <= i <= 3;
            loop invariant \forall integer j; 0 <= j < i ==> shape_extent(s->half_extents[j]);
            loop assigns i;
            loop variant 3-i;
        */
        for (i = 0; i < 3; i++) {
            if (!(s->half_extents[i] >= 0.0 && s->half_extents[i] <= 1e6))
                return NC_COLLISION_INVALID;
            /*@ assert shape_box_current_extent: shape_extent(s->half_extents[i]); */
        }
        /*@ assert shape_box_parameters:
              \forall integer j; 0 <= j < 3 ==> shape_extent(s->half_extents[j]); */
        break;
    case NC_CYLINDER:
        if (!(s->radius >= 0.0 && s->radius <= 1e6) ||
            !(s->half_extents[2] >= 0.0 && s->half_extents[2] <= 1e6))
            return NC_COLLISION_INVALID;
        /*@ assert shape_cylinder_parameters:
              shape_extent(s->radius) && shape_extent(s->half_extents[2]); */
        break;
    case NC_CONVEX:
        if (!s->mesh.vertices || !s->mesh.vertex_count || s->mesh.vertex_count > 65536u)
            return NC_COLLISION_INVALID;
        /*@ loop invariant 0 <= i <= s->mesh.vertex_count;
            loop invariant readable_convex_vertices(s);
            loop invariant \forall integer row; 0 <= row < i ==>
                shape_coordinate_vector(s->mesh.vertices[row]+0);
            loop assigns i;
            loop variant s->mesh.vertex_count-i;
        */
        for (i = 0; i < s->mesh.vertex_count; i++) {
            /*@ assert shape_current_row_readable:
                \valid_read(s->mesh.vertices[i]+(0..2)) &&
                \initialized(s->mesh.vertices[i]+(0..2)); */
            if (!nc_vector_finite(s->mesh.vertices[i], 3))
                return NC_COLLISION_INVALID;
            /*@ assert shape_current_row_numeric:
                shape_coordinate_vector(s->mesh.vertices[i]+0); */
        }
        /*@ assert shape_convex_ready: shape_parameters_valid(s); */
        break;
    case NC_TRIANGLE_MESH:
        return NC_COLLISION_UNSUPPORTED;
    default:
        return NC_COLLISION_INVALID;
    }
    return NC_COLLISION_CLEAR;
}

/*@ predicate gjk_vector_bounded{L}(double *v,real bound) =
      \forall integer j; 0 <= j < 3 ==> \is_finite(v[j]) && -bound <= v[j] <= bound;
*/
/*@ predicate convex_support_prefix{L}(nc_shape *s,double *d,integer length,real bound) =
      \forall integer j; 0 <= j < length ==>
        dot_binary64(d,s->mesh.vertices[j]+0) <= bound;
*/
/*@ ghost
/@ requires convex_support_prefix(s,d,index,previous);
   requires (real)previous <= current;
   requires dot_binary64(d,s->mesh.vertices[index]+0) <= current;
   terminates \true; exits \false; assigns \nothing;
   ensures convex_support_prefix_extended: convex_support_prefix(s,d,index+1,current);
@/
static void extend_support_prefix(nc_shape *s,double *d,uint32_t index,
                                  double previous,double current) {}
*/
/*@ requires \valid_read(s) && \initialized(s) && s->kind == NC_CONVEX;
    requires readable_convex_vertices(s);
    requires \forall integer j; 0 <= j < s->mesh.vertex_count ==>
        shape_coordinate_vector(s->mesh.vertices[j]+0);
    requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires gjk_vector_bounded((double*)d,1e9);
    terminates \true; exits \false; assigns \nothing;
    ensures convex_support_index: 0 <= \result < s->mesh.vertex_count;
    ensures convex_support_maximum: \forall integer j; 0 <= j < s->mesh.vertex_count ==>
        dot_binary64((double*)d,s->mesh.vertices[j]+0) <=
        dot_binary64((double*)d,s->mesh.vertices[\result]+0);
*/
static uint32_t convex_support_index(const nc_shape *s, const double d[3]) {
    uint32_t i, best = 0;
    double value = 0.0;
    value = nc_dot(d, s->mesh.vertices[0]);
    /*@ loop invariant support_prefix: 1 <= i <= s->mesh.vertex_count;
      loop invariant support_best_index: 0 <= best < i;
      loop invariant support_value: \is_finite(value) &&
          (real)value == dot_binary64((double*)d,s->mesh.vertices[best]+0);
      loop invariant support_prefix_maximum:
          convex_support_prefix((nc_shape*)s,(double*)d,i,value);
      loop assigns i,best,value;
      loop variant s->mesh.vertex_count-i;
  */
    for (i = 1; i < s->mesh.vertex_count; i++) {
        const double *vertex = s->mesh.vertices[i];
        /*@ assert support_vertex_memory: \valid_read(vertex+(0..2)) && \initialized(vertex+(0..2)); */
        /*@ assert support_vertex_numeric: shape_coordinate_vector((double*)vertex); */
        double next = 0.0;
        next = nc_dot(d, vertex);
        /*@ ghost double previous_support = value; */
        if (next > value) {
            /*@ assert better_support_score: (real)previous_support < (real)next; */
            best = i;
            value = next;
        }
        /*@ assert convex_support_nondecreasing: (real)previous_support <= (real)value; */
        /*@ ghost extend_support_prefix((nc_shape*)s,(double*)d,i,previous_support,value); */
    }
    return best;
}

/* Bounds for one column of the inverse rotation used by the direction search. */
/*@ requires \is_finite(r0) && \is_finite(r1) && \is_finite(r2);
    requires \is_finite(x) && \is_finite(y) && \is_finite(z);
    requires -1.01 <= r0 <= 1.01 && -1.01 <= r1 <= 1.01 && -1.01 <= r2 <= 1.01;
    requires -2.1e6 <= x <= 2.1e6 && -2.1e6 <= y <= 2.1e6 && -2.1e6 <= z <= 2.1e6;
    terminates \true; exits \false;
    assigns \nothing;
    ensures support_column_dot_bounded: \is_finite(\result) && -7e6 <= \result <= 7e6;
    ensures support_column_dot_evaluation:
        \result == \add_double(\add_double(\mul_double(r0,x),\mul_double(r1,y)),\mul_double(r2,z));
*/
static inline double support_column_dot(double r0, double r1, double r2, double x, double y,
                                        double z) {
    const double a = r0 * x, b = r1 * y, c = r2 * z;
    /*@ assert support_column_first_product: -2.13e6 <= a <= 2.13e6; */
    /*@ assert support_column_second_product: -2.13e6 <= b <= 2.13e6; */
    /*@ assert support_column_third_product: -2.13e6 <= c <= 2.13e6; */
    const double sum = a + b;
    /*@ assert support_column_first_sum: -4.27e6 <= sum <= 4.27e6; */
    return sum + c;
}

/*@ predicate support_box_axis{L}(double *extent,double *direction,double *point,integer j) =
      \initialized(point+j) && \is_finite(point[j]) &&
      (real)point[j] == ((real)direction[j] >= 0 ? (real)extent[j] : -(real)extent[j]);
*/
/*@ requires \valid_read(extent+(0..2)) && \initialized(extent+(0..2));
    requires \valid_read(direction+(0..2)) && \initialized(direction+(0..2));
    requires \forall integer j; 0 <= j < 3 ==> shape_extent(extent[j]);
    requires support_vector_bounded((double*)direction,7e6);
    requires \valid(point+(0..2));
    requires \separated(point+(0..2),extent+(0..2)) &&
      \separated(point+(0..2),direction+(0..2));
    terminates \true; exits \false;
    assigns point[0..2];
    ensures box_point_selected: \forall integer j; 0 <= j < 3 ==>
      support_box_axis((double*)extent,(double*)direction,point,j);
    ensures box_point_bounded:
        \initialized(point+(0..2)) && support_vector_bounded(point,1e6);
*/
static inline void support_box_point(const double extent[3], const double direction[3],
                                     double point[3]) {
    point[0] = direction[0] >= 0.0 ? extent[0] : -extent[0];
    point[1] = direction[1] >= 0.0 ? extent[1] : -extent[1];
    point[2] = direction[2] >= 0.0 ? extent[2] : -extent[2];
}

/* The norm-component precondition is used only above the numerical cutoff. */
/*@ requires shape_extent(radius);
    requires \is_finite(component) && -7e6 <= component <= 7e6;
    requires \is_finite(length) && 0.0 <= length <= 2e50;
    requires length > (double)1e-30 ==> -2*(real)length <= component <= 2*(real)length;
    terminates \true; exits \false;
    assigns \nothing;
    ensures radial_offset_range: \is_finite(\result) && -2.1e6 <= \result <= 2.1e6;
    ensures radial_offset_small_norm: length <= (double)1e-30 ==> \result == 0.0;
    ensures radial_offset_evaluation: length > (double)1e-30 ==>
        \result == \div_double(\mul_double(radius,component),length);
*/
static inline double support_radial_offset(double radius, double component, double length) {
    if (length <= 1e-30)
        return 0.0;
    /*@ assert radial_offset_floor: (real)length > 1e-30; */
    /*@ assert radial_offset_exact_product:
      -2e6*(real)length <= (real)radius*component <= 2e6*(real)length; */
    const double numerator = radius * component;
    /*@ assert radial_offset_product_error:
      \abs((real)numerator-(real)radius*component) <=
        1.12e-16*\abs((real)radius*component)+1e-323; */
    /*@ assert radial_offset_product_range:
      -2.01e6*(real)length <= numerator <= 2.01e6*(real)length; */
    /*@ assert radial_offset_quotient:
      -2.01e6 <= (real)numerator/length <= 2.01e6; */
    return numerator / length;
}

/* The cylinder uses a two-dimensional norm with the same cutoff as the other curved shapes. */
/*@ lemma radial_relative_product_bound:
      \forall real root, estimate;
        0 <= root && estimate+root <= 2.01*root ==>
        (1.2e-16*root)*(estimate+root) <= (1.2e-16*root)*(2.01*root);
*/

/*@ requires \is_finite(x) && -7e6 <= x <= 7e6;
    requires \is_finite(y) && -7e6 <= y <= 7e6;
    terminates \true; exits \false;
    assigns \nothing;
    ensures radial_length_range: \is_finite(\result) && 0.0 <= \result <= 1e7;
    ensures radial_length_square_error:
        \abs((real)\result*\result-((real)x*x+(real)y*y)) <=
        1e-15*((real)x*x+(real)y*y)+1e-321;
*/
static inline double support_radial_length(double x, double y) {
    const double xx = x * x, yy = y * y;
    /*@ assert radial_x_square: 0.0 <= xx <= 4.91e13; */
    /*@ assert radial_y_square: 0.0 <= yy <= 4.91e13; */
    /*@ assert radial_x_square_error:
      \abs((real)xx-(real)x*x) <= 1.12e-16*(real)x*x+1e-323; */
    /*@ assert radial_y_square_error:
      \abs((real)yy-(real)y*y) <= 1.12e-16*(real)y*y+1e-323; */
    const double squared = xx + yy;
    /*@ assert radial_squared_range: 0.0 <= squared <= 9.83e13; */
    /*@ assert radial_sum_error:
      \abs((real)squared-((real)xx+yy)) <= 1.12e-16*((real)xx+yy)+1e-323; */
    /*@ assert radial_squared_error:
      \abs((real)squared-((real)x*x+(real)y*y)) <=
        3e-16*((real)x*x+(real)y*y)+4e-323; */
    /*@ assert radial_squared_gap: squared == 0.0 || 4e-324 <= squared; */
    double result = 0.0;
    result = sqrt(squared);
    /*@ assert radial_square_root_exact: \sqrt((real)squared)*\sqrt((real)squared)==(real)squared; */
    /*@ assert radial_square_root_error:
      \abs((real)result-\sqrt((real)squared)) <=
      1.12e-16*\sqrt((real)squared)+1e-323; */
    /*@ assert radial_root_gap:
      squared == 0.0 || 1e-200 <= \sqrt((real)squared); */
    /*@ assert radial_root_zero: squared == 0.0 ==> result == 0.0; */
    /*@ assert radial_root_relative_error:
      \abs((real)result-\sqrt((real)squared)) <= 1.2e-16*\sqrt((real)squared); */
    /*@ assert radial_root_sum:
      0 <= (real)result+\sqrt((real)squared) <= 2.01*\sqrt((real)squared); */
    /*@ assert radial_root_square_factor:
      \abs((real)result*result-(real)squared) ==
        \abs((real)result-\sqrt((real)squared))*((real)result+\sqrt((real)squared)); */
    /*@ assert radial_root_error_times_sum:
      \abs((real)result-\sqrt((real)squared))*((real)result+\sqrt((real)squared)) <=
      (1.2e-16*\sqrt((real)squared))*((real)result+\sqrt((real)squared)); */
    /*@ assert radial_root_sum_times_relative:
      (1.2e-16*\sqrt((real)squared))*((real)result+\sqrt((real)squared)) <=
      (1.2e-16*\sqrt((real)squared))*(2.01*\sqrt((real)squared)); */
    /*@ assert radial_root_product_constant:
      (1.2e-16*\sqrt((real)squared))*(2.01*\sqrt((real)squared)) <=
      3e-16*(real)squared; */
    /*@ assert radial_rounded_root_square_error:
      \abs((real)result*result-(real)squared) <= 4e-16*squared+1e-323; */
    return result;
}

/*@ predicate support_norm_component_range(real component, real length) =
        -2*length <= component <= 2*length;
*/

/*@ lemma support_norm_square_bound:
      \forall real component, length;
        0 < length && component*component <= 3*(length*length) ==>
        support_norm_component_range(component,length);
*/

/*@ ghost
/@ requires \is_finite(x) && \is_finite(y) && \is_finite(length);
   requires length > (double)1e-30 ==>
      (real)x*x+(real)y*y-(real)length*length <=
      1e-15*((real)x*x+(real)y*y)+1e-321;
   terminates \true; exits \false;
   assigns \nothing;
   ensures active_xy_component_bounds: length > (double)1e-30 ==>
      support_norm_component_range((real)x,(real)length) &&
      support_norm_component_range((real)y,(real)length);
@/
static void confirm_support_radial_components(double x,double y,double length) {
  if (length > 1e-30) {
    /@ assert active_xy_norm_floor: (real)length > 1e-30 && 1e-321 <= (real)length*length; @/
    /@ assert active_xy_sum_upper: (real)x*x+(real)y*y <= 3*(real)length*length; @/
    /@ assert active_xy_x_square: (real)x*x <= 3*(real)length*length; @/
    /@ assert active_xy_y_square: (real)y*y <= 3*(real)length*length; @/
    /@ assert active_xy_x_bound: support_norm_component_range((real)x,(real)length); @/
    /@ assert active_xy_y_bound: support_norm_component_range((real)y,(real)length); @/
  }
}
*/
/*@ requires shape_extent(radius) && shape_extent(half_height);
    requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires support_vector_bounded((double*)d,7e6);
    requires \valid(p+(0..2)) && \separated(p+(0..2),d+(0..2));
    requires \separated(d+(0..2),&__fc_errno) && \separated(p+(0..2),&__fc_errno);
    terminates \true; exits \false;
    assigns p[0..2];
    ensures support_cylinder_vertex_ready:
        \initialized(p+(0..2)) && support_vector_bounded(p,2.1e6);
    ensures support_cylinder_vertex_axial:
        (real)p[2] == ((real)d[2] >= 0 ? (real)half_height : -(real)half_height);
*/
static inline void support_cylinder_point(double radius, double half_height, const double d[3],
                                          double p[3]) {
    double radial = 0.0;
    radial = support_radial_length(d[0], d[1]);
    /*@ assert support_cylinder_norm_inputs_and_bound:
      \initialized(&radial) && \is_finite(radial) && 0.0 <= radial <= 1e7 &&
      \is_finite(d[0]) && \is_finite(d[1]) &&
      (radial > (double)1e-30 ==>
        (real)d[0]*d[0] + (real)d[1]*d[1] - (real)radial*radial <=
        1e-15*((real)d[0]*d[0] + (real)d[1]*d[1]) + 1e-321); */
    /*@ ghost confirm_support_radial_components(d[0], d[1], radial); */
    /*@ assert radial_component_arguments_bounded: radial > (double)1e-30 ==>
      -2*(real)radial <= d[0] <= 2*(real)radial &&
      -2*(real)radial <= d[1] <= 2*(real)radial; */
    double px = 0.0, py = 0.0;
    px = support_radial_offset(radius, d[0], radial);
    py = support_radial_offset(radius, d[1], radial);
    p[0] = px;
    p[1] = py;
    p[2] = d[2] >= 0.0 ? half_height : -half_height;
    /*@ assert support_cylinder_output:
      \initialized(p+(0..2)) && support_vector_bounded(p+0,2.1e6); */
}

/*@ ghost
/@ requires \is_finite(x) && \is_finite(y) && \is_finite(z) && \is_finite(length);
   requires length > (double)1e-30 ==>
      (real)x*x+(real)y*y+(real)z*z-(real)length*length <=
      1e-15*((real)x*x+(real)y*y+(real)z*z)+1e-321;
   terminates \true; exits \false; assigns \nothing;
   ensures active_xyz_component_bounds: length > (double)1e-30 ==>
      support_norm_component_range((real)x,(real)length) &&
      support_norm_component_range((real)y,(real)length) &&
      support_norm_component_range((real)z,(real)length);
@/
static void confirm_support_spatial_components(double x,double y,double z,double length) {
  if (length > 1e-30) {
    /@ assert active_xyz_norm_floor: (real)length > 1e-30 && 1e-321 <= (real)length*length; @/
    /@ assert active_xyz_sum_upper: (real)x*x+(real)y*y+(real)z*z <= 3*(real)length*length; @/
    /@ assert active_xyz_x_square: (real)x*x <= 3*(real)length*length; @/
    /@ assert active_xyz_y_square: (real)y*y <= 3*(real)length*length; @/
    /@ assert active_xyz_z_square: (real)z*z <= 3*(real)length*length; @/
    /@ assert active_xyz_x_bound: support_norm_component_range((real)x,(real)length); @/
    /@ assert active_xyz_y_bound: support_norm_component_range((real)y,(real)length); @/
    /@ assert active_xyz_z_bound: support_norm_component_range((real)z,(real)length); @/
  }
}
*/

/*@ requires \is_finite(a) && \is_finite(b) && \is_finite(c) &&
            -1.01 <= a <= 1.01 && -1.01 <= b <= 1.01 && -1.01 <= c <= 1.01;
    requires \is_finite(x) && \is_finite(y) && \is_finite(z) &&
            -3.2e6 <= x <= 3.2e6 && -3.2e6 <= y <= 3.2e6 && -3.2e6 <= z <= 3.2e6;
    requires \is_finite(offset) && -1e6 <= offset <= 1e6;
    terminates \true; exits \false; assigns \nothing;
    ensures world_entry_bounded: \is_finite(\result) && -1.1e7 <= \result <= 1.1e7;
    ensures world_entry_evaluation:
        \result == \add_double(
          \add_double(\add_double(\mul_double(a,x),\mul_double(b,y)),\mul_double(c,z)),offset);
*/
static inline double support_world_entry(double a, double b, double c, double x, double y, double z,
                                         double offset) {
    const double ax = a * x, by = b * y, cz = c * z;
    /*@ assert world_entry_x_range: -3.24e6 <= ax <= 3.24e6; */
    /*@ assert world_entry_y_range: -3.24e6 <= by <= 3.24e6; */
    /*@ assert world_entry_z_range: -3.24e6 <= cz <= 3.24e6; */
    const double xy = ax + by;
    /*@ assert world_entry_partial_range: -6.49e6 <= xy <= 6.49e6; */
    const double rotated = xy + cz;
    /*@ assert world_entry_rotation_range: -9.74e6 <= rotated <= 9.74e6; */
    return rotated + offset;
}

/*@ requires \is_finite(center) && -1e6 <= center <= 1e6;
    requires \is_finite(offset) && -2.1e6 <= offset <= 2.1e6;
    terminates \true; exits \false; assigns \nothing;
    ensures round_coordinate_range: \is_finite(\result) && -3.2e6 <= \result <= 3.2e6;
    ensures round_coordinate_value: \result == \add_double(center,offset);
*/
static inline double support_round_coordinate(double center, double offset) {
    return center + offset;
}

/*@ requires shape_extent(radius);
    requires \valid_read(end+(0..2)) && \initialized(end+(0..2));
    requires shape_coordinate_vector((double*)end);
    requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires support_vector_bounded((double*)d,7e6);
    requires \is_finite(length) && 0.0 <= length <= 2e50;
    requires length > (double)1e-30 ==>
        (real)d[0]*d[0] + (real)d[1]*d[1] + (real)d[2]*d[2] - (real)length*length <=
        1e-15*((real)d[0]*d[0] + (real)d[1]*d[1] + (real)d[2]*d[2]) + 1e-321;
    requires \valid(p+(0..2)) && \separated(p+(0..2),end+(0..2)) &&
      \separated(p+(0..2),d+(0..2));
    terminates \true; exits \false; assigns p[0..2];
    ensures support_round_point_ready: \initialized(p+(0..2)) && support_vector_bounded(p,3.2e6);
*/
static inline void support_round_point(double radius, const double end[3], const double d[3],
                                       double length, double p[3]) {
    /*@ ghost confirm_support_spatial_components(d[0],d[1],d[2],length); */
    double x = 0.0, y = 0.0, z = 0.0;
    x = support_radial_offset(radius, d[0], length);
    y = support_radial_offset(radius, d[1], length);
    z = support_radial_offset(radius, d[2], length);
    double px = 0.0, py = 0.0, pz = 0.0;
    px = support_round_coordinate(end[0], x);
    py = support_round_coordinate(end[1], y);
    pz = support_round_coordinate(end[2], z);
    p[0] = px;
    p[1] = py;
    p[2] = pz;
    /*@ assert round_support_output_bound:
        \initialized(p+(0..2)) && support_vector_bounded(p,3.2e6); */
}

/*@ requires \valid_read(a+(0..2)) && \initialized(a+(0..2)) &&
      shape_coordinate_vector((double*)a);
    requires \valid_read(b+(0..2)) && \initialized(b+(0..2)) &&
      shape_coordinate_vector((double*)b);
    requires \valid_read(d+(0..2)) && \initialized(d+(0..2)) &&
      support_vector_bounded((double*)d,7e6);
    terminates \true; exits \false; assigns \nothing;
    ensures capsule_endpoint_choice: \result == a || \result == b;
    ensures capsule_endpoint_ready: \valid_read(\result+(0..2)) &&
      \initialized(\result+(0..2)) && shape_coordinate_vector((double*)\result);
    ensures capsule_endpoint_strict_order:
      dot_binary64((double*)d,(double*)b) > dot_binary64((double*)d,(double*)a) ==>
        \result == b;
    ensures capsule_endpoint_tie:
      dot_binary64((double*)d,(double*)b) <= dot_binary64((double*)d,(double*)a) ==>
        \result == a;
*/
static inline const double *support_capsule_endpoint(const double a[3], const double b[3],
                                                     const double d[3]) {
    double first = 0.0, second = 0.0;
    second = nc_dot(d, b);
    first = nc_dot(d, a);
    return second > first ? b : a;
}

/*@ requires \valid_read(s) && \initialized(s) && shape_parameters_valid((nc_shape*)s);
    requires \valid_read(d+(0..2)) && \initialized(d+(0..2)) && support_vector_bounded((double*)d,7e6);
    requires \valid(p+(0..2));
    requires \separated(p+(0..2),s) && \separated(p+(0..2),d+(0..2));
    requires \separated(s,&__fc_errno) && \separated(d+(0..2),&__fc_errno) &&
        \separated(p+(0..2),&__fc_errno);
    requires s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(p+(0..2),s->mesh.vertices[j]+(0..2)) &&
        \separated(s->mesh.vertices[j]+(0..2),&__fc_errno));
    terminates \true; exits \false; assigns p[0..2];
    ensures support_local_point_ready: \initialized(p+(0..2)) && support_vector_bounded(p,3.2e6);
    ensures support_local_point_coordinate_0: \initialized(p+0);
    ensures support_local_point_coordinate_1: \initialized(p+1);
    ensures support_local_point_coordinate_2: \initialized(p+2);
*/
static inline void support_local_point(const nc_shape *s, const double d[3], double p[3]) {
    if (s->kind == NC_BOX) {
        /*@ assert support_box_inputs:
        \valid_read(s->half_extents+(0..2)) && \initialized(s->half_extents+(0..2)) &&
        (\forall integer j; 0 <= j < 3 ==> shape_extent(s->half_extents[j])) &&
        \valid_read(d+(0..2)) && \initialized(d+(0..2)) && support_vector_bounded(d+0,7e6) &&
        \valid(p+(0..2)) && \separated(p+(0..2),d+(0..2)) &&
        \separated(p+(0..2),s->half_extents+(0..2)); */
        support_box_point(s->half_extents, d, p);
        /*@ assert support_box_output:
      \forall integer j; 0 <= j < 3 ==> support_box_axis((double*)s->half_extents,d+0,p+0,j); */
        /*@ assert support_box_extent_after_selection:
        \forall integer j; 0 <= j < 3 ==> shape_extent(s->half_extents[j]); */
        /*@ assert support_box_components:
        \forall integer j; 0 <= j < 3 ==> \initialized(p+j) &&
          \is_finite(p[j]) && -1e6 <= p[j] <= 1e6; */
    } else if (s->kind == NC_CYLINDER) {
        /*@ assert support_cylinder_parameters:
        \initialized(&s->radius) && \initialized(s->half_extents+2) &&
        shape_extent(s->radius) && shape_extent(s->half_extents[2]); */
        /*@ assert support_cylinder_direction:
        \initialized(d+(0..2)) && support_vector_bounded(d+0,7e6); */
        /*@ assert support_cylinder_storage:
        \valid_read(d+(0..2)) && \valid(p+(0..2)) &&
        \separated(p+(0..2),d+(0..2)) &&
        \separated(d+(0..2),&__fc_errno) && \separated(p+(0..2),&__fc_errno); */
        support_cylinder_point(s->radius, s->half_extents[2], d, p);
        /*@ assert support_cylinder_point_result:
        \initialized(p+(0..2)) && support_vector_bounded(p+0,2.1e6); */
    } else if (s->kind == NC_CONVEX) {
        /*@ assert support_convex_shape_input:
      \valid_read(s) && \initialized(s) && readable_convex_vertices((nc_shape*)s) &&
      (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
        shape_coordinate_vector(s->mesh.vertices[j]+0)); */
        /*@ assert support_convex_direction_input:
      \valid_read(d+(0..2)) && \initialized(d+(0..2)) && support_vector_bounded(d+0,1e9); */
        uint32_t index = 0;
        index = convex_support_index(s, d);
        /*@ assert support_selected_index: index < s->mesh.vertex_count; */
        /*@ assert support_selected_vertex_input:
      \valid_read(s->mesh.vertices[index]+(0..2)) &&
      \initialized(s->mesh.vertices[index]+(0..2)) &&
      shape_coordinate_vector(s->mesh.vertices[index]+0); */
        copy3(p, s->mesh.vertices[index]);
        /*@ assert support_convex_output:
      \initialized(p+(0..2)) && shape_coordinate_vector(p+0); */
    } else {
        /*@ assert support_rounded_shape_kind: s->kind == NC_SPHERE || s->kind == NC_CAPSULE; */
        /*@ assert support_rounded_shape_parameters:
        \initialized(&s->radius) && shape_extent(s->radius) &&
        \initialized(s->a+(0..2)) && shape_coordinate_vector(s->a+0) &&
        \initialized(s->b+(0..2)) && shape_coordinate_vector(s->b+0); */
        /*@ assert support_rounded_shape_direction:
        \initialized(d+(0..2)) && support_vector_bounded(d+0,7e6); */
        const double *end = s->a;
        double length = 0.0;
        length = nc_norm(d);
        /*@ assert support_rounded_shape_norm_ready:
        \initialized(&length) && \is_finite(length) && 0.0 <= length <= 2e50; */
        if (s->kind == NC_CAPSULE)
            end = support_capsule_endpoint(s->a, s->b, d);
        /*@ assert support_rounded_shape_end_ready:
        \initialized(end+(0..2)) && shape_coordinate_vector((double*)end); */
        support_round_point(s->radius, end, d, length, p);
    }
}

/*@ requires \valid_read(t) && \initialized(t->r+(0..8)) && \initialized(t->p+(0..2));
    requires rotation_bounded((nc_pose*)t,1.01);
    requires translation_bounded((nc_pose*)t,1e6);
    requires \valid_read(s) && \initialized(s);
    requires shape_parameters_numeric((nc_shape*)s);
    requires s->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)s);
    requires \separated(s,&__fc_errno);
    requires s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(s->mesh.vertices[j]+(0..2), &__fc_errno));
    requires \valid_read(direction+(0..2)) && \initialized(direction+(0..2));
    requires support_vector_bounded((double*)direction,2.1e6);
    requires \valid(out+(0..2));
    requires \separated(out+(0..2),s) && \separated(out+(0..2),t) &&
        \separated(out+(0..2),direction+(0..2)) && \separated(out+(0..2),&__fc_errno);
    requires s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(out+(0..2),s->mesh.vertices[j]+(0..2)));
    terminates \true; exits \false;
    assigns out[0..2];
    ensures support_initialization_frame: vector3_initialization_frame{Pre,Post}(out);
    ensures support_finite_component_frame:
        \forall double *p; \valid_read{Pre}(p) && \initialized{Pre}(p) &&
          \is_finite(\old(*p)) && \separated(p,out+(0..2)) ==>
          \initialized(p) && \is_finite(*p) && (real)*p == \old((real)*p);
    ensures support_output_initialized: \initialized(out+(0..2));
    ensures support_output_bounded: support_vector_bounded(out,1.1e7);
*/
static void support(const nc_shape *s, const nc_pose *t, const double direction[3], double out[3]) {
    /*@ assert support_rotation_domain: rotation_bounded((nc_pose*)t,1.01); */
    /*@ assert support_world_translation_input:
        \initialized(t->p+(0..2)) && translation_bounded((nc_pose*)t,1e6); */
    /*@ assert support_pose_input_readable: \valid_read(t) && \initialized(t->r+(0..8)); */
    const double r00 = t->r[0], r01 = t->r[1], r02 = t->r[2];
    const double r10 = t->r[3], r11 = t->r[4], r12 = t->r[5];
    const double r20 = t->r[6], r21 = t->r[7], r22 = t->r[8];
    const double tx = t->p[0], ty = t->p[1], tz = t->p[2];
    const double dx = direction[0], dy = direction[1], dz = direction[2];
    double x_local = 0.0, y_local = 0.0, z_local = 0.0;
    x_local = support_column_dot(r00, r10, r20, dx, dy, dz);
    /*@ assert support_local_x_initialized: \initialized(&x_local); */
    y_local = support_column_dot(r01, r11, r21, dx, dy, dz);
    /*@ assert support_local_y_initialized: \initialized(&y_local); */
    z_local = support_column_dot(r02, r12, r22, dx, dy, dz);
    /*@ assert support_local_z_initialized: \initialized(&z_local); */
    const double d[3] = {x_local, y_local, z_local};
    double p[3];
    /*@ assert support_local_direction_ready:
        \initialized(d+(0..2)) && support_vector_bounded((double*)d,7e6); */
    /*@ assert support_shape_still_readable: \valid_read(s); */
    /*@ assert support_shape_still_initialized: \initialized(s); */
    /*@ assert support_numeric_parameters_retained: shape_parameters_numeric((nc_shape*)s); */
    /*@ assert support_convex_layout_retained:
      s->kind == NC_CONVEX ==>
        s->mesh.vertices == \at(s->mesh.vertices,Pre) &&
        s->mesh.vertex_count == \at(s->mesh.vertex_count,Pre); */
    /*@ assert support_convex_row_readability_retained:
      s->kind == NC_CONVEX ==>
        (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \valid_read{Pre}(s->mesh.vertices[j]+(0..2)) ==>
          \valid_read(s->mesh.vertices[j]+(0..2))); */
    /*@ assert support_convex_row_initialization_retained:
      s->kind == NC_CONVEX ==>
        (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \initialized{Pre}(s->mesh.vertices[j]+(0..2)) ==>
          \initialized(s->mesh.vertices[j]+(0..2))); */
    /*@ assert support_convex_memory_retained:
      s->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)s); */
    /*@ assert support_shape_parameters_retained: shape_parameters_valid((nc_shape*)s); */
    /*@ ghost BeforeSupportPointSelection: ; */
    support_local_point(s, d, p);
    /*@ assert support_world_point_input:
        \initialized(p+(0..2)) && support_vector_bounded(p+0,3.2e6); */
    /*@ assert support_local_world_components:
        \is_finite(p[0]) && -3.2e6 <= p[0] <= 3.2e6 &&
        \is_finite(p[1]) && -3.2e6 <= p[1] <= 3.2e6 &&
        \is_finite(p[2]) && -3.2e6 <= p[2] <= 3.2e6; */
    /*@ assert support_local_point_initialized_per_coordinate:
        \initialized(p+0) && \initialized(p+1) && \initialized(p+2); */
    const double px = p[0], py = p[1], pz = p[2];
    double x = 0.0, y = 0.0, z = 0.0;
    x = support_world_entry(r00, r01, r02, px, py, pz, tx);
    y = support_world_entry(r10, r11, r12, px, py, pz, ty);
    z = support_world_entry(r20, r21, r22, px, py, pz, tz);
    out[0] = x;
    out[1] = y;
    out[2] = z;
    /*@ assert support_world_result:
        \initialized(out+(0..2)) && support_vector_bounded(out,1.1e7); */
}

/*@ lemma paired_shape_initialized_frame{Before,After}: \forall nc_shape *shape;
      (\forall char *p; \initialized{Before}(p) ==> \initialized{After}(p)) &&
      \initialized{Before}(shape) ==> \initialized{After}(shape);
*/

/*@ ghost
/@ requires shape_parameters_numeric(shape);
   terminates \true; exits \false; assigns \nothing;
   ensures convex_coordinate_0_domain:
      \forall integer j; shape->kind == NC_CONVEX && 0 <= j < shape->mesh.vertex_count ==>
        \is_finite(shape->mesh.vertices[j][0]) &&
        -1e6 <= shape->mesh.vertices[j][0] <= 1e6;
   ensures convex_coordinate_1_domain:
      \forall integer j; shape->kind == NC_CONVEX && 0 <= j < shape->mesh.vertex_count ==>
        \is_finite(shape->mesh.vertices[j][1]) &&
        -1e6 <= shape->mesh.vertices[j][1] <= 1e6;
   ensures convex_coordinate_2_domain:
      \forall integer j; shape->kind == NC_CONVEX && 0 <= j < shape->mesh.vertex_count ==>
        \is_finite(shape->mesh.vertices[j][2]) &&
        -1e6 <= shape->mesh.vertices[j][2] <= 1e6;
@/
static void confirm_convex_coordinate_domains(nc_shape *shape) {
  (void)shape;
}
*/

/*@ requires \valid_read(ta) && \initialized(ta->r+(0..8)) && \initialized(ta->p+(0..2));
    requires rotation_bounded((nc_pose*)ta,1.01);
    requires translation_bounded((nc_pose*)ta,1e6);
    requires \valid_read(a) && \initialized(a) && shape_parameters_numeric((nc_shape*)a);
    requires a->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)a);
    requires \separated(a, &__fc_errno);
    requires a->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < a->mesh.vertex_count ==>
        \separated(a->mesh.vertices[j]+(0..2), &__fc_errno));
    requires \valid_read(tb) && \initialized(tb->r+(0..8)) && \initialized(tb->p+(0..2));
    requires rotation_bounded((nc_pose*)tb,1.01);
    requires translation_bounded((nc_pose*)tb,1e6);
    requires \valid_read(b) && \initialized(b) && shape_parameters_numeric((nc_shape*)b);
    requires b->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)b);
    requires \separated(b, &__fc_errno);
    requires b->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < b->mesh.vertex_count ==>
        \separated(b->mesh.vertices[j]+(0..2), &__fc_errno));
    requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires support_vector_bounded((double*)d,2.1e6);
    requires \valid(out+(0..2));
    requires \separated(out+(0..2),a) && \separated(out+(0..2),ta) &&
        \separated(out+(0..2),b) && \separated(out+(0..2),tb) &&
        \separated(out+(0..2),d+(0..2)) && \separated(out+(0..2),&__fc_errno);
    requires a->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < a->mesh.vertex_count ==>
        \separated(out+(0..2),a->mesh.vertices[j]+(0..2)));
    requires b->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < b->mesh.vertex_count ==>
        \separated(out+(0..2),b->mesh.vertices[j]+(0..2)));
    terminates \true; exits \false;
    assigns out[0..2];
    ensures difference_support_initialized: \initialized(out+(0..2));
    ensures difference_support_bounded: support_vector_bounded(out,2.3e7);
*/
static void difference_support(const nc_shape *a, const nc_pose *ta, const nc_shape *b,
                               const nc_pose *tb, const double d[3], double out[3]) {
    /*@ ghost confirm_convex_coordinate_domains((nc_shape*)b); */
    double sa[3];
    /*@ assert difference_first_output_separation:
        \separated(sa+(0..2),b) && \separated(sa+(0..2),tb); */
    /*@ assert difference_first_output_convex_separation:
        b->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < b->mesh.vertex_count ==>
          \separated(sa+(0..2),b->mesh.vertices[j]+(0..2))); */
    /*@ assert difference_second_convex_member_initialized:
        \forall integer j,k; b->kind == NC_CONVEX &&
          0 <= j < b->mesh.vertex_count && 0 <= k < 3 ==>
          \valid_read(&b->mesh.vertices[j][k]) && \initialized(&b->mesh.vertices[j][k]); */
    /*@ assert difference_convex_coordinate_disjoint:
        \forall integer j,k; b->kind == NC_CONVEX &&
          0 <= j < b->mesh.vertex_count && 0 <= k < 3 ==>
          \separated(sa+(0..2),&b->mesh.vertices[j][k]); */
    /*@ assert difference_convex_coordinate_0_domain:
        \forall integer j; b->kind == NC_CONVEX && 0 <= j < b->mesh.vertex_count ==>
          \is_finite(b->mesh.vertices[j][0]) && -1e6 <= b->mesh.vertices[j][0] <= 1e6; */
    /*@ assert difference_convex_coordinate_1_domain:
        \forall integer j; b->kind == NC_CONVEX && 0 <= j < b->mesh.vertex_count ==>
          \is_finite(b->mesh.vertices[j][1]) && -1e6 <= b->mesh.vertices[j][1] <= 1e6; */
    /*@ assert difference_convex_coordinate_2_domain:
        \forall integer j; b->kind == NC_CONVEX && 0 <= j < b->mesh.vertex_count ==>
          \is_finite(b->mesh.vertices[j][2]) && -1e6 <= b->mesh.vertices[j][2] <= 1e6; */
    /*@ ghost BeforeDifferenceFirstSupport: ; */
    support(a, ta, d, sa);
    /*@ assert difference_first_support_ready:
        \initialized(sa+(0..2)) && support_vector_bounded(sa+0,1.1e7); */
    const double negative[3] = {-d[0], -d[1], -d[2]};
    double sb[3];
    /*@ assert difference_negative_direction_ready:
        \initialized(negative+(0..2)) && support_vector_bounded((double*)negative,2.1e6); */
    /*@ assert difference_second_pose_input:
        \valid_read(tb) && \initialized(tb->r+(0..8)) && \initialized(tb->p+(0..2)); */
    /*@ assert difference_second_shape_input: \valid_read(b) && \initialized(b); */
    /*@ assert difference_second_rotation_unchanged:
        \forall integer j; 0 <= j < 9 ==>
          \is_finite(tb->r[j]) && (real)tb->r[j] ==
            \at((real)tb->r[j],BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_translation_unchanged:
        \forall integer j; 0 <= j < 3 ==>
          \is_finite(tb->p[j]) && (real)tb->p[j] ==
            \at((real)tb->p[j],BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_rotation_bounded:
        rotation_bounded((nc_pose*)tb,1.01); */
    /*@ assert difference_second_translation_bounded:
        translation_bounded((nc_pose*)tb,1e6); */
    /*@ assert difference_second_shape_kind_retained:
        b->kind == \at(b->kind,BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_shape_convex_layout:
        b->kind == NC_CONVEX ==> b->mesh.vertices ==
           \at(b->mesh.vertices,BeforeDifferenceFirstSupport) &&
           b->mesh.vertex_count == \at(b->mesh.vertex_count,BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_shape_radius_retained:
        (b->kind == NC_CYLINDER || b->kind == NC_SPHERE || b->kind == NC_CAPSULE) ==>
         \is_finite(b->radius) && (real)b->radius == \at((real)b->radius,BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_extent_0_retained:
        b->kind == NC_BOX ==> \is_finite(b->half_extents[0]) &&
          (real)b->half_extents[0] == \at((real)b->half_extents[0],BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_extent_1_retained:
        b->kind == NC_BOX ==> \is_finite(b->half_extents[1]) &&
          (real)b->half_extents[1] == \at((real)b->half_extents[1],BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_extent_2_retained:
        (b->kind == NC_BOX || b->kind == NC_CYLINDER) ==> \is_finite(b->half_extents[2]) &&
          (real)b->half_extents[2] == \at((real)b->half_extents[2],BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_shape_endpoints_retained:
        \forall integer j; 0 <= j < 3 && (b->kind == NC_SPHERE || b->kind == NC_CAPSULE) ==>
          \is_finite(b->a[j]) && (real)b->a[j] == \at((real)b->a[j],BeforeDifferenceFirstSupport) &&
          \is_finite(b->b[j]) && (real)b->b[j] == \at((real)b->b[j],BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_shape_vertex_0_retained:
        \forall integer j; b->kind == NC_CONVEX && 0 <= j < b->mesh.vertex_count ==>
          \is_finite(b->mesh.vertices[j][0]) && (real)b->mesh.vertices[j][0] ==
            \at((real)b->mesh.vertices[j][0],BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_shape_vertex_1_retained:
        \forall integer j; b->kind == NC_CONVEX && 0 <= j < b->mesh.vertex_count ==>
          \is_finite(b->mesh.vertices[j][1]) && (real)b->mesh.vertices[j][1] ==
            \at((real)b->mesh.vertices[j][1],BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_shape_vertex_2_retained:
        \forall integer j; b->kind == NC_CONVEX && 0 <= j < b->mesh.vertex_count ==>
          \is_finite(b->mesh.vertices[j][2]) && (real)b->mesh.vertices[j][2] ==
            \at((real)b->mesh.vertices[j][2],BeforeDifferenceFirstSupport); */
    /*@ assert difference_second_shape_vertex_bounds:
        b->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < b->mesh.vertex_count ==>
          shape_coordinate_vector(b->mesh.vertices[j]+0)); */
    /*@ assert difference_second_shape_numeric: shape_parameters_numeric((nc_shape*)b); */
    /*@ assert difference_support_buffers_disjoint: \separated(sa+(0..2),sb+(0..2)); */
    /*@ ghost BeforeDifferenceSecondSupport: ; */
    support(b, tb, negative, sb);
    /*@ assert difference_first_support_value_retained:
        \forall integer j; 0 <= j < 3 ==> \is_finite(sa[j]) && (real)sa[j] ==
            \at((real)sa[j],BeforeDifferenceSecondSupport); */
    /*@ assert difference_both_supports_bounded:
        support_vector_bounded(sa+0,1.1e7) && support_vector_bounded(sb+0,1.1e7); */
    /*@ assert difference_both_supports_wide:
        support_vector_bounded(sa+0,1e9) && support_vector_bounded(sb+0,1e9); */
    subtract(sa, sb, out);
}

/* GJK proposes a separating direction. CLEAR additionally requires an
 * upper bound on the exact support projection of both rigid shapes. This
 * check does not trust the rounded support-point selection or normalize the
 * near-orthogonal input matrices as if they were exact rotations.
 *
 * The scalar ranges below keep every certificate operation within the
 * existing upper-arithmetic domains. Larger finite geometry is inconclusive,
 * never clear. Full C/WP geometry coverage remains an acceptance requirement.
 */
/*@ requires \valid_read(v+(0..2)) && \initialized(v+(0..2));
    terminates \true; exits \false; assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures (\result == 1) <==>
      (\is_finite(v[0]) && \is_finite(v[1]) && \is_finite(v[2]) &&
       -1e12 <= v[0] <= 1e12 && -1e12 <= v[1] <= 1e12 && -1e12 <= v[2] <= 1e12);
*/
static int projection_vector_bounded(const double v[3]) {
    return isfinite(v[0]) && isfinite(v[1]) && isfinite(v[2]) && fabs(v[0]) <= 1e12 &&
           fabs(v[1]) <= 1e12 && fabs(v[2]) <= 1e12;
}

/* The scalar implications combine the verified upper arithmetic bounds.
 * The operands below denote represented values interpreted as reals. */
/*@ lemma projection_magnitude_scale:
      \forall real magnitude, total, result;
        0 <= magnitude && 0 <= total &&
        magnitude <= (1+9e-14)*total+9e-299 &&
        result <= 8.8817841970012523233890533447265625e-16*magnitude*(1+1e-14)+1e-299 ==>
        result <= 1e-15*total+2e-299;
*/
/*@ lemma projection_signed_sum_size:
      \forall real a, b, sum, magnitude, padding, result;
        0 <= padding &&
        magnitude <= (\abs(a)+\abs(b))*(1+1e-14)+1e-299 &&
        \abs(sum-(a+b)) <= 2e-16*(\abs(a)+\abs(b))+1e-322 &&
        padding <= magnitude*9e-16+1e-299 &&
        \abs(result-(sum+padding)) <= 2e-16*(\abs(sum)+padding)+1e-322 ==>
        \abs(result) <= 1.01*(\abs(a)+\abs(b))+1e-297;
*/
/*@ lemma projection_dot_size:
      \forall real a, b, c, dot, error, result;
        \abs(dot-(a+b+c)) <= 4e-16*(\abs(a)+\abs(b)+\abs(c))+1e-322 &&
        0 <= error <= 1e-15*(\abs(a)+\abs(b)+\abs(c))+2e-299 &&
        \abs(result) <= 1.01*(\abs(dot)+error)+1e-297 ==>
        \abs(result) <= 1.02*(\abs(a)+\abs(b)+\abs(c))+2e-297;
*/

/*@ requires \is_finite(a) && \is_finite(b);
    requires -1e25 <= a <= 1e25 && -1e25 <= b <= 1e25;
    terminates \true; exits \false; assigns \nothing;
    ensures \is_finite(\result) && -2.1e25 <= \result <= 2.1e25;
    ensures signed_sum_upper: (real)a+b <= \result;
    ensures signed_sum_magnitude: \abs((real)\result) <=
        1.01*(\abs((real)a)+\abs((real)b))+1e-297;
*/
static double projection_add_upper(double a, double b) {
    double sum = 0.0, magnitude = 0.0, padding = 0.0;
    double abs_a = 0.0, abs_b = 0.0;
    sum = a + b;
    abs_a = fabs(a);
    abs_b = fabs(b);
    magnitude = nc_upper_add(abs_a, abs_b);
    padding = nc_upper_mul(8.8817841970012523233890533447265625e-16, magnitude);
    /*@ assert sum_rounding:
        \abs((real)sum-((real)a+b)) <=
          2e-16*(\abs((real)a)+\abs((real)b))+1e-322; */
    /*@ assert magnitude_lower: \abs((real)a)+\abs((real)b) <= magnitude; */
    /*@ assert magnitude_upper: (real)magnitude <=
        (\abs((real)a)+\abs((real)b))*(1+1e-14)+1e-299; */
    /*@ assert sum_magnitude: \abs((real)sum) <= (real)magnitude*1.01+1e-300; */
    /*@ assert padding_upper: padding <= (real)magnitude*9e-16+1e-299; */
    /*@ assert final_rounding:
        \abs((real)\add_double(sum,padding)-((real)sum+padding)) <=
          2e-16*(\abs((real)sum)+padding)+1e-322; */
    /*@ assert signed_sum_majorant: (real)a+b <= \add_double(sum,padding); */
    /*@ assert signed_sum_magnitude_computed:
        \abs((real)\add_double(sum,padding)) <= 1.01*(\abs((real)a)+\abs((real)b))+1e-297; */
    return sum + padding;
}

/*@ logic real projection_abs_products{L}(double *a, double *b, integer count) =
      (count >= 1 ? \abs((real)a[0]*b[0]) : 0) +
      (count >= 2 ? \abs((real)a[1]*b[1]) : 0) +
      (count >= 3 ? \abs((real)a[2]*b[2]) : 0);
*/
/*@ requires \valid_read(a+(0..2)) && \valid_read(b+(0..2));
    requires \initialized(a+(0..2)) && \initialized(b+(0..2));
    requires \forall integer k; 0 <= k < 3 ==>
      \is_finite(a[k]) && \is_finite(b[k]) && -1e12 <= a[k] <= 1e12 && -1e12 <= b[k] <= 1e12;
    terminates \true; exits \false; assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 4e9;
    ensures \result >= 4e-16 * projection_abs_products((double*)a,(double*)b,3) + 1e-322;
    ensures dot_error_magnitude: (real)\result <=
        1e-15 * projection_abs_products((double*)a,(double*)b,3)+2e-299;
*/
static double projection_dot_error(const double a[3], const double b[3]) {
    double magnitude = 0.0;
    uint32_t i;
    /*@ loop invariant 0 <= i <= 3;
      loop invariant \is_finite(magnitude) && 0 <= magnitude <= 1.1e24*i;
      loop invariant magnitude >= projection_abs_products((double*)a,(double*)b,i);
      loop invariant magnitude_start: i == 0 ==> (real)magnitude <= 0;
      loop invariant magnitude_prefix_1: i == 1 ==> (real)magnitude <=
          (1+3e-14)*projection_abs_products((double*)a,(double*)b,1)+3e-299;
      loop invariant magnitude_prefix_2: i == 2 ==> (real)magnitude <=
          (1+6e-14)*projection_abs_products((double*)a,(double*)b,2)+6e-299;
      loop invariant magnitude_prefix_3: i == 3 ==> (real)magnitude <=
          (1+9e-14)*projection_abs_products((double*)a,(double*)b,3)+9e-299;
      loop assigns i,magnitude; loop variant 3-i;
  */
    for (i = 0; i < 3; i++) {
        /*@ assert product_nonnegative: 0 <= \abs((real)a[i]*b[i]); */
        /*@ assert product_absolute: \abs((real)a[i]*b[i]) == \abs((real)a[i])*\abs((real)b[i]); */
        /*@ assert product_prefix: projection_abs_products((double*)a,(double*)b,i+1) ==
          projection_abs_products((double*)a,(double*)b,i) + \abs((real)a[i]*b[i]); */
        /*@ ghost BeforeMagnitude: ; */
        double product = 0.0;
        product = nc_upper_mul(fabs(a[i]), fabs(b[i]));
        /*@ assert product_upper: (real)product <=
        \abs((real)a[i]*b[i])*(1+1e-14)+1e-299; */
        /*@ assert magnitude_product_domain: 0 <= product <= 1.01e24; */
        magnitude = nc_upper_add(magnitude, product);
        /*@ assert magnitude_sum_upper: (real)magnitude <=
        ((real)\at(magnitude,BeforeMagnitude)+(real)product)*(1+1e-14)+1e-299; */
        /*@ assert magnitude_sum_domain: (real)magnitude <= 1.1e24*(i+1); */
        /*@ assert magnitude_after_1: i == 0 ==> (real)magnitude <=
        (1+3e-14)*projection_abs_products((double*)a,(double*)b,1)+3e-299; */
        /*@ assert magnitude_after_2: i == 1 ==> (real)magnitude <=
        (1+6e-14)*projection_abs_products((double*)a,(double*)b,2)+6e-299; */
        /*@ assert magnitude_after_3: i == 2 ==> (real)magnitude <=
        (1+9e-14)*projection_abs_products((double*)a,(double*)b,3)+9e-299; */
    }
    double error = 0.0;
    error = nc_upper_mul(8.8817841970012523233890533447265625e-16, magnitude);
    /*@ assert dot_error_scaling: (real)error <=
        8.8817841970012523233890533447265625e-16*(real)magnitude*(1+1e-14)+1e-299; */
    return error;
}

/*@ requires \valid_read(a+(0..2)) && \valid_read(b+(0..2));
    requires \initialized(a+(0..2)) && \initialized(b+(0..2));
    requires \forall integer k; 0 <= k < 3 ==>
      \is_finite(a[k]) && \is_finite(b[k]) && -1e12 <= a[k] <= 1e12 && -1e12 <= b[k] <= 1e12;
    terminates \true; exits \false; assigns \nothing;
    ensures \is_finite(\result) && -2.1e25 <= \result <= 2.1e25;
    ensures exact_projection_upper: \result >= (real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2];
    ensures projection_magnitude_upper: \abs((real)\result) <=
        1.02*projection_abs_products((double*)a,(double*)b,3)+2e-297;
*/
static double projection_dot_upper(const double a[3], const double b[3]) {
    double dot = 0.0, error = 0.0, upper = 0.0;
    error = projection_dot_error(a, b);
    dot = nc_dot(a, b);
    /*@ assert dot_absolute_product_sum:
        projection_abs_products((double*)a,(double*)b,3) ==
        \abs((real)a[0]*b[0])+\abs((real)a[1]*b[1])+\abs((real)a[2]*b[2]); */
    upper = projection_add_upper(dot, error);
    return upper;
}

/*@ logic real exact_column_components{L}(nc_pose *t,integer k,real ux,real uy,real uz) =
        (real)t->r[k]*ux+(real)t->r[3+k]*uy+(real)t->r[6+k]*uz;
*/
/*@ logic real projection_exact_column{L}(nc_pose *t,double *u,integer k) =
        exact_column_components(t,k,(real)u[0],(real)u[1],(real)u[2]);
*/
/*@ requires i < 3;
    requires \valid_read(t) && \initialized(t->r+(0..8));
    requires rotation_bounded(t,2);
    requires \valid_read(direction+(0..2)) && \initialized(direction+(0..2));
    requires \forall integer k; 0 <= k < 3 ==>
        \is_finite(direction[k]) && -2 <= direction[k] <= 2;
    terminates \true; exits \false; assigns \nothing;
    ensures \is_finite(\result) && -13 <= \result <= 13;
    ensures column_error:
        \abs((real)\result-projection_exact_column((nc_pose*)t,(double*)direction,i)) <= 4.9e-15;
*/
static double project_rotation_column(const nc_pose *t, const double direction[3], uint32_t i) {
    /*@ assert rotation_column_inputs:
        \is_finite(t->r[i]) && -2 <= t->r[i] <= 2 &&
        \is_finite(t->r[3+i]) && -2 <= t->r[3+i] <= 2 &&
        \is_finite(t->r[6+i]) && -2 <= t->r[6+i] <= 2; */
    const double column[3] = {t->r[i], t->r[3u + i], t->r[6u + i]};
    /*@ assert column_products: projection_abs_products((double*)column,(double*)direction,3) ==
        \abs((real)column[0]*direction[0])+\abs((real)column[1]*direction[1])+
        \abs((real)column[2]*direction[2]); */
    /*@ assert column_terms:
        \abs((real)column[0]*direction[0]) <= 4 &&
        \abs((real)column[1]*direction[1]) <= 4 &&
        \abs((real)column[2]*direction[2]) <= 4; */
    /*@ assert exact_column: (real)column[0]*direction[0]+(real)column[1]*direction[1]+
        (real)column[2]*direction[2] == projection_exact_column((nc_pose*)t,(double*)direction,i); */
    double result = 0.0;
    result = nc_dot(column, direction);
    return result;
}

typedef struct {
    double upper;
    double radius;
} local_projection;

/*@ logic real represented_dot{L}(double *a,double *b) =
        (real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2];
    logic real represented_norm{L}(double *a) = \sqrt(represented_dot(a,a));
    predicate projection_center{L}(double *a) =
        \valid_read(a+(0..2)) && \initialized(a+(0..2)) &&
        \separated(a+(..), &__fc_errno) && shape_coordinate_vector(a);
*/
/*@ logic real box_projection_prefix{L}(double *extent,double *d,integer count) =
        (count >= 1 ? (real)extent[0]*\abs((real)d[0]) : 0) +
        (count >= 2 ? (real)extent[1]*\abs((real)d[1]) : 0) +
        (count >= 3 ? (real)extent[2]*\abs((real)d[2]) : 0);
*/
/*@ requires \valid_read(extent+(0..2)) && \initialized(extent+(0..2));
    requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires \separated(extent+(..), &__fc_errno);
    requires \forall integer k; 0 <= k < 3 ==>
        \is_finite(extent[k]) && 0 <= extent[k] <= 1e6 &&
        \is_finite(d[k]) && -13 <= d[k] <= 13;
    requires \valid(out) && \separated(out,extent+(0..2)) && \separated(out,d+(0..2));
    terminates \true; exits \false; assigns *out;
    ensures \initialized(&out->upper) && \initialized(&out->radius);
    ensures box_upper_range: \is_finite(out->upper) && 0 <= out->upper <= 4.2e7;
    ensures box_upper: box_projection_prefix{Pre}((double*)extent,(double*)d,3) <= out->upper;
    ensures box_radius_range: \is_finite(out->radius) && 0 <= out->radius <= 3.1e6;
    ensures box_norm: represented_norm{Pre}((double*)extent) <= out->radius;
*/
static void project_local_box(const double extent[3], const double d[3], local_projection *out) {
    uint32_t i;
    double upper = 0.0, radius = 0.0;
    radius = nc_upper_norm(extent);
    /*@ assert box_radius_square: 0 <= represented_dot((double*)extent,(double*)extent) <= (real)radius*radius; */
    /*@ assert box_radius_norm: represented_norm((double*)extent) <= radius; */
    /*@ loop invariant box_index: 0 <= i <= 3;
      loop invariant box_sum_range: \is_finite(upper) && 0 <= upper <= 1.4e7*i;
      loop invariant box_sum_upper: box_projection_prefix((double*)extent,(double*)d,i) <= upper;
      loop assigns i,upper;
      loop variant 3-i;
  */
    for (i = 0; i < 3; i++) {
        double term = 0.0;
        term = nc_upper_mul(extent[i], fabs(d[i]));
        /*@ assert box_term_domain: \is_finite(term) && 0 <= term <= 1.31e7; */
        /*@ assert box_term_lower: (real)extent[i]*\abs((real)d[i]) <= term; */
        /*@ assert box_prefix_step: box_projection_prefix((double*)extent,(double*)d,i+1) ==
        box_projection_prefix((double*)extent,(double*)d,i)+(real)extent[i]*\abs((real)d[i]); */
        upper = nc_upper_add(upper, term);
    }
    out->upper = upper;
    out->radius = radius;
}

/*@ requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires \is_finite(d[0]) && -13 <= d[0] <= 13 &&
        \is_finite(d[1]) && -13 <= d[1] <= 13 &&
        \is_finite(d[2]) && -13 <= d[2] <= 13;
    requires \is_finite(radius) && 0 <= radius <= 1e6;
    requires \is_finite(half_height) && 0 <= half_height <= 1e6;
    requires \valid(out) && \separated(out,d+(0..2));
    terminates \true; exits \false; assigns *out;
    ensures \initialized(&out->upper) && \initialized(&out->radius);
    ensures cylinder_upper_range: \is_finite(out->upper) && 0 <= out->upper <= 4.2e7;
    ensures cylinder_upper:
        \at((real)radius*\sqrt((real)d[0]*d[0]+(real)d[1]*d[1])+
            (real)half_height*\abs((real)d[2]),Pre) <= out->upper;
    ensures cylinder_radius_range: \is_finite(out->radius) && 0 <= out->radius <= 3.1e6;
    ensures cylinder_radius: (real)radius*radius+(real)half_height*half_height
          <= (real)out->radius*out->radius;
*/
static void project_local_cylinder(const double d[3], double radius, double half_height,
                                   local_projection *out) {
    const double radial[3] = {d[0], d[1], 0.0};
    const double extents[3] = {radius, half_height, 0.0};
    double radial_norm = 0.0, radial_upper = 0.0, axial_upper = 0.0;
    double upper = 0.0, bound_radius = 0.0;
    radial_norm = nc_upper_norm(radial);
    /*@ assert radial_norm_range: 0 <= radial_norm <= 26.1; */
    /*@ assert radial_norm_upper: \sqrt((real)d[0]*d[0]+(real)d[1]*d[1]) <= radial_norm; */
    radial_upper = nc_upper_mul(radius, radial_norm);
    /*@ assert radial_upper_domain: \is_finite(radial_upper) && 0 <= radial_upper <= 2.62e7; */
    axial_upper = nc_upper_mul(half_height, fabs(d[2]));
    /*@ assert axial_upper_domain: \is_finite(axial_upper) && 0 <= axial_upper <= 1.31e7; */
    upper = nc_upper_add(radial_upper, axial_upper);
    bound_radius = nc_upper_norm(extents);
    out->upper = upper;
    out->radius = bound_radius;
}

/* Bounds for one point, shared by round shapes and convex vertices. */
/*@ requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires \is_finite(d[0]) && -13 <= d[0] <= 13 &&
        \is_finite(d[1]) && -13 <= d[1] <= 13 &&
        \is_finite(d[2]) && -13 <= d[2] <= 13;
    requires projection_center(p);
    requires \valid(out) && \separated(out,d+(0..2)) && \separated(out,p+(0..2));
    terminates \true; exits \false; assigns *out;
    ensures \initialized(&out->upper) && \initialized(&out->radius);
    ensures point_upper_domain: \is_finite(out->upper) && -4e7 <= out->upper <= 4e7;
    ensures point_upper: represented_dot{Pre}((double*)p,(double*)d) <= out->upper;
    ensures point_radius_domain: \is_finite(out->radius) && 0 <= out->radius <= 3.01e6;
    ensures point_radius: represented_norm{Pre}((double*)p) <= out->radius;
*/
static void project_local_vertex(const double d[3], const double p[3], local_projection *out) {
    /*@ assert vertex_coordinates:
      \is_finite(p[0]) && -1e6 <= p[0] <= 1e6 &&
      \is_finite(p[1]) && -1e6 <= p[1] <= 1e6 &&
      \is_finite(p[2]) && -1e6 <= p[2] <= 1e6; */
    /*@ assert vertex_bounded_terms:
      \abs((real)d[0]*p[0]) <= 1.3e7 && \abs((real)d[1]*p[1]) <= 1.3e7 &&
      \abs((real)d[2]*p[2]) <= 1.3e7; */
    /*@ assert vertex_product_bound:
      projection_abs_products((double*)d,(double*)p,3) <= 3.9e7; */
    double upper = 0.0, norm = 0.0;
    upper = projection_dot_upper(d, p);
    norm = nc_upper_norm(p);
    /*@ assert vertex_norm_domain: \is_finite(norm) && 0 <= norm <= 3.01e6; */
    /*@ assert vertex_norm_squared: represented_dot((double*)p,(double*)p) <= (real)norm*norm; */
    out->upper = upper;
    out->radius = norm;
}

/*@ requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires \separated(d+(..), &__fc_errno);
    requires \is_finite(d[0]) && -13 <= d[0] <= 13 &&
        \is_finite(d[1]) && -13 <= d[1] <= 13 &&
        \is_finite(d[2]) && -13 <= d[2] <= 13;
    requires projection_center(a) && (b == \null || projection_center(b));
    requires \is_finite(radius) && 0 <= radius <= 1e6;
    requires \valid(out) && \separated(out,d+(0..2)) && \separated(out,a+(0..2)) && (b == \null || \separated(out,b+(0..2)));
    terminates \true; exits \false; assigns *out;
    ensures \initialized(&out->upper) && \initialized(&out->radius);
    ensures round_upper_range: \is_finite(out->upper) && -8.2e7 <= out->upper <= 8.2e7;
    ensures round_upper_first: represented_dot{Pre}((double*)a,(double*)d)
        + (real)radius*represented_norm{Pre}((double*)d) <= out->upper;
    ensures round_upper_second: b != \null ==> represented_dot{Pre}((double*)b,(double*)d)
        + (real)radius*represented_norm{Pre}((double*)d) <= out->upper;
    ensures round_radius_range: \is_finite(out->radius) && 0 <= out->radius <= 5e6;
    ensures round_radius_first: represented_norm{Pre}((double*)a)+(real)radius <= out->radius;
    ensures round_radius_second: b != \null ==>
        represented_norm{Pre}((double*)b)+(real)radius <= out->radius;
*/
static void project_local_round_shape(const double d[3], const double a[3], const double *b,
                                      double radius, local_projection *out) {
    double direction_norm = 0.0, extra = 0.0;
    direction_norm = nc_upper_norm(d);
    /*@ assert round_direction_norm:
      \is_finite(direction_norm) && represented_norm((double*)d) <= direction_norm <= 39.01; */
    /*@ assert round_scale_upper:
      (real)radius*represented_norm((double*)d) <= (real)radius*direction_norm; */
    extra = nc_upper_mul(radius, direction_norm);
    /*@ assert round_extra_range: \is_finite(extra) && 0 <= extra <= 4e7; */
    /*@ assert round_extra_upper: (real)radius*represented_norm((double*)d) <= extra; */
    local_projection result;
    project_local_vertex(d, a, &result);
    if (b) {
        local_projection second;
        project_local_vertex(d, b, &second);
        if (second.upper > result.upper)
            result.upper = second.upper;
        if (second.radius > result.radius)
            result.radius = second.radius;
    }
    /*@ assert round_center_domain: -4e7 <= result.upper <= 4e7 && 0 <= result.radius <= 3.01e6; */
    double enlarged_upper = 0.0, enlarged_radius = 0.0;
    enlarged_upper = projection_add_upper(result.upper, extra);
    enlarged_radius = nc_upper_add(result.radius, radius);
    out->upper = enlarged_upper;
    out->radius = enlarged_radius;
}

/* Bound the support and radius of the convex hull of validated vertices. */
/*@ requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires \is_finite(d[0]) && -13 <= d[0] <= 13 &&
        \is_finite(d[1]) && -13 <= d[1] <= 13 &&
        \is_finite(d[2]) && -13 <= d[2] <= 13;
    requires \valid_read(s) && \initialized(s) && s->kind == NC_CONVEX;
    requires 1 <= s->mesh.vertex_count <= 65536 && s->mesh.vertices != \null;
    requires \forall integer j; 0 <= j < s->mesh.vertex_count ==>
        projection_center(s->mesh.vertices[j]+0);
    requires \valid(out) && \separated(out,s) && \separated(out,d+(0..2));
    requires \forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(out,s->mesh.vertices[j]+(0..2));
    terminates \true; exits \false; assigns *out;
    ensures \initialized(&out->upper) && \initialized(&out->radius);
    ensures convex_radius_domain: \is_finite(out->radius) && 0 <= out->radius <= 3.01e6;
    ensures convex_upper_domain: \is_finite(out->upper) && -4e7 <= out->upper <= 4e7;
    ensures convex_vertex_upper: (\forall integer j; 0 <= j < \old(s->mesh.vertex_count) ==>
          represented_dot{Pre}(\old(s->mesh.vertices[j]+0),(double*)d) <= out->upper);
    ensures convex_vertex_radius: (\forall integer j; 0 <= j < \old(s->mesh.vertex_count) ==>
          represented_norm{Pre}(\old(s->mesh.vertices[j]+0)) <= out->radius);
*/
static void project_local_convex(const nc_shape *s, const double d[3], local_projection *out) {
    local_projection result = {.upper = 0.0, .radius = 0.0};
    local_projection point = {.upper = 0.0, .radius = 0.0};
    project_local_vertex(d, s->mesh.vertices[0], &result);
    uint32_t i;
    /*@ loop invariant convex_index: 1 <= i <= s->mesh.vertex_count <= 65536;
      loop invariant convex_initialized: \initialized(&result.upper) && \initialized(&result.radius);
      loop invariant convex_value_domain: \is_finite(result.upper) && -4e7 <= result.upper <= 4e7;
      loop invariant convex_radius: \is_finite(result.radius) && 0 <= result.radius <= 3.01e6;
      loop invariant convex_prior_vertices_upper:
          \forall integer j; 0 <= j < i ==>
            represented_dot((double*)s->mesh.vertices[j],(double*)d) <= result.upper;
      loop invariant convex_prior_vertices_radius:
          \forall integer j; 0 <= j < i ==>
            represented_norm((double*)s->mesh.vertices[j]) <= result.radius;
      loop assigns i,result,point;
      loop variant s->mesh.vertex_count-i;
  */
    for (i = 1; i < s->mesh.vertex_count; i++) {
        /*@ assert convex_vertex_ready: projection_center(s->mesh.vertices[i]+0); */
        /*@ assert convex_vertex_storage:
        \valid_read(s->mesh.vertices[i]+(0..2)) && \initialized(s->mesh.vertices[i]+(0..2)); */
        project_local_vertex(d, s->mesh.vertices[i], &point);
        if (point.upper > result.upper)
            result.upper = point.upper;
        if (point.radius > result.radius)
            result.radius = point.radius;
    }
    out->upper = result.upper;
    out->radius = result.radius;
}

/*@ requires \is_finite(radius) && 0 <= radius <= 5e6;
    requires \is_finite(direction_norm) && 0 <= direction_norm <= 6.1;
    requires \is_finite(error_norm) && 0 <= error_norm <= 4e-14;
    requires \is_finite(polar_error) && 0 <= polar_error <= 4.1e-6;
    requires \is_finite(rotation_error) && 0 <= rotation_error <= 1;
    requires \is_finite(position_error) && 0 <= position_error <= 1e9;
    terminates \true; exits \false; assigns \nothing;
    ensures padding_domain: \is_finite(\result) && 0 <= \result <= 6.2e9;
    ensures padding_upper: (real)\result >=
        (real)radius*(((real)polar_error+rotation_error)*direction_norm+error_norm)+
        (real)position_error*direction_norm;
*/
static double project_uncertainty_padding(double radius, double direction_norm, double error_norm,
                                          double polar_error, double rotation_error,
                                          double position_error) {
    double rotation = 0.0, propagated = 0.0, direction_error = 0.0;
    double rotation_pad = 0.0, position_pad = 0.0;
    rotation = nc_upper_add(polar_error, rotation_error);
    /*@ assert rotation_range: 0 <= rotation <= 1.00001; */
    propagated = nc_upper_mul(rotation, direction_norm);
    /*@ assert propagated_range: 0 <= propagated <= 6.101; */
    direction_error = nc_upper_add(error_norm, propagated);
    /*@ assert direction_error_range: 0 <= direction_error <= 6.11; */
    /*@ assert direction_error_upper: (real)direction_error >=
      ((real)polar_error+rotation_error)*direction_norm+error_norm; */
    rotation_pad = nc_upper_mul(radius, direction_error);
    /*@ assert rotation_pad_range: 0 <= rotation_pad <= 3.1e7; */
    /*@ assert rotation_pad_upper: (real)rotation_pad >=
      (real)radius*(((real)polar_error+rotation_error)*direction_norm+error_norm); */
    position_pad = nc_upper_mul(position_error, direction_norm);
    /*@ assert position_pad_range: 0 <= position_pad <= 6.11e9; */
    return nc_upper_add(rotation_pad, position_pad);
}

/*@ predicate shape_radius_covers{L}(nc_shape *s,real radius) =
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
*/

/* The certificate depends only on the rounded components, not their storage. */
/*@ logic real project_components{L}(double *a,real x,real y,real z) =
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
*/
/*@ predicate local_projection_covers{L}(nc_shape *s,double *d,real upper,real radius) =
        nominal_projection_covers(s,(real)d[0],(real)d[1],(real)d[2],upper) &&
        shape_radius_covers(s,radius);
*/

/*@ requires \valid_read(s) && \initialized(s) && shape_parameters_valid(s);
    requires \separated(s, &__fc_errno);
    requires s->kind == NC_CONVEX ==>
        (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \separated(s->mesh.vertices[j]+(0..2), &__fc_errno));
    requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
    requires \separated(d+(..), &__fc_errno);
    requires \is_finite(d[0]) && -13 <= d[0] <= 13 &&
        \is_finite(d[1]) && -13 <= d[1] <= 13 &&
        \is_finite(d[2]) && -13 <= d[2] <= 13;
    requires \valid(out) && \separated(out,s) && \separated(out,d+(0..2));
    requires s->kind == NC_CONVEX ==>
        (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \separated(out,s->mesh.vertices[j]+(0..2)));
    terminates \true; exits \false; assigns *out;
    ensures \initialized(&out->upper) && \initialized(&out->radius);
    ensures local_upper_range: \is_finite(out->upper) && -8.2e7 <= out->upper <= 8.2e7;
    ensures local_radius_range: \is_finite(out->radius) &&
        (out->radius == -1 || 0 <= out->radius <= 5e6);
    ensures local_radius_covers: out->radius >= 0 ==>
        shape_radius_covers{Pre}(s,out->radius);
    ensures local_covered: out->radius >= 0 ==>
        local_projection_covers{Pre}(s,(double*)d,out->upper,out->radius);
*/
static void project_local_shape(const nc_shape *s, const double d[3], local_projection *out) {
    const local_projection invalid = {.upper = 0.0, .radius = -1.0};
    if (s->kind == NC_BOX) {
        project_local_box(s->half_extents, d, out);
        return;
    } else if (s->kind == NC_CYLINDER) {
        project_local_cylinder(d, s->radius, s->half_extents[2], out);
        return;
    } else if (s->kind == NC_CONVEX) {
        project_local_convex(s, d, out);
        return;
    } else if (s->kind == NC_SPHERE || s->kind == NC_CAPSULE) {
        const double *second = s->kind == NC_CAPSULE ? s->b : NULL;
        if (!projection_vector_bounded(s->a) || (second && !projection_vector_bounded(second))) {
            *out = invalid;
            return;
        }
        project_local_round_shape(d, s->a, second, s->radius, out);
        return;
    }
    *out = invalid;
}

/*@ requires \valid_read(s) && \initialized(s) && shape_parameters_valid(s);
    requires \separated(s,&__fc_errno);
    requires \valid(out) && \separated(out,s);
    requires s->kind == NC_CONVEX ==>
        (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \separated(s->mesh.vertices[j]+(0..2),&__fc_errno) &&
          \separated(out,s->mesh.vertices[j]+(0..2)));
    requires \is_finite(x) && -13 <= x <= 13 &&
          \is_finite(y) && -13 <= y <= 13 && \is_finite(z) && -13 <= z <= 13;
    terminates \true; exits \false; assigns *out;
    ensures components_initialized: \initialized(&out->upper) && \initialized(&out->radius);
    ensures components_upper_range: \is_finite(out->upper) && -8.2e7 <= out->upper <= 8.2e7;
    ensures components_radius_range: \is_finite(out->radius) &&
        (out->radius == -1 || 0 <= out->radius <= 5e6);
    ensures components_local_radius: out->radius >= 0 ==> shape_radius_covers{Pre}(s,out->radius);
    ensures components_local_support: out->radius >= 0 ==>
        nominal_projection_covers{Pre}(s,(real)x,(real)y,(real)z,out->upper);
*/
static void project_local_components(const nc_shape *s, double x, double y, double z,
                                     local_projection *out) {
    const double direction[3] = {x, y, z};
    /*@ assert local_direction_readable: \valid_read(direction+(0..2)); */
    /*@ assert local_direction_initialized: \initialized(direction+(0..2)); */
    /*@ assert local_shape_descriptor:
        \valid_read(s) && \initialized(s) && shape_parameters_numeric(s); */
    /*@ assert local_shape_convex_storage: s->kind == NC_CONVEX ==> readable_convex_vertices(s); */
    /*@ assert local_shape_parameters_ready: shape_parameters_valid(s); */
    project_local_shape(s, direction, out);
}

/* Exact hypotheses for the geometry theorem. Rounding is verified in the
 * C body; these real quantities describe the represented values. */
/*@ logic real component_column_error_sum{L}(nc_pose *t,real ux,real uy,real uz,real x,real y,real z) =
        \abs(x-exact_column_components(t,0,ux,uy,uz)) +
        \abs(y-exact_column_components(t,1,ux,uy,uz)) +
        \abs(z-exact_column_components(t,2,ux,uy,uz));
    logic real column_error_sum{L}(nc_pose *t,double *u,real x,real y,real z) =
        component_column_error_sum(t,(real)u[0],(real)u[1],(real)u[2],x,y,z);
*/
/* The pose is a value so the evidence survives reuse of the pose buffers. */
/*@ logic real pose_column_projection(nc_pose t,integer k,real ux,real uy,real uz) =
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
*/
/*@ predicate projection_value_terms{L}(nc_shape *s,nc_pose t,real ux,real uy,real uz,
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
    predicate projection_certificate_terms{L}(nc_shape *s,nc_pose *t,real ux,real uy,real uz,
      real rotation_error,real position_error,real upper,real radius,
      real x,real y,real z,real u_norm,real dot_error,real polar_error,
      real nominal,real translation) =
        projection_value_terms(s,*t,ux,uy,uz,rotation_error,position_error,upper,radius,
              x,y,z,u_norm,dot_error,polar_error,nominal,translation);
    predicate projection_certificate{L}(nc_shape *s,nc_pose *t,real ux,real uy,real uz,
      real rotation_error,real position_error,real upper,real radius) =
        projection_value_certificate(s,*t,ux,uy,uz,rotation_error,position_error,upper,radius);
*/
/*@ requires \is_finite(radius) && 0 <= radius <= 5e6;
    requires \is_finite(direction_norm) && 0 <= direction_norm <= 6.1;
    requires \is_finite(error_norm) && 0 <= error_norm <= 4e-14;
    requires \is_finite(polar_error) && 0 <= polar_error <= 4.1e-6;
    requires \is_finite(rotation_error) && 0 <= rotation_error <= 1;
    requires \is_finite(position_error) && 0 <= position_error <= 1e9;
    requires \is_finite(local_upper) && -8.2e7 <= local_upper <= 8.2e7;
    requires \is_finite(translation) && -6.2e6 <= translation <= 6.2e6;
    terminates \true; exits \false; assigns \nothing;
    ensures final_projection_range: \is_finite(\result) && -7e9 <= \result <= 7e9;
    ensures final_projection_coverage: (real)\result >= (real)local_upper+translation+
        (real)radius*(((real)polar_error+rotation_error)*direction_norm+error_norm)+
        (real)position_error*direction_norm;
*/
static double project_add_uncertainty(double local_upper, double translation, double radius,
                                      double direction_norm, double error_norm, double polar_error,
                                      double rotation_error, double position_error) {
    double padded = 0.0, projected = 0.0;
    padded = project_uncertainty_padding(radius, direction_norm, error_norm, polar_error,
                                         rotation_error, position_error);
    projected = projection_add_upper(local_upper, translation);
    /*@ assert projection_sum_domain: \is_finite(projected) && -9e7 <= projected <= 9e7; */
    return projection_add_upper(projected, padded);
}

/*@ ghost
/@ requires \valid_read(t) && \initialized(t->r+(0..8));
   terminates \true; exits \false; assigns \nothing;
   ensures projection_column_value_map: pose_column_error_sum(*t,ux,uy,uz,x,y,z) ==
       component_column_error_sum(t,ux,uy,uz,x,y,z);
@/
static void map_projection_columns(nc_pose *t,double ux,double uy,double uz,
                                   double x,double y,double z) {}
*/
/*@ ghost
/@ requires \valid_read(t) && \initialized(t->r+(0..8));
   requires 0 <= row < 3 && 0 <= col < 3;
   requires 4*\abs(pose_row_inner(t,row,col)-(row == col ? 1 : 0)) <= polar;
   terminates \true; exits \false; assigns \nothing;
   ensures projection_gram_entry_mapped:
      4*\abs(pose_value_row_inner(*t,row,col)-(row == col ? 1 : 0)) <= polar;
@/
static void map_projection_gram_entry(nc_pose *t,double polar,uint32_t row,uint32_t col) {}
*/
/*@ predicate projection_gram_value_covers(nc_pose t,real polar) =
      \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
        4*\abs(pose_value_row_inner(t,i,j)-(i == j ? 1 : 0)) <= polar;
*/
/*@ ghost
/@ requires \valid_read(t) && \initialized(t->r+(0..8));
   requires \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
      4*\abs(pose_row_inner(t,i,j)-(i == j ? 1 : 0)) <= polar;
   terminates \true; exits \false; assigns \nothing;
   ensures projection_gram_value_map: projection_gram_value_covers(*t,polar);
@/
static void map_projection_gram(nc_pose *t,double polar) {
  uint32_t row, col;
  /@ loop invariant 0 <= row <= 3;
      loop invariant gram_checked_rows: \forall integer i,j; 0 <= i < row && 0 <= j < 3 ==>
        4*\abs(pose_value_row_inner(*t,i,j)-(i == j ? 1 : 0)) <= polar;
      loop assigns row,col;
      loop variant 3-row;
  @/
  for (row = 0; row < 3; row++) {
    /@ loop invariant 0 <= col <= 3;
        loop invariant gram_checked_columns: \forall integer j; 0 <= j < col ==>
          4*\abs(pose_value_row_inner(*t,row,j)-(row == j ? 1 : 0)) <= polar;
        loop assigns col;
        loop variant 3-col;
    @/
    for (col = 0; col < 3; col++)
      map_projection_gram_entry(t,polar,row,col);
  }
}
*/
/*@ ghost
/@ requires \valid_read(t) && \initialized(t->r+(0..8)) && \initialized(t->p+(0..2));
   requires \valid_read(d+(0..2)) && \initialized(d+(0..2));
   requires pose_determinant(t) > 0;
   requires represented_dot(t->p+0,d) <= translation;
   terminates \true; exits \false; assigns \nothing;
   ensures projection_value_determinant_positive: pose_value_determinant(*t) > 0;
   ensures projection_value_translation_upper:
      pose_value_projection(*t,d[0],d[1],d[2]) <= translation;
@/
static void map_projection_pose(nc_pose *t,double *d,double translation) {}
*/
/*@ ghost
/@ requires 0 <= rotation && 0 <= position && 0 <= direction_norm && 0 <= dot_error && 0 <= polar;
   requires shape_radius_covers(s,radius) && nominal_projection_covers(s,x,y,z,nominal);
   requires component_square_sum(ux,uy,uz) <= (real)direction_norm*direction_norm;
   requires pose_column_error_sum(t,ux,uy,uz,x,y,z) <= dot_error;
   requires projection_gram_value_covers(t,polar);
   requires pose_value_determinant(t) > 0;
   requires pose_value_projection(t,ux,uy,uz) <= translation;
   requires (real)nominal + translation +
      (real)radius*(((real)polar+rotation)*direction_norm+dot_error) +
      (real)position*direction_norm <= upper;
   terminates \true; exits \false; assigns \nothing;
   ensures projection_packed: projection_value_certificate(s,t,ux,uy,uz,rotation,position,upper,radius);
@/
static void pack_projection_certificate(nc_shape *s,nc_pose t,double ux,double uy,double uz,double rotation,
    double position,double upper,double radius,double x,double y,double z,double direction_norm,
    double dot_error,double polar,double nominal,double translation) {
  /@ assert projection_terms_match:
      projection_value_terms(s,t,ux,uy,uz,rotation,position,upper,radius,
          x,y,z,direction_norm,dot_error,polar,nominal,translation); @/
}
*/
/*@ ghost
/@ requires pose_quality(pose);
   terminates \true; exits \false; assigns \nothing;
   ensures projection_gram_ready: \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
      \abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0)) <= 1.00000001e-6;
@/
static void confirm_projection_gram(nc_pose *pose) {
  /@ assert projection_gram_source: \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
      \abs(pose_row_inner(pose,i,j)-(i==j ? 1 : 0)) <= 1.00000001e-6; @/
  /@ assert projection_gram_names: \forall integer i,j;
      acceptance_row_inner(pose,i,j) == pose_row_inner(pose,i,j); @/
}
*/
/*@ ghost
/@ requires \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
      polar >= 4*\abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0));
   terminates \true; exits \false; assigns \nothing;
   ensures projection_gram_bounded: \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
      4*\abs(pose_row_inner(pose,i,j)-(i==j ? 1 : 0)) <= polar;
@/
static void confirm_projection_allowance(nc_pose *pose,double polar) {}
*/
/*@ requires \valid_read(position+(0..2)) && \initialized(position+(0..2));
    requires \valid_read(direction+(0..2)) && \initialized(direction+(0..2));
    requires \forall integer k; 0 <= k < 3 ==> \is_finite(position[k]) && -1e6 <= position[k] <= 1e6;
    requires \forall integer k; 0 <= k < 3 ==> \is_finite(direction[k]) && -2 <= direction[k] <= 2;
    terminates \true; exits \false; assigns \nothing;
    ensures position_projection_domain: \is_finite(\result) && -6.2e6 <= \result <= 6.2e6;
    ensures position_projection_upper: represented_dot((double*)position,(double*)direction) <= \result;
*/
static double project_position_upper(const double position[3], const double direction[3]) {
    /*@ assert projection_translation_terms: \abs((real)position[0]*direction[0]) <= 2e6 &&
      \abs((real)position[1]*direction[1]) <= 2e6 && \abs((real)position[2]*direction[2]) <= 2e6; */
    /*@ assert projection_translation_products:
      projection_abs_products((double*)position,(double*)direction,3) <= 6e6; */
    return projection_dot_upper(position, direction);
}

/*@ requires \valid_read(t) && \initialized(t->r+(0..8)) && \initialized(t->p+(0..2));
    requires pose_quality(t);
    requires \valid_read(direction+(0..2)) && \initialized(direction+(0..2));
    requires \valid_read(s) && \initialized(s) && shape_parameters_valid(s);
    requires \separated(s, &__fc_errno) && \separated(direction+(..), &__fc_errno);
    requires s->kind == NC_CONVEX ==>
        (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
            \separated(s->mesh.vertices[j]+(0..2), &__fc_errno));
    requires \valid(out) && \separated(out,s) && \separated(out,t) &&
        \separated(out,direction+(0..2)) && \separated(out,&__fc_errno);
    requires s->kind == NC_CONVEX ==>
        (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
            \separated(out,s->mesh.vertices[j]+(0..2)));
    terminates \true; exits \false; assigns *out;
    ensures projection_status: \result == 0 || \result == 1;
    ensures projection_result_initialized: \result == 1 ==>
        \initialized(&out->upper) && \initialized(&out->radius);
    ensures projection_radius_domain: \result == 1 ==> \is_finite(out->radius) && 0 <= out->radius <= 5e6;
    ensures projection_radius_covers: \result == 1 ==> shape_radius_covers{Pre}(s,out->radius);
    ensures projection_bound_domain: \result == 1 ==> \is_finite(out->upper) && -7e9 <= out->upper <= 7e9;
    ensures projection_has_certificate: \result == 1 ==>
        projection_certificate{Pre}(s,t,\at((real)direction[0],Pre),
            \at((real)direction[1],Pre),\at((real)direction[2],Pre),
            rotation_error,position_error,out->upper,out->radius);
*/
static int shape_projection_upper(const nc_shape *s, const nc_pose *t, const double direction[3],
                                  double rotation_error, double position_error,
                                  local_projection *out) {
    double final = 0.0, direction_norm = 0.0, polar_error = 0.0, translation = 0.0;
    if (!(0.0 <= rotation_error && rotation_error <= 1.0 && 0.0 <= position_error &&
          position_error <= 1e9))
        return 0;
    /*@ assert shape_uncertainty_input:
      \is_finite(rotation_error) && 0 <= rotation_error <= 1 &&
      \is_finite(position_error) && 0 <= position_error <= 1e9; */
    if (!(-2.0 <= direction[0] && direction[0] <= 2.0 && -2.0 <= direction[1] &&
          direction[1] <= 2.0 && -2.0 <= direction[2] && direction[2] <= 2.0))
        return 0;
    /*@ assert projection_rotation_domain: rotation_bounded(t,2); */
    /*@ assert projection_direction_slots:
      \is_finite(direction[0]) && -2 <= direction[0] <= 2 &&
      \is_finite(direction[1]) && -2 <= direction[1] <= 2 &&
      \is_finite(direction[2]) && -2 <= direction[2] <= 2; */
    /*@ assert projection_position_slots:
      \valid_read(t->p+(0..2)) && \initialized(t->p+(0..2)) &&
      \is_finite(t->p[0]) && -1e6 <= t->p[0] <= 1e6 &&
      \is_finite(t->p[1]) && -1e6 <= t->p[1] <= 1e6 &&
      \is_finite(t->p[2]) && -1e6 <= t->p[2] <= 1e6; */
    direction_norm = nc_upper_norm(direction);
    /*@ assert projection_norm_range: \is_finite(direction_norm) && 0 <= direction_norm <= 6.1; */
    /*@ assert projection_direction_norm_upper:
      component_square_sum(direction[0],direction[1],direction[2]) <=
          (real)direction_norm*direction_norm; */
    /*@ ghost confirm_projection_gram((nc_pose*)t); */
    polar_error = nc_pose_rotation_bound(t);
    /*@ ghost confirm_projection_allowance((nc_pose*)t,polar_error); */
    /*@ assert projection_gram_allowance:
      0 <= polar_error && (\forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
          4*\abs(pose_row_inner(t,i,j)-(i == j ? 1 : 0)) <= polar_error); */
    /*@ ghost map_projection_gram((nc_pose*)t,polar_error); */
    translation = project_position_upper(t->p, direction);
    double x = 0.0, y = 0.0, z = 0.0;
    x = project_rotation_column(t, direction, 0);
    y = project_rotation_column(t, direction, 1);
    z = project_rotation_column(t, direction, 2);
    /*@ assert projection_component_bounds:
      component_column_error_sum((nc_pose*)t,direction[0],direction[1],direction[2],x,y,z) <= 1.47e-14; */
    /* The absolute component errors sum to at most 1.47e-14. */
    const double error_norm = 1.5e-14;
    /*@ assert projection_shape_ready: \valid_read(s) && \initialized(s) && shape_parameters_valid(s); */
    local_projection local;
    project_local_components(s, x, y, z, &local);
    const double radius = local.radius;
    const double nominal = local.upper;
    if (radius == -1.0)
        return 0;
    /*@ assert projection_local_values:
      \is_finite(local.radius) && 0 <= local.radius <= 5e6 &&
      \is_finite(local.upper) && -8.2e7 <= local.upper <= 8.2e7; */
    final = project_add_uncertainty(nominal, translation, radius, direction_norm, error_norm,
                                    polar_error, rotation_error, position_error);
    if (!isfinite(final))
        return 0;
    /*@ assert projection_nominal_witness:
      nominal_projection_covers((nc_shape*)s,(real)x,(real)y,(real)z,nominal); */
    /*@ ghost map_projection_columns((nc_pose*)t,
      direction[0],direction[1],direction[2],x,y,z); */
    /*@ assert projection_pose_positive: pose_determinant(t) > 0; */
    /*@ assert projection_translation_handoff:
      represented_dot(t->p+0,(double*)direction) <= translation; */
    /*@ ghost map_projection_pose((nc_pose*)t,(double*)direction,translation); */
    /*@ ghost pack_projection_certificate((nc_shape*)s,*t,
          direction[0],direction[1],direction[2],
          rotation_error,position_error,final,radius,x,y,z,
          direction_norm,error_norm,polar_error,nominal,translation); */
    out->upper = final;
    out->radius = radius;
    /*@ assert world_projection_written: out->upper == final && out->radius == radius; */
    return 1;
}

/*@ predicate projection_shape_input{L}(nc_shape *s,nc_pose *t) =
        \valid_read(t) && \initialized(t->r+(0..8)) && \initialized(t->p+(0..2)) &&
        pose_quality(t) &&
        \valid_read(s) && \initialized(s) && shape_parameters_valid(s) &&
        \separated(s, &__fc_errno) &&
        (s->kind == NC_CONVEX ==>
          (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
            \separated(s->mesh.vertices[j]+(0..2), &__fc_errno)));
*/
/*@ predicate opposite_projections{L}(nc_shape *a,nc_pose *ta,nc_shape *b,nc_pose *tb,
        real ux,real uy,real uz,real ar,real ap,real br,real bp,
        real upper_a,real radius_a,real upper_b,real radius_b) =
        projection_certificate(a,ta,ux,uy,uz,ar,ap,upper_a,radius_a) &&
        projection_certificate(b,tb,-ux,-uy,-uz,br,bp,upper_b,radius_b);
    predicate pair_anchor_certificate{L}(nc_shape *a,nc_pose *ta,nc_shape *b,nc_pose *tb,
        real ux,real uy,real uz,real ar,real ap,real br,real bp) =
        \exists real upper_a,radius_a,upper_b,radius_b;
          opposite_projections(a,ta,b,tb,ux,uy,uz,ar,ap,br,bp,upper_a,radius_a,upper_b,radius_b) &&
          upper_a+upper_b < 0;
*/
/*@ ghost
/@ requires projection_certificate(a,ta,ux,uy,uz,ar,ap,upper_a,radius_a);
   requires projection_certificate(b,tb,bx,by,bz,br,bp,upper_b,radius_b);
   requires (real)bx == -(real)ux && (real)by == -(real)uy && (real)bz == -(real)uz;
   requires (real)upper_a+upper_b < 0;
   terminates \true; exits \false; assigns \nothing;
   ensures packed_anchor_pair: pair_anchor_certificate(a,ta,b,tb,ux,uy,uz,ar,ap,br,bp);
@/
static void pack_anchor_pair(nc_shape *a,nc_pose *ta,nc_shape *b,nc_pose *tb,
    double ux,double uy,double uz,double bx,double by,double bz,
    double ar,double ap,double br,double bp,
    double upper_a,double radius_a,double upper_b,double radius_b) {
  /@ assert pair_opposite_witness:
      opposite_projections(a,ta,b,tb,ux,uy,uz,ar,ap,br,bp,upper_a,radius_a,upper_b,radius_b); @/
}
*/
/*@ requires \is_finite(first) && -7e9 <= first <= 7e9;
    requires \is_finite(second) && -7e9 <= second <= 7e9;
    terminates \true; exits \false; assigns \nothing;
    ensures pair_sum_finite: \is_finite(\result) && -1.4e10 <= \result;
    ensures pair_sum_covers: (real)first+second <= \result;
*/
static double sum_anchor_projections(double first, double second) {
    return projection_add_upper(first, second);
}

/*@ requires projection_shape_input((nc_shape*)a,(nc_pose*)ta) &&
        projection_shape_input((nc_shape*)b,(nc_pose*)tb);
    requires \valid_read(direction+(0..2)) && \initialized(direction+(0..2));
    requires \separated(direction+(..),&__fc_errno);
    terminates \true; exits \false; assigns \nothing;
    ensures separation_status: \result == 0 || \result == 1;
    ensures separation_certified: \result == 1 ==>
        pair_anchor_certificate((nc_shape*)a,(nc_pose*)ta,(nc_shape*)b,(nc_pose*)tb,
            (real)direction[0],(real)direction[1],(real)direction[2],
            a_rotation,a_position,b_rotation,b_position);
*/
static int separating_projection_certified(const nc_shape *a, const nc_pose *ta, const nc_shape *b,
                                           const nc_pose *tb, const double direction[3],
                                           double a_rotation, double a_position, double b_rotation,
                                           double b_position) {
    if (!isfinite(direction[0]) || fabs(direction[0]) > 2.0 || !isfinite(direction[1]) ||
        fabs(direction[1]) > 2.0 || !isfinite(direction[2]) || fabs(direction[2]) > 2.0)
        return 0;
    /*@ assert checked_projection_direction:
      \is_finite(direction[0]) && -2 <= direction[0] <= 2 &&
      \is_finite(direction[1]) && -2 <= direction[1] <= 2 &&
      \is_finite(direction[2]) && -2 <= direction[2] <= 2; */
    local_projection first = {.upper = 0.0, .radius = 0.0};
    if (!shape_projection_upper(a, ta, direction, a_rotation, a_position, &first))
        return 0;
    const double negative[3] = {-direction[0], -direction[1], -direction[2]};
    /*@ assert opposite_components:
        (real)negative[0] == -(real)direction[0] &&
        (real)negative[1] == -(real)direction[1] &&
        (real)negative[2] == -(real)direction[2]; */
    local_projection second = {.upper = 0.0, .radius = 0.0};
    if (!shape_projection_upper(b, tb, negative, b_rotation, b_position, &second))
        return 0;
    double projection_sum = 0.0;
    projection_sum = sum_anchor_projections(first.upper, second.upper);
    if (!(projection_sum < 0.0))
        return 0;
    /*@ assert negative_anchor_upper: \is_finite(projection_sum) &&
      -1.4e10 <= projection_sum < 0 && (real)first.upper+second.upper <= projection_sum; */
    /*@ ghost pack_anchor_pair((nc_shape*)a,(nc_pose*)ta,(nc_shape*)b,(nc_pose*)tb,
      direction[0],direction[1],direction[2],negative[0],negative[1],negative[2],
      a_rotation,a_position,b_rotation,b_position,
      first.upper,first.radius,second.upper,second.radius); */
    return 1;
}

/* Simplex points are ordered oldest-to-newest. Degenerate searches are never
 * reported clear: the iteration/degeneracy exits return INDETERMINATE.
 */
/*@ predicate simplex_input{L}(double (*points)[3], integer count) =
      \forall integer row; 0 <= row < count ==>
        \initialized(points[row]+(0..2)) && support_vector_bounded(points[row]+0,1e9);
*/

/*@ requires \valid_read(older+(0..2)) && \initialized(older+(0..2));
    requires \valid_read(newest+(0..2)) && \initialized(newest+(0..2));
    requires support_vector_bounded((double*)older,1e9) && support_vector_bounded((double*)newest,1e9);
    requires \valid(x) && \valid(y) && \valid(z);
    requires \separated(x,y,z) && \separated(older+(0..2),x) && \separated(older+(0..2),y) &&
        \separated(older+(0..2),z) && \separated(newest+(0..2),x) &&
        \separated(newest+(0..2),y) && \separated(newest+(0..2),z);
    terminates \true; exits \false; assigns *x,*y,*z;
    ensures line_choice_count: 1 <= \result <= 2;
    ensures line_choice_x: \initialized(x) && \is_finite(*x) && -1.3e29 <= *x <= 1.3e29;
    ensures line_choice_y: \initialized(y) && \is_finite(*y) && -1.3e29 <= *y <= 1.3e29;
    ensures line_choice_z: \initialized(z) && \is_finite(*z) && -1.3e29 <= *z <= 1.3e29;
    ensures line_choice_vertex_direction: \result == 1 ==>
        (real)*x == -\old((real)newest[0]) &&
        (real)*y == -\old((real)newest[1]) &&
        (real)*z == -\old((real)newest[2]);
*/
static uint32_t choose_line(const double older[3], const double newest[3], double *x, double *y,
                            double *z) {
    const double to_origin[3] = {-newest[0], -newest[1], -newest[2]};
    double edge[3] = {0.0};
    subtract(older, newest, edge);
    /*@ assert line_edge_components: \is_finite(edge[0]) && -2.1e9 <= edge[0] <= 2.1e9 &&
        \is_finite(edge[1]) && -2.1e9 <= edge[1] <= 2.1e9 &&
        \is_finite(edge[2]) && -2.1e9 <= edge[2] <= 2.1e9; */
    /*@ assert line_to_origin_components: \is_finite(to_origin[0]) && -1e9 <= to_origin[0] <= 1e9 &&
        \is_finite(to_origin[1]) && -1e9 <= to_origin[1] <= 1e9 &&
        \is_finite(to_origin[2]) && -1e9 <= to_origin[2] <= 1e9; */
    if (nc_dot(edge, to_origin) <= 0.0) {
        *x = to_origin[0];
        *y = to_origin[1];
        *z = to_origin[2];
        return 1;
    }

    double next[3] = {0.0};
    /*@ assert line_edge_reusable: \initialized(edge+(0..2)) && support_vector_bounded(edge+0,3e9); */
    /*@ assert line_origin_reusable:
        \initialized(to_origin+(0..2)) && support_vector_bounded((double*)to_origin,3e9); */
    triple(edge, to_origin, edge, next);
    /*@ assert line_out_components: \is_finite(next[0]) && -1.3e29 <= next[0] <= 1.3e29 &&
        \is_finite(next[1]) && -1.3e29 <= next[1] <= 1.3e29 &&
        \is_finite(next[2]) && -1.3e29 <= next[2] <= 1.3e29; */
    *x = next[0];
    *y = next[1];
    *z = next[2];
    return 2;
}

/*@ requires \valid(p+(0..1)) && \valid(n) && \valid(d+(0..2));
    requires \initialized(n) && *n == 2;
    requires \initialized(p[0]+(0..2)) && support_vector_bounded(p[0]+0,1e9);
    requires \initialized(p[1]+(0..2)) && support_vector_bounded(p[1]+0,1e9);
    requires \separated(p+(0..1),n,d+(0..2),&__fc_errno);
    terminates \true; exits \false;
    assigns ((double *)p)[0..2],*n,d[0..2];
    ensures line_count: \initialized(n) && 1 <= *n <= 2;
    ensures line_first_point: \initialized(p[0]+(0..2)) && support_vector_bounded(p[0]+0,1e9);
    ensures line_second_point: *n == 2 ==>
      \initialized(p[1]+(0..2)) && support_vector_bounded(p[1]+0,1e9);
    ensures line_direction: \initialized(d+(0..2)) && support_vector_bounded(d,1.3e29);
    ensures line_active_points: simplex_input(p,*n);
    ensures line_keeps_segment: *n == 2 ==>
        (\forall integer i,j; 0 <= i < 2 && 0 <= j < 3 ==> p[i][j] == \old(p[i][j]));
    ensures line_keeps_newest_vertex: *n == 1 ==>
        (\forall integer j; 0 <= j < 3 ==> p[0][j] == \old(p[1][j]));
    ensures line_vertex_direction: *n == 1 ==>
        (real)d[0] == -\old((real)p[1][0]) &&
        (real)d[1] == -\old((real)p[1][1]) &&
        (real)d[2] == -\old((real)p[1][2]);
*/
static void line(double (*p)[3], uint32_t *n, double d[3]) {
    const double ax = p[1][0], ay = p[1][1], az = p[1][2];
    double dx = 0.0, dy = 0.0, dz = 0.0;
    uint32_t count = 0;
    count = choose_line(p[0], p[1], &dx, &dy, &dz);
    if (count == 1) {
        p[0][0] = ax;
        p[0][1] = ay;
        p[0][2] = az;
        *n = 1;
    }
    d[0] = dx;
    d[1] = dy;
    d[2] = dz;
}

/*@ logic real simplex_rounded_dot(real x,real y,real z,real u,real v,real w) =
        \let first = (real)\round_double(\NearestEven,x*u);
        \let second = (real)\round_double(\NearestEven,y*v);
        \let third = (real)\round_double(\NearestEven,z*w);
        \let sum = (real)\round_double(\NearestEven,first+second);
        (real)\round_double(\NearestEven,sum+third);
*/
/*@ requires \is_finite(x) && \is_finite(y) && \is_finite(z) &&
        \is_finite(u) && \is_finite(v) && \is_finite(w);
    requires -2e29 <= x <= 2e29 && -2e29 <= y <= 2e29 && -2e29 <= z <= 2e29;
    requires -2.1e9 <= u <= 2.1e9 && -2.1e9 <= v <= 2.1e9 && -2.1e9 <= w <= 2.1e9;
    terminates \true; exits \false; assigns \nothing;
    ensures simplex_dot_result: \is_finite(\result) &&
        (real)\result == simplex_rounded_dot(x,y,z,u,v,w);
*/
static inline double simplex_dot_values(double x, double y, double z, double u, double v,
                                        double w) {
    const double first = x * u, second = y * v, third = z * w;
    /*@ assert simplex_dot_first_range: \is_finite(first) && -4.3e38 <= first <= 4.3e38; */
    /*@ assert simplex_dot_second_range: \is_finite(second) && -4.3e38 <= second <= 4.3e38; */
    /*@ assert simplex_dot_third_range: \is_finite(third) && -4.3e38 <= third <= 4.3e38; */
    const double sum = first + second;
    /*@ assert simplex_dot_partial_range: \is_finite(sum) && -8.7e38 <= sum <= 8.7e38; */
    return sum + third;
}

typedef enum {
    NC_TRIANGLE_EDGE_AB,
    NC_TRIANGLE_EDGE_AC,
    NC_TRIANGLE_FRONT,
    NC_TRIANGLE_BACK,
} triangle_region;

/*@ logic real triangle_dot{L}(double *direction, double *origin) =
      simplex_rounded_dot(direction[0],direction[1],direction[2],origin[0],origin[1],origin[2]);
    logic real triangle_cross_dot{L}(double *a, double *b, double *origin) =
      simplex_rounded_dot(
        cross_binary64_component(a[1],b[2],a[2],b[1]),
        cross_binary64_component(a[2],b[0],a[0],b[2]),
        cross_binary64_component(a[0],b[1],a[1],b[0]),
        origin[0],origin[1],origin[2]);
    logic integer triangle_rounded_region{L}(double *ab,double *ac,double *ao,double *face) =
      triangle_cross_dot(face,ac,ao) > 0.0 ?
        (triangle_dot(ac,ao) > 0.0 ? NC_TRIANGLE_EDGE_AC : NC_TRIANGLE_EDGE_AB) :
        (triangle_cross_dot(ab,face,ao) > 0.0 ? NC_TRIANGLE_EDGE_AB :
          (triangle_dot(face,ao) > 0.0 ? NC_TRIANGLE_FRONT : NC_TRIANGLE_BACK));
*/
/*@ requires \valid_read(ab+(0..2)) && \initialized(ab+(0..2));
    requires \valid_read(ac+(0..2)) && \initialized(ac+(0..2));
    requires \valid_read(ao+(0..2)) && \initialized(ao+(0..2));
    requires support_vector_bounded((double*)ab,2.1e9) && support_vector_bounded((double*)ac,2.1e9);
    requires support_vector_bounded((double*)ao,1e9);
    requires \valid_read(face+(0..2)) && \initialized(face+(0..2));
    requires support_vector_bounded((double*)face,2e19);
    terminates \true; exits \false; assigns \nothing;
    ensures triangle_region_evaluated: \result ==
      triangle_rounded_region((double*)ab,(double*)ac,(double*)ao,(double*)face);
    ensures triangle_region_domain: NC_TRIANGLE_EDGE_AB <= \result <= NC_TRIANGLE_BACK;
*/
static triangle_region choose_triangle(const double ab[3], const double ac[3], const double ao[3],
                                       const double face[3]) {
    /*@ assert triangle_ab_components:
        \is_finite(ab[0]) && -2.1e9 <= ab[0] <= 2.1e9 &&
        \is_finite(ab[1]) && -2.1e9 <= ab[1] <= 2.1e9 &&
        \is_finite(ab[2]) && -2.1e9 <= ab[2] <= 2.1e9; */
    /*@ assert triangle_ac_components:
        \is_finite(ac[0]) && -2.1e9 <= ac[0] <= 2.1e9 &&
        \is_finite(ac[1]) && -2.1e9 <= ac[1] <= 2.1e9 &&
        \is_finite(ac[2]) && -2.1e9 <= ac[2] <= 2.1e9; */
    /*@ assert triangle_ao_components:
        \is_finite(ao[0]) && -1e9 <= ao[0] <= 1e9 &&
        \is_finite(ao[1]) && -1e9 <= ao[1] <= 1e9 &&
        \is_finite(ao[2]) && -1e9 <= ao[2] <= 1e9; */
    const double ax = ao[0], ay = ao[1], az = ao[2];
    const double cx = ac[0], cy = ac[1], cz = ac[2];
    double outside[3] = {0.0};
    /*@ assert triangle_face_components:
        \is_finite(face[0]) && -2e19 <= face[0] <= 2e19 &&
        \is_finite(face[1]) && -2e19 <= face[1] <= 2e19 &&
        \is_finite(face[2]) && -2e19 <= face[2] <= 2e19; */
    const double nx = face[0], ny = face[1], nz = face[2];
    /*@ assert triangle_normal_snapshot_range:
        \is_finite(nx) && -2e19 <= nx <= 2e19 &&
        \is_finite(ny) && -2e19 <= ny <= 2e19 &&
        \is_finite(nz) && -2e19 <= nz <= 2e19; */
    /*@ assert triangle_normal_dot_range:
        -2e29 <= nx <= 2e29 && -2e29 <= ny <= 2e29 && -2e29 <= nz <= 2e29; */
    triangle_region region = NC_TRIANGLE_EDGE_AB;
    nc_cross(face, ac, outside);
    /*@ assert triangle_forward_components:
        \is_finite(outside[0]) && -1.3e29 <= outside[0] <= 1.3e29 &&
        \is_finite(outside[1]) && -1.3e29 <= outside[1] <= 1.3e29 &&
        \is_finite(outside[2]) && -1.3e29 <= outside[2] <= 1.3e29; */
    double forward = 0.0;
    forward = simplex_dot_values(outside[0], outside[1], outside[2], ax, ay, az);
    /*@ assert triangle_forward_score: (real)forward ==
        triangle_cross_dot{Pre}((double*)face,(double*)ac,(double*)ao); */
    if (forward > 0.0) {
        double edge = 0.0;
        edge = simplex_dot_values(cx, cy, cz, ax, ay, az);
        /*@ assert triangle_edge_score: (real)edge == triangle_dot{Pre}((double*)ac,(double*)ao); */
        if (edge > 0.0)
            region = NC_TRIANGLE_EDGE_AC;
    } else {
        /*@ assert triangle_reverse_input_ranges:
          \abs((real)ab[0]) <= 3e9 && \abs((real)ab[1]) <= 3e9 && \abs((real)ab[2]) <= 3e9 &&
          \abs((real)face[0]) <= 2e19 && \abs((real)face[1]) <= 2e19 && \abs((real)face[2]) <= 2e19; */
        nc_cross(ab, face, outside);
        /*@ assert triangle_reverse_components:
          \is_finite(outside[0]) && -1.3e29 <= outside[0] <= 1.3e29 &&
          \is_finite(outside[1]) && -1.3e29 <= outside[1] <= 1.3e29 &&
          \is_finite(outside[2]) && -1.3e29 <= outside[2] <= 1.3e29; */
        /*@ assert triangle_reverse_dot_inputs:
          -2e29 <= outside[0] <= 2e29 && -2e29 <= outside[1] <= 2e29 && -2e29 <= outside[2] <= 2e29; */
        double reverse = 0.0;
        reverse = simplex_dot_values(outside[0], outside[1], outside[2], ax, ay, az);
        /*@ assert triangle_reverse_score: (real)reverse ==
          triangle_cross_dot{Pre}((double*)ab,(double*)face,(double*)ao); */
        if (reverse <= 0.0) {
            /*@ assert triangle_final_normal_bounds:
            -2e29 <= nx <= 2e29 && -2e29 <= ny <= 2e29 && -2e29 <= nz <= 2e29; */
            double plane = 0.0;
            plane = simplex_dot_values(nx, ny, nz, ax, ay, az);
            /*@ assert triangle_plane_score: (real)plane == triangle_dot{Pre}((double*)face,(double*)ao); */
            region = plane > 0.0 ? NC_TRIANGLE_FRONT : NC_TRIANGLE_BACK;
        }
    }
    return region;
}

/*@ requires \valid_read(oldest+(0..2)) && \initialized(oldest+(0..2));
    requires \valid_read(middle+(0..2)) && \initialized(middle+(0..2));
    requires \valid_read(newest+(0..2)) && \initialized(newest+(0..2));
    requires support_vector_bounded((double*)oldest,1e9) &&
        support_vector_bounded((double*)middle,1e9) && support_vector_bounded((double*)newest,1e9);
    requires \valid(x) && \valid(y) && \valid(z) && \separated(x,y,z);
    terminates \true; exits \false; assigns *x,*y,*z;
    ensures triangle_plan_region: NC_TRIANGLE_EDGE_AB <= \result <= NC_TRIANGLE_BACK;
    ensures triangle_plan_x: \initialized(x) && \is_finite(*x) && -1.3e29 <= *x <= 1.3e29;
    ensures triangle_plan_y: \initialized(y) && \is_finite(*y) && -1.3e29 <= *y <= 1.3e29;
    ensures triangle_plan_z: \initialized(z) && \is_finite(*z) && -1.3e29 <= *z <= 1.3e29;
*/
static triangle_region plan_triangle(const double oldest[3], const double middle[3],
                                     const double newest[3], double *x, double *y, double *z) {
    const double ab[3] = {middle[0] - newest[0], middle[1] - newest[1], middle[2] - newest[2]};
    const double ac[3] = {oldest[0] - newest[0], oldest[1] - newest[1], oldest[2] - newest[2]};
    const double ao[3] = {-newest[0], -newest[1], -newest[2]};
    /*@ assert triangle_edges_ready:
        support_vector_bounded((double*)ab,2.1e9) && support_vector_bounded((double*)ac,2.1e9) &&
        support_vector_bounded((double*)ao,1e9); */
    /*@ assert triangle_normal_ab_components:
        \is_finite(ab[0]) && -2.1e9 <= ab[0] <= 2.1e9 &&
        \is_finite(ab[1]) && -2.1e9 <= ab[1] <= 2.1e9 &&
        \is_finite(ab[2]) && -2.1e9 <= ab[2] <= 2.1e9; */
    /*@ assert triangle_normal_ac_components:
        \is_finite(ac[0]) && -2.1e9 <= ac[0] <= 2.1e9 &&
        \is_finite(ac[1]) && -2.1e9 <= ac[1] <= 2.1e9 &&
        \is_finite(ac[2]) && -2.1e9 <= ac[2] <= 2.1e9; */
    double next[3] = {0.0};
    /*@ assert triangle_plan_storage: \valid(x) && \valid(y) && \valid(z); */
    nc_cross(ab, ac, next);
    /*@ assert triangle_normal_ready:
        \initialized(next+(0..2)) && support_vector_bounded(next+0,2e19); */
    /*@ assert triangle_ab_after_normal:
        \is_finite(ab[0]) && -2.1e9 <= ab[0] <= 2.1e9 &&
        \is_finite(ab[1]) && -2.1e9 <= ab[1] <= 2.1e9 &&
        \is_finite(ab[2]) && -2.1e9 <= ab[2] <= 2.1e9; */
    /*@ assert triangle_ac_after_normal:
        \is_finite(ac[0]) && -2.1e9 <= ac[0] <= 2.1e9 &&
        \is_finite(ac[1]) && -2.1e9 <= ac[1] <= 2.1e9 &&
        \is_finite(ac[2]) && -2.1e9 <= ac[2] <= 2.1e9; */
    /*@ assert triangle_ao_after_normal:
        \is_finite(ao[0]) && -1e9 <= ao[0] <= 1e9 &&
        \is_finite(ao[1]) && -1e9 <= ao[1] <= 1e9 &&
        \is_finite(ao[2]) && -1e9 <= ao[2] <= 1e9; */
    /*@ assert triangle_classifier_edges:
        support_vector_bounded((double*)ab,2.1e9) && support_vector_bounded((double*)ac,2.1e9); */
    /*@ assert triangle_classifier_origin: support_vector_bounded((double*)ao,1e9); */
    triangle_region region = NC_TRIANGLE_EDGE_AB;
    region = choose_triangle(ab, ac, ao, next);
    if (region == NC_TRIANGLE_EDGE_AC) {
        /*@ assert triangle_ac_for_triple:
          \initialized(ac+(0..2)) && support_vector_bounded((double*)ac,3e9) &&
          \initialized(ao+(0..2)) && support_vector_bounded((double*)ao,3e9); */
        triple(ac, ao, ac, next);
    }
    /*@ assert triangle_next_components:
        \is_finite(next[0]) && -1.3e29 <= next[0] <= 1.3e29 &&
        \is_finite(next[1]) && -1.3e29 <= next[1] <= 1.3e29 &&
        \is_finite(next[2]) && -1.3e29 <= next[2] <= 1.3e29; */
    double nx = next[0], ny = next[1], nz = next[2];
    if (region == NC_TRIANGLE_BACK) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
    }
    *x = nx;
    *y = ny;
    *z = nz;
    return region;
}

/*@ requires \valid(p+(0..2));
    requires \valid(n);
    requires \valid(d+(0..2));
    requires \initialized(n) && *n == 3;
    requires \initialized(p[0]+(0..2)) && support_vector_bounded(p[0]+0,1e9);
    requires \initialized(p[1]+(0..2)) && support_vector_bounded(p[1]+0,1e9);
    requires \initialized(p[2]+(0..2)) && support_vector_bounded(p[2]+0,1e9);
    requires \separated(p+(0..2),n,d+(0..2),&__fc_errno);
    terminates \true; exits \false;
    assigns ((double *)p)[0..5],*n,d[0..2];
    ensures triangle_count: \initialized(n) && 1 <= *n <= 3;
    ensures triangle_direction: \initialized(d+(0..2)) && support_vector_bounded(d,1.3e29);
    ensures triangle_points: simplex_input(p,*n);
    ensures triangle_newest_point:
      \forall integer j; 0 <= j < 3 ==> p[*n-1][j] == \old(p[2][j]);
    ensures triangle_edge_retains_old_point:
      *n == 2 ==> (\exists integer row; 0 <= row <= 1 &&
        (\forall integer j; 0 <= j < 3 ==> p[0][j] == \old(p[row][j])));
    ensures triangle_singleton_direction: *n == 1 ==>
      (\forall integer j; 0 <= j < 3 ==> (real)d[j] == -\old((real)p[2][j]));
*/
static void triangle(double (*p)[3], uint32_t *n, double d[3]) {
    const double cx = p[0][0], cy = p[0][1], cz = p[0][2];
    const double bx = p[1][0], by = p[1][1], bz = p[1][2];
    const double ax = p[2][0], ay = p[2][1], az = p[2][2];
    double dx = 0.0, dy = 0.0, dz = 0.0;
    triangle_region region = NC_TRIANGLE_EDGE_AB;
    region = plan_triangle(p[0], p[1], p[2], &dx, &dy, &dz);
    if (region == NC_TRIANGLE_EDGE_AB) {
        p[0][0] = bx;
        p[0][1] = by;
        p[0][2] = bz;
        p[1][0] = ax;
        p[1][1] = ay;
        p[1][2] = az;
        *n = 2;
        line(p, n, d);
        return;
    }
    if (region == NC_TRIANGLE_EDGE_AC) {
        p[1][0] = ax;
        p[1][1] = ay;
        p[1][2] = az;
        *n = 2;
    } else if (region == NC_TRIANGLE_BACK) {
        p[0][0] = bx;
        p[0][1] = by;
        p[0][2] = bz;
        p[1][0] = cx;
        p[1][1] = cy;
        p[1][2] = cz;
    }
    d[0] = dx;
    d[1] = dy;
    d[2] = dz;
}

/*@ predicate tetrahedron_edge{L}(double *e) =
      \valid_read(e+(0..2)) && \initialized(e+(0..2)) &&
      support_vector_bounded(e,2.1e9);
*/
/*@ logic real tetrahedron_oriented_score(real x,real y,real z,real u,real v,real w,
        real tx,real ty,real tz) =
      simplex_rounded_dot(x,y,z,u,v,w) > 0.0 ?
        simplex_rounded_dot(-x,-y,-z,tx,ty,tz) :
        simplex_rounded_dot(x,y,z,tx,ty,tz);
    logic real tetrahedron_score{L}(double *a,double *b,double *opposite,double *ao) =
      tetrahedron_oriented_score(
        cross_binary64_component(a[1],b[2],a[2],b[1]),
        cross_binary64_component(a[2],b[0],a[0],b[2]),
        cross_binary64_component(a[0],b[1],a[1],b[0]),
        opposite[0],opposite[1],opposite[2],ao[0],ao[1],ao[2]);
    predicate tetrahedron_outside{L}(double (*edges)[3],double *ao,integer face) =
      tetrahedron_score(edges[face]+0,edges[(face+1)%3]+0,edges[(face+2)%3]+0,ao) > 0.0;
*/
/*@ requires tetrahedron_edge((double*)a) && tetrahedron_edge((double*)b) &&
        tetrahedron_edge((double*)opposite);
    requires \valid_read(ao+(0..2)) && \initialized(ao+(0..2)) &&
        support_vector_bounded((double*)ao,1e9);
    terminates \true; exits \false; assigns \nothing;
    ensures tetrahedron_face_boolean: 0 <= \result <= 1;
    ensures tetrahedron_face_evaluated: (\result == 1) <==>
        tetrahedron_score((double*)a,(double*)b,(double*)opposite,(double*)ao) > 0.0;
*/
static int tetrahedron_face_is_outside(const double a[3], const double b[3],
                                       const double opposite[3], const double ao[3]) {
    /*@ assert tetrahedron_first_edge_components:
        \is_finite(a[0]) && -2.1e9 <= a[0] <= 2.1e9 &&
        \is_finite(a[1]) && -2.1e9 <= a[1] <= 2.1e9 &&
        \is_finite(a[2]) && -2.1e9 <= a[2] <= 2.1e9; */
    /*@ assert tetrahedron_second_edge_components:
        \is_finite(b[0]) && -2.1e9 <= b[0] <= 2.1e9 &&
        \is_finite(b[1]) && -2.1e9 <= b[1] <= 2.1e9 &&
        \is_finite(b[2]) && -2.1e9 <= b[2] <= 2.1e9; */
    const double u = opposite[0], v = opposite[1], w = opposite[2];
    const double tx = ao[0], ty = ao[1], tz = ao[2];
    double normal[3] = {0.0};
    nc_cross(a, b, normal);
    const double x = normal[0], y = normal[1], z = normal[2];
    /*@ assert tetrahedron_cross_values:
        x == cross_binary64_component(a[1],b[2],a[2],b[1]) &&
        y == cross_binary64_component(a[2],b[0],a[0],b[2]) &&
        z == cross_binary64_component(a[0],b[1],a[1],b[0]); */
    /*@ assert tetrahedron_face_inputs:
        u == opposite[0] && v == opposite[1] && w == opposite[2] &&
        tx == ao[0] && ty == ao[1] && tz == ao[2]; */
    /*@ assert tetrahedron_face_expanded_score:
        tetrahedron_score((double*)a,(double*)b,(double*)opposite,(double*)ao) ==
        tetrahedron_oriented_score(x,y,z,u,v,w,tx,ty,tz); */
    /*@ assert tetrahedron_normal_values:
        \is_finite(x) && -2e19 <= x <= 2e19 &&
        \is_finite(y) && -2e19 <= y <= 2e19 &&
        \is_finite(z) && -2e19 <= z <= 2e19; */
    /*@ assert tetrahedron_origin_bounds:
        \is_finite(tx) && -1e9 <= tx <= 1e9 &&
        \is_finite(ty) && -1e9 <= ty <= 1e9 &&
        \is_finite(tz) && -1e9 <= tz <= 1e9; */
    double orientation = 0.0;
    orientation = simplex_dot_values(x, y, z, u, v, w);
    double score = 0.0;
    if (orientation > 0.0) {
        const double nx = -x, ny = -y, nz = -z;
        /*@ assert tetrahedron_negated_normal:
        \is_finite(nx) && (real)nx == -(real)x &&
        \is_finite(ny) && (real)ny == -(real)y &&
        \is_finite(nz) && (real)nz == -(real)z; */
        score = simplex_dot_values(nx, ny, nz, tx, ty, tz);
    } else {
        score = simplex_dot_values(x, y, z, tx, ty, tz);
    }
    /*@ assert tetrahedron_oriented_value:
        (real)score == tetrahedron_oriented_score(x,y,z,u,v,w,tx,ty,tz); */
    /*@ assert tetrahedron_face_score:
        (real)score == tetrahedron_score((double*)a,(double*)b,(double*)opposite,(double*)ao); */
    return score > 0.0;
}

/*@ requires \valid_read(edges+(0..2)) &&
      (\forall integer i; 0 <= i < 3 ==> tetrahedron_edge((double*)&edges[i][0]));
    requires \valid_read(ao+(0..2)) && \initialized(ao+(0..2));
    requires support_vector_bounded((double*)ao,1e9);
    terminates \true; exits \false; assigns \nothing;
    ensures tetrahedron_face_index: 0 <= \result <= 3;
    ensures tetrahedron_prior_faces: \forall integer i; 0 <= i < \result ==>
        !tetrahedron_outside((double(*)[3])edges,(double*)ao,i);
    ensures tetrahedron_selected_face: \result < 3 ==>
        tetrahedron_outside((double(*)[3])edges,(double*)ao,\result);
*/
static uint32_t tetrahedron_outside_face(const double (*edges)[3], const double ao[3]) {
    uint32_t face;
    /*@ loop invariant 0 <= face <= 3;
      loop invariant tetrahedron_face_prefix: \forall integer i; 0 <= i < face ==>
          !tetrahedron_outside((double(*)[3])edges,(double*)ao,i);
      loop assigns face;
      loop variant 3 - face;
  */
    for (face = 0; face < 3; face++) {
        const uint32_t j = (face + 1u) % 3u, k = (face + 2u) % 3u;
        /*@ assert tetrahedron_face_rows:
          tetrahedron_edge((double*)&edges[face][0]) &&
          tetrahedron_edge((double*)&edges[j][0]) &&
          tetrahedron_edge((double*)&edges[k][0]); */
        if (tetrahedron_face_is_outside(edges[face], edges[j], edges[k], ao))
            return face;
        /*@ assert tetrahedron_face_rejected:
          !tetrahedron_outside((double(*)[3])edges,(double*)ao,face); */
    }
    return 3;
}

/*@ requires \valid_read(p+(0..3));
    requires \initialized(p[0]+(0..2)) && support_vector_bounded((double*)&p[0][0],1e9);
    requires \initialized(p[1]+(0..2)) && support_vector_bounded((double*)&p[1][0],1e9);
    requires \initialized(p[2]+(0..2)) && support_vector_bounded((double*)&p[2][0],1e9);
    requires \initialized(p[3]+(0..2)) && support_vector_bounded((double*)&p[3][0],1e9);
    terminates \true; exits \false; assigns \nothing;
    ensures tetrahedron_reduction_face: 0 <= \result <= 3;
*/
static uint32_t tetrahedron_reduction(const double (*p)[3]) {
    const double ax = p[3][0], ay = p[3][1], az = p[3][2];
    const double edges[3][3] = {{p[0][0] - ax, p[0][1] - ay, p[0][2] - az},
                                {p[1][0] - ax, p[1][1] - ay, p[1][2] - az},
                                {p[2][0] - ax, p[2][1] - ay, p[2][2] - az}};
    const double ao[3] = {-ax, -ay, -az};
    /*@ assert tetrahedron_first_edge_ready: tetrahedron_edge((double*)&edges[0][0]); */
    /*@ assert tetrahedron_second_edge_ready: tetrahedron_edge((double*)&edges[1][0]); */
    /*@ assert tetrahedron_third_edge_ready: tetrahedron_edge((double*)&edges[2][0]); */
    /*@ assert tetrahedron_edges_ready:
        \forall integer i; 0 <= i < 3 ==> tetrahedron_edge((double*)&edges[i][0]); */
    /*@ assert tetrahedron_origin_ready:
        \initialized(ao+(0..2)) && support_vector_bounded((double*)ao,1e9); */
    return tetrahedron_outside_face(edges, ao);
}

/*@ requires \valid(p+(0..3)) && \valid(n) && \valid(direction+(0..2));
    requires \initialized(n) && *n == 4;
    requires \initialized(p[0]+(0..2)) && support_vector_bounded(p[0]+0,1e9);
    requires \initialized(p[1]+(0..2)) && support_vector_bounded(p[1]+0,1e9);
    requires \initialized(p[2]+(0..2)) && support_vector_bounded(p[2]+0,1e9);
    requires \initialized(p[3]+(0..2)) && support_vector_bounded(p[3]+0,1e9);
    requires \separated(p+(0..3),n,direction+(0..2),&__fc_errno);
    terminates \true; exits \false;
    assigns ((double *)p)[0..8],*n,direction[0..2];
    ensures tetrahedron_status: 0 <= \result <= 1;
    ensures tetrahedron_contact_count: \result == 1 ==> *n == 4;
    ensures tetrahedron_contact_points: \result == 1 ==>
      (\forall integer i,j; 0 <= i < 4 && 0 <= j < 3 ==> p[i][j] == \old(p[i][j]));
    ensures tetrahedron_count: \result == 0 ==> \initialized(n) && 1 <= *n <= 3;
    ensures tetrahedron_direction: \result == 0 ==>
      \initialized(direction+(0..2)) && support_vector_bounded(direction,1.3e29);
    ensures tetrahedron_points: \result == 0 ==> simplex_input(p,*n);
    ensures tetrahedron_newest_point: \result == 0 ==>
      (\forall integer j; 0 <= j < 3 ==> p[*n-1][j] == \old(p[3][j]));
    ensures tetrahedron_singleton_direction: \result == 0 && *n == 1 ==>
      (\forall integer j; 0 <= j < 3 ==> (real)direction[j] == -\old((real)p[3][j]));
*/
static int tetrahedron(double (*p)[3], uint32_t *n, double direction[3]) {
    uint32_t face = 0;
    face = tetrahedron_reduction((const double(*)[3])p);
    if (face == 3)
        return 1;

    const uint32_t j = (face + 1u) % 3u;
    /*@ assert tetrahedron_next_vertex: 0 <= face < 3 && 0 <= j < 3; */
    /*@ assert tetrahedron_retained_rows:
        \initialized(p[face]+(0..2)) && support_vector_bounded(p[face]+0,1e9) &&
        \initialized(p[j]+(0..2)) && support_vector_bounded(p[j]+0,1e9); */
    const double ax = p[3][0], ay = p[3][1], az = p[3][2];
    const double bx = p[face][0], by = p[face][1], bz = p[face][2];
    const double cx = p[j][0], cy = p[j][1], cz = p[j][2];
    p[0][0] = cx;
    p[0][1] = cy;
    p[0][2] = cz;
    p[1][0] = bx;
    p[1][1] = by;
    p[1][2] = bz;
    p[2][0] = ax;
    p[2][1] = ay;
    p[2][2] = az;
    *n = 3;
    triangle(p, n, direction);
    return 0;
}

typedef enum {
    NC_DIRECTION_INDETERMINATE,
    NC_DIRECTION_CONTACT,
    NC_DIRECTION_PROPOSED,
    NC_DIRECTION_CONTINUE,
} direction_search_status;

/*@ predicate search_pose{L}(nc_pose *t) =
        \valid_read(t) && \initialized(t->r+(0..8)) && \initialized(t->p+(0..2)) &&
        rotation_bounded(t,1.01) && translation_bounded(t,1e6);
    predicate search_shape{L}(nc_shape *s) =
        \valid_read(s) && \initialized(s) && shape_parameters_numeric(s) &&
        (s->kind == NC_CONVEX ==> readable_convex_vertices(s)) &&
        \separated(s,&__fc_errno) &&
        (s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \separated(s->mesh.vertices[j]+(0..2),&__fc_errno)));
    predicate search_layout{Before,After}(nc_shape *s) =
        \at(s->kind,After) == \at(s->kind,Before) &&
        \at(s->mesh.vertices,After) == \at(s->mesh.vertices,Before) &&
        \at(s->mesh.vertex_count,After) == \at(s->mesh.vertex_count,Before);
    predicate search_cell_kept{Before,After}(double *p) =
        (\at(\is_finite(*p),After) <==> \at(\is_finite(*p),Before)) &&
        \at((real)*p,After) == \at((real)*p,Before) &&
        (\initialized{Before}(p) ==> \initialized{After}(p));
    predicate search_pose_cells{Before,After}(nc_pose *t) =
        (\valid_read{Before}(t) ==> \valid_read{After}(t)) &&
        (\forall integer j; 0 <= j < 9 ==> search_cell_kept{Before,After}(\at(&t->r[j],Before))) &&
        (\forall integer j; 0 <= j < 3 ==> search_cell_kept{Before,After}(\at(&t->p[j],Before)));
    predicate search_shape_cells{Before,After}(nc_shape *s) =
        search_layout{Before,After}(s) &&
        search_cell_kept{Before,After}(\at(&s->radius,Before)) &&
        (\forall integer j; 0 <= j < 3 ==> search_cell_kept{Before,After}(\at(&s->half_extents[j],Before))) &&
        (\forall integer j; 0 <= j < 3 ==> search_cell_kept{Before,After}(\at(&s->a[j],Before))) &&
        (\forall integer j; 0 <= j < 3 ==> search_cell_kept{Before,After}(\at(&s->b[j],Before))) &&
        (\forall integer i,j; \at(s->kind,Before) == NC_CONVEX &&
          0 <= i < \at(s->mesh.vertex_count,Before) && 0 <= j < 3 ==>
          search_cell_kept{Before,After}(\at((double*)&s->mesh.vertices[i][j],Before))) &&
        (\forall integer i; \at(s->kind,Before) == NC_CONVEX &&
          0 <= i < \at(s->mesh.vertex_count,Before) ==>
          \valid_read{Before}(\at(s->mesh.vertices[i]+(0..2),Before)) ==>
          \valid_read{After}(\at(s->mesh.vertices[i]+(0..2),Before)));
    predicate search_direction_separated{L}(nc_shape *s,nc_pose *t,double *direction) =
        \separated(direction+(0..2),s) && \separated(direction+(0..2),t) &&
        (s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \separated(direction+(0..2),s->mesh.vertices[j]+(0..2))));
    predicate search_count_separated{L}(nc_shape *s,nc_pose *t,uint32_t *n) =
        \separated(n,s) && \separated(n,t) &&
        (s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \separated(n,s->mesh.vertices[j]+(0..2))));
    predicate search_simplex_separated{L}(nc_shape *s,nc_pose *t,double (*simplex)[3]) =
        \separated(simplex+(0..3),s) && \separated(simplex+(0..3),t) &&
        (s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \separated(simplex+(0..3),s->mesh.vertices[j]+(0..2))));
*/

/*@ lemma search_pose_transfer{Before,After}: \forall nc_pose *t;
      search_pose_cells{Before,After}(t) && search_pose{Before}(t) ==> search_pose{After}(t);
*/
/*@ lemma search_numeric_transfer{Before,After}: \forall nc_shape *s;
      search_shape_cells{Before,After}(s) && shape_parameters_numeric{Before}(s) ==>
      shape_parameters_numeric{After}(s);
*/
/*@ lemma search_vertex_transfer{Before,After}: \forall nc_shape *s;
      search_shape_cells{Before,After}(s) && \at(s->kind,Before) == NC_CONVEX &&
      readable_convex_vertices{Before}(s) ==> readable_convex_vertices{After}(s);
*/

/*@ ghost
/@ requires projection_shape_input(shape,pose);
   terminates \true; exits \false; assigns \nothing;
   ensures search_operand_pose_storage: \valid_read(pose) &&
        \initialized(pose->r+(0..8)) && \initialized(pose->p+(0..2));
   ensures search_operand_rotation: rotation_bounded(pose,1.01);
   ensures search_operand_translation: translation_bounded(pose,1e6);
   ensures search_operand_translation_vector: support_vector_bounded(pose->p+0,1e6);
   ensures search_operand_shape: \valid_read(shape) && \initialized(shape) &&
        shape_parameters_numeric(shape);
   ensures search_operand_convex_storage:
        shape->kind == NC_CONVEX ==> readable_convex_vertices(shape);
@/
static void confirm_search_operand(nc_shape *shape,nc_pose *pose) {
  (void)shape;
  (void)pose;
}
*/

/*@ requires \is_finite(from_length) && 0.0 <= from_length <= 2e50;
    requires \is_finite(to_length) && 0.0 <= to_length <= 2e50;
    terminates \true; exits \false; assigns \nothing;
    ensures contact_epsilon_bounded:
        \is_finite(\result) && 1e-10 <= \result <= 5e41;
    ensures contact_epsilon_evaluated:
        \result == \mul_double((double)1e-9,\add_double(\add_double((double)1.0,from_length),to_length));
*/
static inline double collision_contact_epsilon(double from_length, double to_length) {
    const double partial = 1.0 + from_length;
    /*@ assert axis_seed_partial_range: 1.0 <= partial <= 2.1e50; */
    const double total = partial + to_length;
    /*@ assert axis_seed_total_range: 1.0 <= total <= 4.2e50; */
    return 1e-9 * total;
}

/*@ requires \valid_read(from+(0..2)) && \initialized(from+(0..2));
    requires \valid_read(to+(0..2)) && \initialized(to+(0..2));
    requires support_vector_bounded((double*)from,1e6) && support_vector_bounded((double*)to,1e6);
    requires \valid(direction+(0..2));
    requires \separated(direction+(0..2),from+(0..2)) &&
      \separated(direction+(0..2),to+(0..2)) &&
      \separated(direction+(0..2),&__fc_errno);
    requires \separated(from+(0..2),&__fc_errno) && \separated(to+(0..2),&__fc_errno);
    terminates \true; exits \false; assigns direction[0..2];
    ensures axis_seed_direction_ready:
      \initialized(direction+(0..2)) && support_vector_bounded(direction,2.1e6);
    ensures axis_seed_epsilon_bounds:
      \is_finite(\result) && 1e-10 <= \result <= 5e41;
*/
static inline double collision_seed_axis(const double from[3], const double to[3],
                                         double direction[3]) {
    /*@ assert axis_seed_operand_components:
        (\forall integer j; 0 <= j < 3 ==> \is_finite(from[j]) && -1e6 <= from[j] <= 1e6) &&
        (\forall integer j; 0 <= j < 3 ==> \is_finite(to[j]) && -1e6 <= to[j] <= 1e6); */
    double from_length = 0.0, to_length = 0.0;
    from_length = nc_norm(from);
    to_length = nc_norm(to);
    /*@ assert axis_seed_length_inputs:
        \is_finite(from_length) && 0.0 <= from_length <= 2e50 &&
        \is_finite(to_length) && 0.0 <= to_length <= 2e50; */
    double epsilon = 0.0;
    epsilon = collision_contact_epsilon(from_length, to_length);
    subtract(to, from, direction);
    /*@ assert axis_seed_before_norm:
        \initialized(direction+(0..2)) && support_vector_bounded(direction+0,2.1e6); */
    /*@ assert axis_seed_norm_components:
        \is_finite(direction[0]) && -2.1e6 <= direction[0] <= 2.1e6 &&
        \is_finite(direction[1]) && -2.1e6 <= direction[1] <= 2.1e6 &&
        \is_finite(direction[2]) && -2.1e6 <= direction[2] <= 2.1e6; */
    if (nc_norm(direction) < 1e-12) {
        direction[0] = 1;
        direction[1] = 0;
        direction[2] = 0;
    }
    return epsilon;
}

/*@ requires \is_finite(value) && \is_finite(length);
    requires 1e-10 < length;
    requires -2 <= (real)value / length <= 2;
    terminates \true; exits \false; assigns \nothing;
    ensures normalized_direction_component_bound: \is_finite(\result) && -2.1 <= \result <= 2.1;
    ensures normalized_direction_component_evaluation: \result == \div_double(value,length);
*/
static inline double normalize_collision_axis(double value, double length) {
    return value / length;
}

/*@ lemma collision_norm_squared_sum_bound:
      \forall real length,sum;
        1e-10 < length && 0 <= sum &&
        \abs(length*length - sum) <= 1e-15*sum + 1e-321 ==>
        sum <= 2*length*length;
*/

/*@ lemma collision_norm_axis_bound:
      \forall real length,x,y,z;
        0 < length && x*x + y*y + z*z <= 2*length*length ==>
        -2*length <= x <= 2*length &&
        -2*length <= y <= 2*length && -2*length <= z <= 2*length;
*/

/*@ requires \valid(direction+(0..2)) && \initialized(direction+(0..2));
    requires \separated(direction+(0..2),&__fc_errno);
    requires support_vector_bounded(direction,1e30);
    requires \is_finite(epsilon) && 1e-10 <= epsilon;
    terminates \true; exits \false; assigns direction[0..2];
    ensures normalized_direction_search_status:
        NC_DIRECTION_INDETERMINATE <= \result <= NC_DIRECTION_PROPOSED;
    ensures normalized_direction_search_ready:
        \result == NC_DIRECTION_PROPOSED ==>
          \initialized(direction+(0..2)) && support_vector_bounded(direction,2.1);
*/
static inline direction_search_status normalize_collision_direction(double direction[3],
                                                                    double epsilon) {
    /*@ assert direction_length_operand_components:
        \is_finite(direction[0]) && -1e30 <= direction[0] <= 1e30 &&
        \is_finite(direction[1]) && -1e30 <= direction[1] <= 1e30 &&
        \is_finite(direction[2]) && -1e30 <= direction[2] <= 1e30; */
    double length = 0.0;
    length = nc_norm(direction);
    if (!isfinite(length))
        return NC_DIRECTION_INDETERMINATE;
    if (length <= epsilon)
        return NC_DIRECTION_CONTACT;
    const double x = direction[0], y = direction[1], z = direction[2];
    /*@ assert normalization_sum_bound:
        (real)x*x + (real)y*y + (real)z*z <= 2*(real)length*length; */
    /*@ assert normalization_axis_x: -2*length <= x <= 2*length; */
    /*@ assert normalization_axis_y: -2*length <= y <= 2*length; */
    /*@ assert normalization_axis_z: -2*length <= z <= 2*length; */
    /*@ assert normalization_axis_ratios:
        -2 <= (real)x/length <= 2 && -2 <= (real)y/length <= 2 && -2 <= (real)z/length <= 2; */
    double nx = 0.0, ny = 0.0, nz = 0.0;
    nx = normalize_collision_axis(x, length);
    ny = normalize_collision_axis(y, length);
    nz = normalize_collision_axis(z, length);
    direction[0] = nx;
    direction[1] = ny;
    direction[2] = nz;
    /*@ assert normalized_direction_output:
        \initialized(direction+(0..2)) && support_vector_bounded(direction+0,2.1); */
    return NC_DIRECTION_PROPOSED;
}

/*@ logic real repeated_point_squared_distance{L}(double *point,double *vertex) =
      \let x = (real)\round_double(\NearestEven,(real)point[0]-vertex[0]);
      \let y = (real)\round_double(\NearestEven,(real)point[1]-vertex[1]);
      \let z = (real)\round_double(\NearestEven,(real)point[2]-vertex[2]);
      x*x + y*y + z*z;
*/
/*@ predicate no_simplex_match_prefix{L}(double (*simplex)[3],double *point,
                                         integer count,real epsilon) =
        \forall integer row; 0 <= row < count ==>
          epsilon*epsilon < (1+1e-15)*repeated_point_squared_distance(point,simplex[row]+0) + 1e-321;
*/
/*@ lemma no_simplex_match_prefix_extend{L}:
      \forall double (*simplex)[3], double *point, integer count, real epsilon;
        no_simplex_match_prefix(simplex,point,count,epsilon) &&
        epsilon*epsilon < (1+1e-15)*repeated_point_squared_distance(point,simplex[count]+0) + 1e-321 ==>
        no_simplex_match_prefix(simplex,point,count+1,epsilon);
*/
/*@ requires \valid_read(first+(0..2)) && \initialized(first+(0..2));
    requires \valid_read(second+(0..2)) && \initialized(second+(0..2));
    requires support_vector_bounded((double*)first,1e9) && support_vector_bounded((double*)second,1e9);
    terminates \true; exits \false; assigns \nothing;
    ensures simplex_point_distance_range: \is_finite(\result) && 0 <= \result <= 2e50;
    ensures simplex_point_distance_error:
      \abs((real)\result * \result - repeated_point_squared_distance((double*)first,(double*)second)) <=
        1e-15 * repeated_point_squared_distance((double*)first,(double*)second) + 1e-321;
*/
static inline double simplex_point_distance(const double first[3], const double second[3]) {
    double delta[3];
    subtract(first, second, delta);
    /*@ assert prior_point_delta: \initialized(delta+(0..2)) && support_vector_bounded(delta+0,2.1e9); */
    /*@ assert prior_point_delta_components:
        \is_finite(delta[0]) && -2.1e9 <= delta[0] <= 2.1e9 &&
        \is_finite(delta[1]) && -2.1e9 <= delta[1] <= 2.1e9 &&
        \is_finite(delta[2]) && -2.1e9 <= delta[2] <= 2.1e9; */
    /*@ assert prior_point_squared_delta:
        repeated_point_squared_distance((double*)first,(double*)second) ==
          (real)delta[0]*delta[0] + (real)delta[1]*delta[1] + (real)delta[2]*delta[2]; */
    return nc_norm(delta);
}

/*@ requires 1 <= count <= 3;
    requires \valid_read(simplex+(0..count-1)) && simplex_input(simplex,count);
    requires \valid_read(point+(0..2)) && \initialized(point+(0..2));
    requires support_vector_bounded((double*)point,1e9);
    requires \is_finite(epsilon) && 0 <= epsilon;
    terminates \true; exits \false; assigns \nothing;
    ensures prior_point_status: \result == 0 || \result == 1;
    ensures prior_point_match: \result == 1 ==>
      (\exists integer row; 0 <= row < count &&
        (1-1e-15)*repeated_point_squared_distance((double*)point,simplex[row]+0) <=
          (real)epsilon*epsilon + 1e-321);
    ensures prior_point_no_match: \result == 0 ==>
      no_simplex_match_prefix(simplex,(double*)point,count,(real)epsilon);
*/
static inline int repeats_simplex_point(double (*simplex)[3], uint32_t count, const double point[3],
                                        double epsilon) {
    uint32_t i;
    /*@ loop invariant prior_point_index: 0 <= i <= count;
      loop invariant prior_point_prefix:
          no_simplex_match_prefix(simplex,(double*)point,i,(real)epsilon);
      loop assigns i;
      loop variant count-i;
  */
    for (i = 0; i < count; ++i) {
        /*@ assert prior_point_input: \initialized(simplex[i]+(0..2)) &&
          support_vector_bounded(simplex[i]+0,1e9); */
        double distance = 0.0;
        distance = simplex_point_distance(point, simplex[i]);
        if (distance <= epsilon) {
            /*@ assert prior_point_close_bound:
            (1-1e-15)*repeated_point_squared_distance((double*)point,simplex[i]+0) <=
              (real)epsilon*epsilon + 1e-321; */
            return 1;
        }
        /*@ assert prior_point_far_bound:
          (real)epsilon*epsilon <
            (1+1e-15)*repeated_point_squared_distance((double*)point,simplex[i]+0) + 1e-321; */
        /*@ assert prior_point_prefix_extended:
          no_simplex_match_prefix(simplex,(double*)point,i+1,(real)epsilon); */
    }
    return 0;
}

/*@ requires 1 <= count <= 3 && \valid(simplex+(0..count));
    requires simplex_input(simplex,count);
    requires \valid_read(point+(0..2)) && \initialized(point+(0..2)) &&
      support_vector_bounded((double*)point,1e9);
    requires \separated(simplex+(0..count),point+(0..2));
    terminates \true; exits \false; assigns simplex[count][0..2];
    ensures appended_simplex: simplex_input(simplex,count+1);
*/
static void append_simplex_point(double (*simplex)[3], uint32_t count, const double point[3]) {
    /*@ assert append_prior_blocks:
        \forall integer i; 0 <= i < count ==>
          \valid_read(simplex[i]+(0..2)) &&
          \separated(simplex[i]+(0..2),simplex[count]+(0..2)); */
    copy3(simplex[count], point);
    /*@ assert append_new_point:
        \initialized(simplex[count]+(0..2)) &&
        support_vector_bounded(simplex[count]+0,1e9); */
    /*@ assert append_existing_prefix: simplex_input(simplex,count); */
}

/*@ requires \valid(p+(0..3)) && \valid(n) && \valid(direction+(0..2));
    requires \initialized(n) && 2 <= *n <= 4;
    requires simplex_input(p,*n);
    requires \separated(p+(0..3),n,direction+(0..2),&__fc_errno);
    terminates \true; exits \false;
    assigns ((double *)p)[0..8],*n,direction[0..2];
    ensures advance_status: 0 <= \result <= 1;
    ensures advance_contact_size: \result == 1 ==> \old(*n) == 4;
    ensures advance_count: \result == 0 ==> \initialized(n) && 1 <= *n <= 3;
    ensures advance_points: \result == 0 ==> simplex_input(p,*n);
    ensures advance_direction: \result == 0 ==>
      \initialized(direction+(0..2)) && support_vector_bounded(direction,1.3e29);
*/
static int advance_simplex(double (*p)[3], uint32_t *n, double direction[3]) {
    /*@ assert advance_first_points:
        \initialized(p[0]+(0..2)) && support_vector_bounded(p[0]+0,1e9) &&
        \initialized(p[1]+(0..2)) && support_vector_bounded(p[1]+0,1e9); */
    if (*n == 2) {
        line(p, n, direction);
        return 0;
    }
    /*@ assert advance_third_point:
        \initialized(p[2]+(0..2)) && support_vector_bounded(p[2]+0,1e9); */
    if (*n == 3) {
        triangle(p, n, direction);
        return 0;
    }
    /*@ assert advance_fourth_point:
        \initialized(p[3]+(0..2)) && support_vector_bounded(p[3]+0,1e9); */
    int contact = 0;
    contact = tetrahedron(p, n, direction);
    return contact;
}

/*@ requires search_pose((nc_pose*)ta) && search_shape((nc_shape*)a);
    requires search_pose((nc_pose*)tb) && search_shape((nc_shape*)b);
    requires \valid(direction+(0..2)) && \initialized(direction+(0..2));
    requires support_vector_bounded(direction,2.1);
    requires \valid(point+(0..2)) && \separated(point+(0..2),direction+(0..2));
    requires \separated(direction+(0..2),&__fc_errno) && \separated(point+(0..2),&__fc_errno);
    requires search_direction_separated(a,ta,point) && search_direction_separated(b,tb,point);
    requires \is_finite(epsilon) && 1e-10 <= epsilon <= 5e41;
    terminates \true; exits \false; assigns point[0..2];
    ensures probe_status: \result == NC_DIRECTION_INDETERMINATE ||
        \result == NC_DIRECTION_PROPOSED || \result == NC_DIRECTION_CONTINUE;
    ensures probe_point: \result == NC_DIRECTION_CONTINUE ==>
        \initialized(point+(0..2)) && support_vector_bounded(point,1e9);
*/
static direction_search_status probe_collision_direction(const nc_shape *a, const nc_pose *ta,
                                                         const nc_shape *b, const nc_pose *tb,
                                                         const double direction[3], double epsilon,
                                                         double point[3]) {
    /*@ assert probe_direction_domain: support_vector_bounded((double*)direction,2.1e6); */
    difference_support(a, ta, b, tb, direction, point);
    /*@ assert probe_point_ready:
        \initialized(point+(0..2)) && support_vector_bounded(point,1e9); */
    if (!nc_vector_finite(point, 3))
        return NC_DIRECTION_INDETERMINATE;
    /*@ assert probe_direction_components:
        \is_finite(direction[0]) && -2.1 <= direction[0] <= 2.1 &&
        \is_finite(direction[1]) && -2.1 <= direction[1] <= 2.1 &&
        \is_finite(direction[2]) && -2.1 <= direction[2] <= 2.1; */
    if (nc_dot(point, direction) < -epsilon)
        return NC_DIRECTION_PROPOSED;
    return NC_DIRECTION_CONTINUE;
}

/*@ requires \valid(simplex+(0..3)) && \valid(n) && \valid(direction+(0..2));
    requires \initialized(n) && 1 <= *n <= 3 && simplex_input(simplex,*n);
    requires \valid_read(point+(0..2)) && \initialized(point+(0..2)) &&
        support_vector_bounded((double*)point,1e9);
    requires \is_finite(epsilon) && 1e-10 <= epsilon <= 5e41;
    requires \separated(simplex+(0..3),n,direction+(0..2),&__fc_errno);
    requires \separated(simplex+(0..3),point+(0..2)) && \separated(n,point+(0..2));
    terminates \true; exits \false;
    assigns ((double *)simplex)[0..11],*n,direction[0..2];
    ensures insertion_status: \result == NC_DIRECTION_INDETERMINATE ||
        \result == NC_DIRECTION_CONTACT || \result == NC_DIRECTION_CONTINUE;
    ensures insertion_count: \result == NC_DIRECTION_CONTINUE ==>
        \initialized(n) && 1 <= *n <= 3;
    ensures insertion_points: \result == NC_DIRECTION_CONTINUE ==> simplex_input(simplex,*n);
    ensures insertion_direction: \result == NC_DIRECTION_CONTINUE ==>
        \initialized(direction+(0..2)) && support_vector_bounded(direction,1e30);
*/
static direction_search_status insert_support_point(double (*simplex)[3], uint32_t *n,
                                                    const double point[3], double epsilon,
                                                    double direction[3]) {
    const uint32_t count = *n;
    if (repeats_simplex_point(simplex, count, point, epsilon))
        return NC_DIRECTION_INDETERMINATE;
    append_simplex_point(simplex, count, point);
    *n = count + 1u;
    /*@ assert insertion_extended: simplex_input(simplex,*n); */
    if (advance_simplex(simplex, n, direction))
        return NC_DIRECTION_CONTACT;
    return NC_DIRECTION_CONTINUE;
}

/*@ requires search_pose((nc_pose*)ta) && search_shape((nc_shape*)a);
    requires search_pose((nc_pose*)tb) && search_shape((nc_shape*)b);
    requires \valid(simplex+(0..3)) && \valid(direction+(0..2));
    requires search_simplex_separated(a,ta,simplex) && search_simplex_separated(b,tb,simplex);
    requires search_direction_separated(a,ta,direction) && search_direction_separated(b,tb,direction);
    requires \separated(simplex+(0..3),direction+(0..2),&__fc_errno);
    requires \separated(ta,&__fc_errno) && \separated(tb,&__fc_errno);
    terminates \true; exits \false; assigns simplex[0][0..2],direction[0..2];
    ensures seed_tolerance: \is_finite(\result) && 1e-10 <= \result <= 5e41;
    ensures seed_points: simplex_input(simplex,1);
    ensures seed_direction: \initialized(direction+(0..2)) && support_vector_bounded(direction,1e30);
    ensures seed_keeps_first: search_pose((nc_pose*)ta) && search_shape((nc_shape*)a);
    ensures seed_keeps_second: search_pose((nc_pose*)tb) && search_shape((nc_shape*)b);
*/
static double seed_collision_search(const nc_shape *a, const nc_pose *ta, const nc_shape *b,
                                    const nc_pose *tb, double (*simplex)[3], double direction[3]) {
    double epsilon = 0.0;
    /*@ assert seed_translations:
        support_vector_bounded((double*)ta->p,1e6) && support_vector_bounded((double*)tb->p,1e6); */
    epsilon = collision_seed_axis(ta->p, tb->p, direction);
    /*@ assert seed_axis_first_pose: search_pose((nc_pose*)ta); */
    /*@ assert seed_axis_first_initialized: \initialized(a); */
    /*@ assert seed_axis_first_vertices:
        a->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)a); */
    /*@ assert seed_axis_first_numeric: shape_parameters_numeric((nc_shape*)a); */
    /*@ assert seed_axis_first_shape: search_shape((nc_shape*)a); */
    /*@ assert seed_axis_second_pose: search_pose((nc_pose*)tb); */
    /*@ assert seed_axis_second_initialized: \initialized(b); */
    /*@ assert seed_axis_second_vertices:
        b->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)b); */
    /*@ assert seed_axis_second_numeric: shape_parameters_numeric((nc_shape*)b); */
    /*@ assert seed_axis_second_shape: search_shape((nc_shape*)b); */
    difference_support(a, ta, b, tb, direction, simplex[0]);
    /*@ assert seed_point:
        \initialized(simplex[0]+(0..2)) && support_vector_bounded(simplex[0]+0,1e9); */
    /*@ assert seed_support_first_pose: search_pose((nc_pose*)ta); */
    /*@ assert seed_support_first_initialized: \initialized(a); */
    /*@ assert seed_support_first_vertices:
        a->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)a); */
    /*@ assert seed_support_first_numeric: shape_parameters_numeric((nc_shape*)a); */
    /*@ assert seed_support_first_shape: search_shape((nc_shape*)a); */
    /*@ assert seed_support_second_pose: search_pose((nc_pose*)tb); */
    /*@ assert seed_support_second_initialized: \initialized(b); */
    /*@ assert seed_support_second_vertices:
        b->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)b); */
    /*@ assert seed_support_second_numeric: shape_parameters_numeric((nc_shape*)b); */
    /*@ assert seed_support_second_shape: search_shape((nc_shape*)b); */
    negate(simplex[0], direction);
    /*@ assert seed_negated_first_pose: search_pose((nc_pose*)ta); */
    /*@ assert seed_negated_first_initialized: \initialized(a); */
    /*@ assert seed_negated_first_vertices:
        a->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)a); */
    /*@ assert seed_negated_first_numeric: shape_parameters_numeric((nc_shape*)a); */
    /*@ assert seed_negated_first_shape: search_shape((nc_shape*)a); */
    /*@ assert seed_negated_second_pose: search_pose((nc_pose*)tb); */
    /*@ assert seed_negated_second_initialized: \initialized(b); */
    /*@ assert seed_negated_second_vertices:
        b->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)b); */
    /*@ assert seed_negated_second_numeric: shape_parameters_numeric((nc_shape*)b); */
    /*@ assert seed_negated_second_shape: search_shape((nc_shape*)b); */
    return epsilon;
}

/*@ requires search_pose((nc_pose*)ta) && search_shape((nc_shape*)a);
    requires search_pose((nc_pose*)tb) && search_shape((nc_shape*)b);
    requires \valid(simplex+(0..3)) && \valid(direction+(0..2));
    requires search_simplex_separated(a,ta,simplex) && search_simplex_separated(b,tb,simplex);
    requires search_direction_separated(a,ta,direction) && search_direction_separated(b,tb,direction);
    requires \valid(point+(0..2)) && \valid(n);
    requires search_count_separated(a,ta,n) && search_count_separated(b,tb,n);
    requires search_direction_separated(a,ta,point) && search_direction_separated(b,tb,point);
    requires \separated(simplex+(0..3),point+(0..2),direction+(0..2),n,&__fc_errno);
    requires \initialized(n) && 1 <= *n <= 3 && simplex_input(simplex,*n);
    requires \initialized(direction+(0..2)) && support_vector_bounded(direction,1e30);
    requires \is_finite(epsilon) && 1e-10 <= epsilon <= 5e41;
    terminates \true; exits \false;
    assigns ((double *)simplex)[0..11],direction[0..2],point[0..2],*n;
    ensures step_status: NC_DIRECTION_INDETERMINATE <= \result <= NC_DIRECTION_CONTINUE;
    ensures step_proposed: \result == NC_DIRECTION_PROPOSED ==>
        \initialized(direction+(0..2)) && support_vector_bounded(direction,2.1);
    ensures step_count: \result == NC_DIRECTION_CONTINUE ==> \initialized(n) && 1 <= *n <= 3;
    ensures step_points: \result == NC_DIRECTION_CONTINUE ==> simplex_input(simplex,*n);
    ensures step_direction: \result == NC_DIRECTION_CONTINUE ==>
        \initialized(direction+(0..2)) && support_vector_bounded(direction,1e30);
    ensures step_keeps_first:
        search_pose((nc_pose*)ta) && search_shape((nc_shape*)a);
    ensures step_keeps_second:
        search_pose((nc_pose*)tb) && search_shape((nc_shape*)b);
*/
static direction_search_status step_collision_search(const nc_shape *a, const nc_pose *ta,
                                                     const nc_shape *b, const nc_pose *tb,
                                                     double (*simplex)[3], uint32_t *n,
                                                     double point[3], double direction[3],
                                                     double epsilon) {
    /*@ assert step_first_pose_disjoint:
        \separated((double*)simplex+(0..11),ta) && \separated(direction+(0..2),ta); */
    /*@ assert step_first_shape_disjoint:
        \separated((double*)simplex+(0..11),a) && \separated(direction+(0..2),a) && \separated(n,a); */
    /*@ assert step_second_pose_disjoint:
        \separated((double*)simplex+(0..11),tb) && \separated(direction+(0..2),tb); */
    /*@ assert step_second_shape_disjoint:
        \separated((double*)simplex+(0..11),b) && \separated(direction+(0..2),b) && \separated(n,b); */
    direction_search_status status = NC_DIRECTION_INDETERMINATE;
    status = normalize_collision_direction(direction, epsilon);
    /*@ assert step_normalized_points: simplex_input(simplex,*n); */
    /*@ assert step_normalized_first_pose: search_pose((nc_pose*)ta); */
    /*@ assert step_normalized_first_initialized: \initialized(a); */
    /*@ assert step_normalized_first_vertices:
        a->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)a); */
    /*@ assert step_normalized_first_numeric: shape_parameters_numeric((nc_shape*)a); */
    /*@ assert step_normalized_first_shape: search_shape((nc_shape*)a); */
    /*@ assert step_normalized_second_pose: search_pose((nc_pose*)tb); */
    /*@ assert step_normalized_second_initialized: \initialized(b); */
    /*@ assert step_normalized_second_vertices:
        b->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)b); */
    /*@ assert step_normalized_second_numeric: shape_parameters_numeric((nc_shape*)b); */
    /*@ assert step_normalized_second_shape: search_shape((nc_shape*)b); */
    if (status != NC_DIRECTION_PROPOSED)
        return status;
    status = probe_collision_direction(a, ta, b, tb, direction, epsilon, point);
    /*@ assert step_probed_points: simplex_input(simplex,*n); */
    /*@ assert step_probed_first_pose: search_pose((nc_pose*)ta); */
    /*@ assert step_probed_first_initialized: \initialized(a); */
    /*@ assert step_probed_first_vertices:
        a->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)a); */
    /*@ assert step_probed_first_numeric: shape_parameters_numeric((nc_shape*)a); */
    /*@ assert step_probed_first_shape: search_shape((nc_shape*)a); */
    /*@ assert step_probed_second_pose: search_pose((nc_pose*)tb); */
    /*@ assert step_probed_second_initialized: \initialized(b); */
    /*@ assert step_probed_second_vertices:
        b->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)b); */
    /*@ assert step_probed_second_numeric: shape_parameters_numeric((nc_shape*)b); */
    /*@ assert step_probed_second_shape: search_shape((nc_shape*)b); */
    if (status != NC_DIRECTION_CONTINUE)
        return status;
    /*@ ghost BeforeInsertion: ; */
    status = insert_support_point(simplex, n, point, epsilon, direction);
    /*@ assert step_first_rotation_cells: \forall integer j; 0 <= j < 9 ==> search_cell_kept{BeforeInsertion,Here}((double*)&ta->r[j]); */
    /*@ assert step_first_translation_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeInsertion,Here}((double*)&ta->p[j]); */
    /*@ assert step_first_pose_kept: search_pose_cells{BeforeInsertion,Here}((nc_pose*)ta); */
    /*@ assert step_inserted_first_pose: search_pose((nc_pose*)ta); */
    /*@ assert step_first_layout: search_layout{BeforeInsertion,Here}((nc_shape*)a); */
    /*@ assert step_first_radius_cell: search_cell_kept{BeforeInsertion,Here}((double*)&a->radius); */
    /*@ assert step_first_extent_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeInsertion,Here}((double*)&a->half_extents[j]); */
    /*@ assert step_first_start_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeInsertion,Here}((double*)&a->a[j]); */
    /*@ assert step_first_end_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeInsertion,Here}((double*)&a->b[j]); */
    /*@ assert step_first_vertex_cells: \forall integer i,j; a->kind == NC_CONVEX &&
        0 <= i < a->mesh.vertex_count && 0 <= j < 3 ==>
        search_cell_kept{BeforeInsertion,Here}((double*)&a->mesh.vertices[i][j]); */
    /*@ assert step_first_shape_kept: search_shape_cells{BeforeInsertion,Here}((nc_shape*)a); */
    /*@ assert step_inserted_first_initialized: \initialized(a); */
    /*@ assert step_inserted_first_vertices:
        a->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)a); */
    /*@ assert step_inserted_first_numeric: shape_parameters_numeric((nc_shape*)a); */
    /*@ assert step_inserted_first_shape: search_shape((nc_shape*)a); */
    /*@ assert step_second_rotation_cells: \forall integer j; 0 <= j < 9 ==> search_cell_kept{BeforeInsertion,Here}((double*)&tb->r[j]); */
    /*@ assert step_second_translation_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeInsertion,Here}((double*)&tb->p[j]); */
    /*@ assert step_second_pose_kept: search_pose_cells{BeforeInsertion,Here}((nc_pose*)tb); */
    /*@ assert step_inserted_second_pose: search_pose((nc_pose*)tb); */
    /*@ assert step_second_layout: search_layout{BeforeInsertion,Here}((nc_shape*)b); */
    /*@ assert step_second_radius_cell: search_cell_kept{BeforeInsertion,Here}((double*)&b->radius); */
    /*@ assert step_second_extent_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeInsertion,Here}((double*)&b->half_extents[j]); */
    /*@ assert step_second_start_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeInsertion,Here}((double*)&b->a[j]); */
    /*@ assert step_second_end_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeInsertion,Here}((double*)&b->b[j]); */
    /*@ assert step_second_vertex_cells: \forall integer i,j; b->kind == NC_CONVEX &&
        0 <= i < b->mesh.vertex_count && 0 <= j < 3 ==>
        search_cell_kept{BeforeInsertion,Here}((double*)&b->mesh.vertices[i][j]); */
    /*@ assert step_second_shape_kept: search_shape_cells{BeforeInsertion,Here}((nc_shape*)b); */
    /*@ assert step_inserted_second_initialized: \initialized(b); */
    /*@ assert step_inserted_second_vertices:
        b->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)b); */
    /*@ assert step_inserted_second_numeric: shape_parameters_numeric((nc_shape*)b); */
    /*@ assert step_inserted_second_shape: search_shape((nc_shape*)b); */
    return status;
}

/*@ requires search_pose((nc_pose*)ta) && search_shape((nc_shape*)a);
    requires search_pose((nc_pose*)tb) && search_shape((nc_shape*)b);
    requires \valid(simplex+(0..3)) && \valid(direction+(0..2));
    requires search_simplex_separated(a,ta,simplex) && search_simplex_separated(b,tb,simplex);
    requires search_direction_separated(a,ta,direction) && search_direction_separated(b,tb,direction);
    requires \valid(point+(0..2)) && \valid(n);
    requires search_count_separated(a,ta,n) && search_count_separated(b,tb,n);
    requires search_direction_separated(a,ta,point) && search_direction_separated(b,tb,point);
    requires \separated(simplex+(0..3),point+(0..2),direction+(0..2),n,&__fc_errno);
    requires \separated(ta,&__fc_errno) && \separated(tb,&__fc_errno);
    requires \initialized(n) && *n == 1;
    terminates \true; exits \false;
    assigns ((double *)simplex)[0..11],direction[0..2],point[0..2],*n;
    ensures direction_search_domain:
        NC_DIRECTION_INDETERMINATE <= \result <= NC_DIRECTION_PROPOSED;
    ensures search_first_preserved: search_pose((nc_pose*)ta) && search_shape((nc_shape*)a);
    ensures search_second_preserved: search_pose((nc_pose*)tb) && search_shape((nc_shape*)b);
    ensures direction_search_ready: \result == NC_DIRECTION_PROPOSED ==>
        \initialized(direction+(0..2)) && support_vector_bounded(direction,2.1);
*/
static direction_search_status search_collision_direction(const nc_shape *a, const nc_pose *ta,
                                                          const nc_shape *b, const nc_pose *tb,
                                                          double (*simplex)[3], uint32_t *n,
                                                          double point[3], double direction[3]) {
    double epsilon = 0.0;
    uint32_t iteration;
    epsilon = seed_collision_search(a, ta, b, tb, simplex, direction);
    /*@ loop invariant search_iteration: 0 <= iteration <= 64;
      loop invariant search_count: \initialized(n) && 1 <= *n <= 3;
      loop invariant search_points: simplex_input(simplex,*n);
      loop invariant search_direction:
          \initialized(direction+(0..2)) && support_vector_bounded(direction,1e30);
      loop invariant search_first_pose: search_pose((nc_pose*)ta);
      loop invariant search_first_shape: search_shape((nc_shape*)a);
      loop invariant search_second_pose: search_pose((nc_pose*)tb);
      loop invariant search_second_shape: search_shape((nc_shape*)b);
      loop invariant search_first_layout: search_layout{Pre,Here}((nc_shape*)a);
      loop invariant search_second_layout: search_layout{Pre,Here}((nc_shape*)b);
      loop assigns iteration,*n,point[0..2],((double *)simplex)[0..11],direction[0..2];
      loop variant 64 - iteration;
  */
    for (iteration = 0; iteration < 64; iteration++) {
        direction_search_status status = NC_DIRECTION_INDETERMINATE;
        /*@ assert search_simplex_disjoint:
          search_simplex_separated(a,ta,simplex) && search_simplex_separated(b,tb,simplex); */
        /*@ assert search_direction_disjoint:
          search_direction_separated(a,ta,direction) && search_direction_separated(b,tb,direction); */
        /*@ assert search_count_disjoint:
          search_count_separated(a,ta,n) && search_count_separated(b,tb,n); */
        /*@ assert search_point_disjoint:
          search_direction_separated(a,ta,point) && search_direction_separated(b,tb,point); */
        status = step_collision_search(a, ta, b, tb, simplex, n, point, direction, epsilon);
        if (status != NC_DIRECTION_CONTINUE)
            return status;
    }
    return NC_DIRECTION_INDETERMINATE;
}

/*@ predicate pair_operand{L}(nc_shape *s,nc_pose *t,nc_collision_workspace *w) =
        (t == \null || (\valid_read(t) && \initialized(t) && \separated(t,&__fc_errno) &&
          \separated(t,&w->simplex))) &&
        (s == \null || (\valid_read(s) && \initialized(s) && \separated(s,&__fc_errno) &&
          \separated(s,w) &&
          (s->kind == NC_CONVEX && s->mesh.vertices != \null &&
            1 <= s->mesh.vertex_count <= 65536 ==> readable_convex_vertices(s)) &&
          (s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
            \separated(s->mesh.vertices[j]+(0..2),&__fc_errno) &&
            \separated(s->mesh.vertices[j]+(0..2),w)))));
    predicate pair_separated{L}(nc_shape *a,nc_pose *ta,nc_shape *b,nc_pose *tb,
        real ar,real ap,real br,real bp) =
        \exists real ux,uy,uz; pair_anchor_certificate(a,ta,b,tb,ux,uy,uz,ar,ap,br,bp);
*/
/* WP gives every top-level lemma to every proof. This block reaches only proofs that use
   pose_transferred, and contains no axioms. */
/*@ axiomatic PoseTransfer {
    predicate pose_transferred{Before,After}(nc_pose *t) = search_pose_cells{Before,After}(t);
    lemma search_rotation_transfer{Before,After}: \forall nc_pose *t, integer k;
      search_pose_cells{Before,After}(t) && 0 <= k < 9 ==>
      \at((real)t->r[k],After) == \at((real)t->r[k],Before);
    lemma search_gram_transfer{Before,After}: \forall nc_pose *t, integer i,j;
      search_pose_cells{Before,After}(t) && 0 <= i < 3 && 0 <= j < 3 ==>
      pose_row_inner{After}(t,i,j) == pose_row_inner{Before}(t,i,j);
    lemma search_gram_diagonal{Before,After}: \forall nc_pose *t, integer i;
      search_pose_cells{Before,After}(t) && pose_quality{Before}(t) && 0 <= i < 3 ==>
      \abs(pose_row_inner{After}(t,i,i)-1) <= 1.00000001e-6;
    lemma search_gram_off_diagonal{Before,After}: \forall nc_pose *t, integer i,j;
      search_pose_cells{Before,After}(t) && pose_quality{Before}(t) &&
      0 <= i < 3 && 0 <= j < 3 && i != j ==>
      \abs(pose_row_inner{After}(t,i,j)) <= 1.00000001e-6;
    lemma search_bounds_transfer{Before,After}: \forall nc_pose *t;
      search_pose_cells{Before,After}(t) && pose_bounded{Before}(t) ==> pose_bounded{After}(t);
    lemma search_determinant_transfer{Before,After}: \forall nc_pose *t;
      search_pose_cells{Before,After}(t) ==> pose_determinant{After}(t) == pose_determinant{Before}(t);
    lemma search_quality_transfer{Before,After}: \forall nc_pose *t;
      pose_transferred{Before,After}(t) && pose_quality{Before}(t) ==> pose_quality{After}(t);
    }
*/
/*@ requires projection_shape_input((nc_shape*)a,(nc_pose*)ta) &&
        projection_shape_input((nc_shape*)b,(nc_pose*)tb);
    requires search_pose((nc_pose*)ta) && search_shape((nc_shape*)a);
    requires search_pose((nc_pose*)tb) && search_shape((nc_shape*)b);
    requires \valid(simplex+(0..3)) && \valid(direction+(0..2));
    requires \valid(point+(0..2)) && \valid(n) && \initialized(n) && *n == 1;
    requires search_simplex_separated((nc_shape*)a,(nc_pose*)ta,simplex) &&
        search_simplex_separated((nc_shape*)b,(nc_pose*)tb,simplex);
    requires search_direction_separated((nc_shape*)a,(nc_pose*)ta,direction) &&
        search_direction_separated((nc_shape*)b,(nc_pose*)tb,direction);
    requires search_direction_separated((nc_shape*)a,(nc_pose*)ta,point) &&
        search_direction_separated((nc_shape*)b,(nc_pose*)tb,point);
    requires search_count_separated((nc_shape*)a,(nc_pose*)ta,n) &&
        search_count_separated((nc_shape*)b,(nc_pose*)tb,n);
    requires \separated(simplex+(0..3),point+(0..2),direction+(0..2),n,&__fc_errno);
    requires \separated(ta,&__fc_errno) && \separated(tb,&__fc_errno);
    terminates \true; exits \false;
    assigns ((double *)simplex)[0..11],direction[0..2],point[0..2],*n;
    ensures decision_status: \result == NC_COLLISION_CLEAR || \result == NC_COLLISION_HIT ||
        \result == NC_COLLISION_INDETERMINATE;
    ensures decision_operands: projection_shape_input((nc_shape*)a,(nc_pose*)ta) &&
        projection_shape_input((nc_shape*)b,(nc_pose*)tb);
    ensures decision_certified: \result == NC_COLLISION_CLEAR ==>
        pair_separated((nc_shape*)a,(nc_pose*)ta,(nc_shape*)b,(nc_pose*)tb,
            a_rotation,a_position,b_rotation,b_position);
*/
static nc_collision_status
decide_collision_pair(const nc_shape *a, const nc_pose *ta, const nc_shape *b, const nc_pose *tb,
                      double a_rotation, double a_position, double b_rotation, double b_position,
                      double (*simplex)[3], uint32_t *n, double point[3], double direction[3]) {
    direction_search_status proposed = NC_DIRECTION_INDETERMINATE;
    int certified = 0;
    /*@ ghost BeforeSearch: ; */
    proposed = search_collision_direction(a, ta, b, tb, simplex, n, point, direction);
    /*@ assert pair_first_rotation_cells: \forall integer j; 0 <= j < 9 ==> search_cell_kept{BeforeSearch,Here}((double*)&ta->r[j]); */
    /*@ assert pair_first_translation_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeSearch,Here}((double*)&ta->p[j]); */
    /*@ assert pair_first_pose_kept: pose_transferred{BeforeSearch,Here}((nc_pose*)ta); */
    /*@ assert pair_first_quality: pose_quality((nc_pose*)ta); */
    /*@ assert pair_first_input: projection_shape_input((nc_shape*)a,(nc_pose*)ta); */
    /*@ assert pair_second_rotation_cells: \forall integer j; 0 <= j < 9 ==> search_cell_kept{BeforeSearch,Here}((double*)&tb->r[j]); */
    /*@ assert pair_second_translation_cells: \forall integer j; 0 <= j < 3 ==> search_cell_kept{BeforeSearch,Here}((double*)&tb->p[j]); */
    /*@ assert pair_second_pose_kept: pose_transferred{BeforeSearch,Here}((nc_pose*)tb); */
    /*@ assert pair_second_quality: pose_quality((nc_pose*)tb); */
    /*@ assert pair_second_input: projection_shape_input((nc_shape*)b,(nc_pose*)tb); */
    if (proposed == NC_DIRECTION_CONTACT)
        return NC_COLLISION_HIT;
    if (proposed != NC_DIRECTION_PROPOSED)
        return NC_COLLISION_INDETERMINATE;
    certified = separating_projection_certified(a, ta, b, tb, direction, a_rotation, a_position,
                                                b_rotation, b_position);
    if (!certified)
        return NC_COLLISION_INDETERMINATE;
    /*@ assert pair_direction_witness:
        pair_anchor_certificate((nc_shape*)a,(nc_pose*)ta,(nc_shape*)b,(nc_pose*)tb,
            (real)direction[0],(real)direction[1],(real)direction[2],
            a_rotation,a_position,b_rotation,b_position); */
    return NC_COLLISION_CLEAR;
}

/*@ requires pair_operand((nc_shape*)a,(nc_pose*)ta,w) && pair_operand((nc_shape*)b,(nc_pose*)tb,w);
    requires w == \null || (\valid(w) && \separated(w,&__fc_errno));
    terminates \true; exits \false;
    assigns ((double *)w->simplex)[0..11];
    ensures pair_status: \result == NC_COLLISION_CLEAR || \result == NC_COLLISION_HIT ||
        \result == NC_COLLISION_INVALID || \result == NC_COLLISION_UNSUPPORTED ||
        \result == NC_COLLISION_INDETERMINATE;
    ensures pair_clear_operands: \result == NC_COLLISION_CLEAR ==>
        w != \null && a != \null && b != \null && ta != \null && tb != \null &&
        pose_quality((nc_pose*)ta) && shape_parameters_numeric((nc_shape*)a) &&
        pose_quality((nc_pose*)tb) && shape_parameters_numeric((nc_shape*)b);
    ensures pair_clear_certified: \result == NC_COLLISION_CLEAR ==>
        pair_separated((nc_shape*)a,(nc_pose*)ta,(nc_shape*)b,(nc_pose*)tb,
            a_rotation,a_position,b_rotation,b_position);
*/
static nc_collision_status shapes_collide_with_budget(const nc_shape *a, const nc_pose *ta,
                                                      const nc_shape *b, const nc_pose *tb,
                                                      double a_rotation, double a_position,
                                                      double b_rotation, double b_position,
                                                      nc_collision_workspace *w) {
    double direction[3], point[3];
    uint32_t n = 1;
    nc_collision_status status = NC_COLLISION_INVALID;
    /*@ assert pair_first_vertices_ready: a != \null && a->kind == NC_CONVEX &&
        a->mesh.vertices != \null && 1 <= a->mesh.vertex_count <= 65536 ==>
        readable_convex_vertices((nc_shape*)a); */
    /*@ assert pair_second_vertices_ready: b != \null && b->kind == NC_CONVEX &&
        b->mesh.vertices != \null && 1 <= b->mesh.vertex_count <= 65536 ==>
        readable_convex_vertices((nc_shape*)b); */
    if (!w || !nc_pose_valid(ta) || !nc_pose_valid(tb))
        return NC_COLLISION_INVALID;
    status = shape_valid(a);
    if (status != NC_COLLISION_CLEAR)
        return status;
    status = shape_valid(b);
    if (status != NC_COLLISION_CLEAR)
        return status;
    /*@ assert pair_first_ready: projection_shape_input((nc_shape*)a,(nc_pose*)ta); */
    /*@ assert pair_second_ready: projection_shape_input((nc_shape*)b,(nc_pose*)tb); */
    /*@ ghost confirm_search_operand((nc_shape*)a,(nc_pose*)ta); */
    /*@ ghost confirm_search_operand((nc_shape*)b,(nc_pose*)tb); */
    /*@ assert pair_first_search: search_pose((nc_pose*)ta) && search_shape((nc_shape*)a); */
    /*@ assert pair_second_search: search_pose((nc_pose*)tb) && search_shape((nc_shape*)b); */
    /*@ assert pair_first_simplex_disjoint: search_simplex_separated((nc_shape*)a,(nc_pose*)ta,&w->simplex[0]); */
    /*@ assert pair_first_direction_disjoint: search_direction_separated((nc_shape*)a,(nc_pose*)ta,&direction[0]); */
    /*@ assert pair_first_point_disjoint: search_direction_separated((nc_shape*)a,(nc_pose*)ta,&point[0]); */
    /*@ assert pair_first_count_disjoint: search_count_separated((nc_shape*)a,(nc_pose*)ta,&n); */
    /*@ assert pair_second_simplex_disjoint: search_simplex_separated((nc_shape*)b,(nc_pose*)tb,&w->simplex[0]); */
    /*@ assert pair_second_direction_disjoint: search_direction_separated((nc_shape*)b,(nc_pose*)tb,&direction[0]); */
    /*@ assert pair_second_point_disjoint: search_direction_separated((nc_shape*)b,(nc_pose*)tb,&point[0]); */
    /*@ assert pair_second_count_disjoint: search_count_separated((nc_shape*)b,(nc_pose*)tb,&n); */
    status = decide_collision_pair(a, ta, b, tb, a_rotation, a_position, b_rotation, b_position,
                                   w->simplex, &n, point, direction);
    /*@ assert pair_first_result: projection_shape_input((nc_shape*)a,(nc_pose*)ta); */
    /*@ assert pair_first_parameters: pose_quality((nc_pose*)ta) && shape_parameters_numeric((nc_shape*)a); */
    /*@ assert pair_second_result: projection_shape_input((nc_shape*)b,(nc_pose*)tb); */
    /*@ assert pair_second_parameters: pose_quality((nc_pose*)tb) && shape_parameters_numeric((nc_shape*)b); */
    return status;
}

/*@ requires pair_operand((nc_shape*)a,(nc_pose*)ta,w) && pair_operand((nc_shape*)b,(nc_pose*)tb,w);
    requires w == \null || (\valid(w) && \separated(w,&__fc_errno));
    terminates \true; exits \false;
    assigns ((double *)w->simplex)[0..11];
    ensures pair_status: \result == NC_COLLISION_CLEAR || \result == NC_COLLISION_HIT ||
        \result == NC_COLLISION_INVALID || \result == NC_COLLISION_UNSUPPORTED ||
        \result == NC_COLLISION_INDETERMINATE;
    ensures pair_clear_operands: \result == NC_COLLISION_CLEAR ==>
        w != \null && a != \null && b != \null && ta != \null && tb != \null &&
        pose_quality((nc_pose*)ta) && shape_parameters_numeric((nc_shape*)a) &&
        pose_quality((nc_pose*)tb) && shape_parameters_numeric((nc_shape*)b);
    ensures pair_clear_certified: \result == NC_COLLISION_CLEAR ==>
        pair_separated((nc_shape*)a,(nc_pose*)ta,(nc_shape*)b,(nc_pose*)tb,0,0,0,0);
*/
nc_collision_status nc_shapes_collide(const nc_shape *a, const nc_pose *ta, const nc_shape *b,
                                      const nc_pose *tb, nc_collision_workspace *w) {
    return shapes_collide_with_budget(a, ta, b, tb, 0.0, 0.0, 0.0, 0.0, w);
}

/*@ lemma pose_translation_slots_initialized:
      \forall nc_pose *p, integer i;
        \valid_read(p) && \initialized(p->p+(0..2)) && 0 <= i < 3 ==>
        \initialized(((double *)p)+(9+i));
*/

/*@ requires \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
    requires \valid_read(s) && \initialized(&s->link) && \initialized(&s->local);
    requires \initialized(s->local.r+(0..8)) && \initialized(s->local.p+(0..2));
    requires \valid_read(w) && \valid(out) && \separated(out,m) && \separated(out,s) &&
        \separated(out,w);
    requires attachment_link_ready: 0 <= s->link < m->count ==>
        \initialized(w->links[s->link].r+(0..8)) &&
        \initialized(w->links[s->link].p+(0..2)) &&
        rotation_bounded(&w->links[s->link],1e30) &&
        translation_bounded(&w->links[s->link],1e30);
    terminates \true;
    exits \false;
    assigns *out;
    ensures attachment_status: \result == 0 || \result == 1;
    ensures attachment_failed_frame: \result == 0 ==> *out == \old(*out);
    ensures attachment_pose_ready: \result == 1 ==> \initialized(out) &&
        \initialized(out->r+(0..8)) && \initialized(out->p+(0..2));
    ensures attachment_local_pose: \result == 1 ==> \old(pose_quality(&s->local));
    ensures attachment_kind: \result == 1 ==>
        \old(s->link) == -1 || 0 <= \old(s->link) < \old(m->count);
    ensures attachment_world_value: \result == 1 && \old(s->link) == -1 ==>
        *out == \old(s->local);
    ensures attachment_link_value: \result == 1 && 0 <= \old(s->link) ==>
        fk_trace_compose(\old(w->links[s->link]),\old(s->local),*out);
*/
static int shape_pose(const nc_model *m, const nc_shape *s, const nc_ik_workspace *w,
                      nc_pose *out) {
    if (!nc_pose_valid(&s->local))
        return 0;
    if (s->link == -1) {
        /*@ assert shape_world_source_translation:
            \initialized(((double *)&s->local)+9) &&
            \initialized(((double *)&s->local)+10) &&
            \initialized(((double *)&s->local)+11); */
        *out = s->local;
        /*@ assert shape_world_rotation_ready: \initialized(out->r+(0..8)); */
        /*@ assert shape_world_translation_ready: \initialized(out->p+(0..2)); */
        return 1;
    }
    if (s->link < 0 || (uint32_t)s->link >= m->count)
        return 0;
    /*@ assert shape_attachment_range: 0 <= s->link < m->count; */
    /*@ assert shape_local_domain:
        rotation_bounded(&s->local,1e30) && translation_bounded(&s->local,1e30); */
    const uint32_t index = (uint32_t)s->link;
    /*@ assert shape_link_index_exact: index == \at(s->link,Pre); */
    /*@ assert shape_link_value_same: w->links[index] == \at(w->links[s->link],Pre); */
    nc_compose(&w->links[index], &s->local, out);
    return 1;
}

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
/*@ predicate scene_chain{L}(nc_model *m,double *q,nc_ik_workspace *w) =
        \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16 &&
        (\forall integer k; 0 <= k < m->count ==> pose_quality(&m->joints[k].origin)) &&
        (\forall integer k; 0 <= k < m->count ==>
          \initialized(&m->joints[k].kind) && \initialized(m->joints[k].origin.r+(0..8)) &&
          \initialized(m->joints[k].origin.p+(0..2))) &&
        \valid_read(q+(0..15)) && \initialized(q+(0..m->count-1)) &&
        (\forall integer k; 0 <= k < m->count ==> \is_finite(q[k]) && -1e6 <= q[k] <= 1e6) &&
        \valid_read(w) &&
        (\forall integer k; 0 <= k < m->count ==>
          \initialized(w->links[k].r+(0..8)) && \initialized(w->links[k].p+(0..2)) &&
          rotation_bounded(&w->links[k],1e30) && translation_bounded(&w->links[k],1e30)) &&
        \separated(m+(..),&__fc_errno) && \separated(q+(..),&__fc_errno);
    predicate scene_local_pose{L}(nc_shape *s) =
        \valid_read(s) && \initialized(s) && \initialized(&s->local) &&
        \initialized(s->local.r+(0..8)) && \initialized(s->local.p+(0..2)) &&
        \separated(&s->local+(..),&__fc_errno);
*/

/* The scene inputs keep their represented values while the collision buffers are reused.
   The lemmas are in a block so that only proofs using these predicates receive them. It
   contains no axioms. */
/*@ axiomatic SceneTransfer {
    predicate scene_chain_kept{A,B}(nc_model *m,double *q,nc_ik_workspace *w) =
      \at(m->count,A) == \at(m->count,B) &&
      (\forall integer k; 0 <= k < \at(m->count,A) && k < 16 ==>
        \at(m->joints[k].kind,A) == \at(m->joints[k].kind,B) &&
        \at((real)q[k],A) == \at((real)q[k],B)) &&
      (\forall integer k; 0 <= k < \at(m->count,A) && k < 16 ==>
        fk_pose_numeric_equal{A,B}(\at(&m->joints[k].origin,A))) &&
      (\forall integer k; 0 <= k < \at(m->count,A) && k < 16 ==>
        fk_trace_equal(\at(w->links[k],A),\at(w->links[k],B)));
    predicate scene_shape_kept{A,B}(nc_shape *s) =
      \at(s->link,A) == \at(s->link,B) && fk_trace_equal(\at(s->local,A),\at(s->local,B)) &&
      fk_pose_numeric_equal{A,B}(\at(&s->local,A)) && search_shape_cells{A,B}(s);
    lemma scene_origin_row{A,B}: \forall nc_pose *p, integer i,j;
      fk_pose_numeric_equal{A,B}(p) && 0 <= i < 3 && 0 <= j < 3 ==>
      acceptance_row_inner{A}(p,i,j) == acceptance_row_inner{B}(p,i,j);
    lemma scene_budget_origin{A,B}: \forall nc_pose *p, pose_budget before,after;
      fk_pose_numeric_equal{A,B}(p) && budget_trace_origin{A}(p,before,after) ==>
      budget_trace_origin{B}(p,before,after);
    lemma scene_budget_inputs{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w;
      scene_chain_kept{A,B}(m,q,w) ==> budget_trace_inputs_match{A,B}(m,q,q);
    lemma scene_budget_chain{A,B}: \forall nc_model *m, double *q, integer n;
      0 <= n <= 16 && budget_trace_inputs_match{A,B}(m,q,q) ==>
      budget_trace_prefix_matches{A,B}(m,q,q,n);
    lemma scene_budget_complete{A,B}: \forall nc_model *m, double *q, integer n, nc_pose *local,
        real rotation,position;
      0 <= n <= 16 && budget_trace_inputs_match{A,B}(m,q,q) && fk_pose_numeric_equal{A,B}(local) &&
      budget_trace_complete{A}(m,q,n,local,rotation,position) ==>
      budget_trace_complete{B}(m,q,n,local,rotation,position);
    lemma scene_local_row{A,B}: \forall nc_pose *p, integer i,j;
      fk_pose_numeric_equal{A,B}(p) && 0 <= i < 3 && 0 <= j < 3 ==>
      pose_row_inner{A}(p,i,j) == pose_row_inner{B}(p,i,j);
    lemma scene_local_determinant{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) ==> pose_determinant{A}(p) == pose_determinant{B}(p);
    lemma scene_local_gram{A,B}: \forall nc_pose *p, integer i,j, real identity,bound;
      fk_pose_numeric_equal{A,B}(p) && 0 <= i < 3 && 0 <= j < 3 &&
      \abs(pose_row_inner{A}(p,i,j)-identity) <= bound ==>
      \abs(pose_row_inner{B}(p,i,j)-identity) <= bound;
    lemma scene_local_quality{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) && pose_quality{A}(p) ==> pose_quality{B}(p);
    lemma scene_budget_transfer{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w,
        nc_pose *local, integer n, real rotation,position;
      0 <= n <= 16 && scene_chain_kept{A,B}(m,q,w) && fk_pose_numeric_equal{A,B}(local) &&
      budget_trace_complete{A}(m,q,n,local,rotation,position) ==>
      budget_trace_complete{B}(m,q,n,local,rotation,position);
    lemma scene_compose_values: \forall nc_pose a,b,c,x,y;
      fk_trace_equal(a,x) && fk_trace_equal(b,y) && fk_trace_compose(a,b,c) ==>
      fk_trace_compose(x,y,c);
    lemma scene_equal_values: \forall nc_pose a,b,c;
      fk_trace_equal(a,b) && fk_trace_equal(a,c) ==> fk_trace_equal(b,c);
    lemma scene_link_transfer{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w,
        nc_shape *s, nc_pose t;
      \at(m->count,A) <= 16 && scene_chain_kept{A,B}(m,q,w) && scene_shape_kept{A,B}(s) &&
      0 <= \at(s->link,A) < \at(m->count,A) &&
      fk_trace_compose(\at(w->links[s->link],A),\at(s->local,A),t) ==>
      fk_trace_compose(\at(w->links[s->link],B),\at(s->local,B),t);
    lemma scene_allowance_transfer{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w,
        nc_shape *s, real rotation,position;
      \at(m->count,A) <= 16 && scene_chain_kept{A,B}(m,q,w) && scene_shape_kept{A,B}(s) &&
      0 <= \at(s->link,A) < \at(m->count,A) &&
      budget_trace_complete{A}(m,q,\at(s->link,A)+1,\at(&s->local,A),rotation,position) ==>
      budget_trace_complete{B}(m,q,\at(s->link,B)+1,\at(&s->local,B),rotation,position);
    lemma scene_quality_restored{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) && pose_quality{B}(p) ==> pose_quality{A}(p);
    lemma scene_placement_transfer{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w,
        nc_shape *s, nc_pose t, real rotation,position;
      \at(m->count,A) <= 16 && scene_chain_kept{A,B}(m,q,w) && scene_shape_kept{A,B}(s) &&
      scene_placement{A}(m,q,w,s,t,rotation,position) ==>
      scene_placement{B}(m,q,w,s,t,rotation,position);
    lemma scene_radius_transfer{A,B}: \forall nc_shape *s, real radius;
      search_shape_cells{A,B}(s) && shape_radius_covers{A}(s,radius) ==>
      shape_radius_covers{B}(s,radius);
    lemma scene_nominal_transfer{A,B}: \forall nc_shape *s, real x,y,z,upper;
      search_shape_cells{A,B}(s) && nominal_projection_covers{A}(s,x,y,z,upper) ==>
      nominal_projection_covers{B}(s,x,y,z,upper);
    lemma scene_terms_transfer{A,B}: \forall nc_shape *s, nc_pose t,
        real ux,uy,uz,rotation,position,upper,radius,
        real x,y,z,u_norm,dot_error,polar_error,nominal,translation;
      search_shape_cells{A,B}(s) &&
      projection_value_terms{A}(s,t,ux,uy,uz,rotation,position,upper,radius,
        x,y,z,u_norm,dot_error,polar_error,nominal,translation) ==>
      projection_value_terms{B}(s,t,ux,uy,uz,rotation,position,upper,radius,
        x,y,z,u_norm,dot_error,polar_error,nominal,translation);
    lemma scene_projection_transfer{A,B}: \forall nc_shape *s, nc_pose t,
        real ux,uy,uz,rotation,position,upper,radius;
      search_shape_cells{A,B}(s) &&
      projection_value_certificate{A}(s,t,ux,uy,uz,rotation,position,upper,radius) ==>
      projection_value_certificate{B}(s,t,ux,uy,uz,rotation,position,upper,radius);
    lemma scene_separation_transfer{A,B}: \forall nc_shape *a,*b, nc_pose ta,tb, real ar,ap,br,bp;
      scene_shape_kept{A,B}(a) && scene_shape_kept{A,B}(b) &&
      pair_value_separated{A}(a,ta,b,tb,ar,ap,br,bp) ==>
      pair_value_separated{B}(a,ta,b,tb,ar,ap,br,bp);
    lemma scene_shapes_transfer{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w,
        nc_shape *a,*b;
      \at(m->count,A) <= 16 && scene_chain_kept{A,B}(m,q,w) &&
      scene_shape_kept{A,B}(a) && scene_shape_kept{A,B}(b) &&
      shapes_certified{A}(m,q,w,a,b) ==> shapes_certified{B}(m,q,w,a,b);
    }
*/

/* Place one shape and bound the error of that placement. World shapes are used as supplied. */
/*@ requires scene_chain((nc_model*)m,(double*)q,(nc_ik_workspace*)w);
    requires scene_local_pose((nc_shape*)s);
    requires \valid(out) && \valid(allowance+(0..1)) && \separated(out,allowance+(0..1));
    requires placement_apart: \separated(out,m) && \separated(out,q+(0..15)) && \separated(out,s) &&
        \separated(out,w) && \separated(out,&__fc_errno);
    terminates \true; exits \false;
    assigns *out,allowance[0..1];
    ensures placement_status: \result == NC_COLLISION_CLEAR || \result == NC_COLLISION_INVALID ||
        \result == NC_COLLISION_INDETERMINATE;
    ensures placement_ready: \result == NC_COLLISION_CLEAR ==>
        \initialized(out) && \initialized(&allowance[0]) && \initialized(&allowance[1]);
    ensures placement_traced: \result == NC_COLLISION_CLEAR ==>
        scene_placement{Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,(nc_shape*)s,
            \at(*out,Post),\at((real)allowance[0],Post),\at((real)allowance[1],Post));
*/
static nc_collision_status place_scene_shape(const nc_model *m, const nc_shape *s, const double *q,
                                             const nc_ik_workspace *w, nc_pose *out,
                                             double allowance[2]) {
    double rotation, position;
    int bounded = 0;
    /*@ assert placement_cells_apart:
        (\forall integer k; 0 <= k < 9 ==> &out->r[k] != &allowance[0] && &out->r[k] != &allowance[1]) &&
        (\forall integer k; 0 <= k < 3 ==> &out->p[k] != &allowance[0] && &out->p[k] != &allowance[1]); */
    if (s->link < 0) {
        if (!shape_pose(m, s, w, out))
            return NC_COLLISION_INVALID;
        /*@ assert placement_world: *out == \at(s->local,Pre); */
        /*@ ghost WorldPlaced: ; */
        allowance[0] = 0.0;
        allowance[1] = 0.0;
        /*@ assert placement_world_kept: *out == \at(*out,WorldPlaced); */
        /*@ assert placement_world_value: fk_trace_equal(\at(s->local,Pre),*out); */
        return NC_COLLISION_CLEAR;
    }
    bounded =
        nc_geometry_pose_budget(m, q, (uint32_t)s->link + 1u, &s->local, &rotation, &position);
    /*@ assert placement_local_kept: s->local == \at(s->local,Pre); */
    /*@ assert placement_link_kept: 0 <= s->link < m->count ==>
        w->links[s->link] == \at(w->links[s->link],Pre); */
    if (!shape_pose(m, s, w, out))
        return NC_COLLISION_INVALID;
    /*@ assert placement_link:
        fk_trace_compose(\at(w->links[s->link],Pre),\at(s->local,Pre),*out); */
    if (!bounded)
        return NC_COLLISION_INDETERMINATE;
    /*@ ghost LinkPlaced: ; */
    /*@ assert placement_pose_ready: \initialized(out); */
    allowance[0] = rotation;
    /*@ assert placement_rotation_kept: *out == \at(*out,LinkPlaced); */
    /*@ assert placement_stored:
        fk_trace_compose(\at(w->links[s->link],Pre),\at(s->local,Pre),*out); */
    /*@ ghost RotationStored: ; */
    allowance[1] = position;
    /*@ assert placement_position_kept: *out == \at(*out,RotationStored); */
    /*@ assert placement_pose_initialized: \initialized(out); */
    /*@ assert placement_attached:
        fk_trace_compose(\at(w->links[s->link],Pre),\at(s->local,Pre),*out); */
    return NC_COLLISION_CLEAR;
}

/*@ predicate scene_vertices_apart{L}(nc_shape *s,nc_collision_workspace *g) =
        s->kind == NC_CONVEX ==> (\forall integer j,k; 0 <= j < s->mesh.vertex_count &&
          0 <= k < 3 ==> \separated((double*)&s->mesh.vertices[j][k],g));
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
*/
/*@ lemma scene_vertex_cells{L}: \forall nc_shape *s, nc_collision_workspace *g;
      scene_operand(s,g) ==> scene_vertices_apart(s,g);
*/
/* Everything outside the collision buffers is unchanged. */
/*@ axiomatic SceneFrame {
    predicate scene_outside_kept{A,B}(nc_collision_workspace *g) =
      (\forall double *p; \separated(p,g) ==> (\at(\is_finite(*p),A) <==> \at(\is_finite(*p),B)) &&
        \at((real)*p,A) == \at((real)*p,B)) &&
      (\forall char *p; \separated(p,g) ==> (\initialized{A}(p) <==> \initialized{B}(p)));
    predicate scene_model_layout{A,B}(nc_model *m,double *q,nc_ik_workspace *w) =
      \at(m->count,A) == \at(m->count,B) &&
      (\forall integer k; 0 <= k < 16 ==> \at(m->joints[k].kind,A) == \at(m->joints[k].kind,B)) &&
      (\valid_read{A}(m) ==> \valid_read{B}(m)) && (\valid_read{A}(w) ==> \valid_read{B}(w)) &&
      (\valid_read{A}(q+(0..15)) ==> \valid_read{B}(q+(0..15)));
    predicate scene_shape_layout{A,B}(nc_shape *s) =
      \at(s->link,A) == \at(s->link,B) && search_layout{A,B}(s) && search_layout{B,A}(s) &&
      (\valid_read{A}(s) ==> \valid_read{B}(s)) &&
      (\forall integer j; \valid_read{A}(\at(s->mesh.vertices[j]+(0..2),A)) <==>
        \valid_read{B}(\at(s->mesh.vertices[j]+(0..2),A)));
    lemma scene_frame_chain_kept{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w,
        nc_collision_workspace *g;
      scene_chain{A}(m,q,w) && scene_buffers{A}(m,q,w,g) && scene_outside_kept{A,B}(g) &&
      scene_model_layout{A,B}(m,q,w) ==> scene_chain_kept{B,A}(m,q,w);
    lemma scene_frame_pose{A,B}: \forall nc_pose *p, nc_collision_workspace *g;
      \separated(p,g) && scene_outside_kept{A,B}(g) ==> fk_pose_numeric_equal{B,A}(p);
    lemma scene_frame_rotation{A,B}: \forall nc_pose *p, real bound;
      fk_pose_numeric_equal{B,A}(p) && rotation_bounded{A}(p,bound) ==> rotation_bounded{B}(p,bound);
    lemma scene_frame_translation{A,B}: \forall nc_pose *p, real bound;
      fk_pose_numeric_equal{B,A}(p) && translation_bounded{A}(p,bound) ==>
      translation_bounded{B}(p,bound);
    lemma scene_frame_quality{A,B}: \forall nc_pose *p, nc_collision_workspace *g;
      \separated(p,g) && scene_outside_kept{A,B}(g) && pose_quality{A}(p) ==> pose_quality{B}(p);
    lemma scene_frame_link{A,B}: \forall nc_pose *p, nc_collision_workspace *g;
      \separated(p,g) && scene_outside_kept{A,B}(g) && rotation_bounded{A}(p,1e30) &&
      translation_bounded{A}(p,1e30) ==> rotation_bounded{B}(p,1e30) && translation_bounded{B}(p,1e30);
    lemma scene_frame_chain{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w,
        nc_collision_workspace *g;
      scene_chain{A}(m,q,w) && scene_buffers{A}(m,q,w,g) && scene_outside_kept{A,B}(g) &&
      scene_model_layout{A,B}(m,q,w) ==> scene_chain{B}(m,q,w);
    lemma scene_frame_shape_kept{A,B}: \forall nc_shape *s, nc_collision_workspace *g;
      scene_operand{A}(s,g) && scene_outside_kept{A,B}(g) && scene_shape_layout{A,B}(s) ==>
      scene_shape_kept{B,A}(s);
    lemma scene_frame_shape{A,B}: \forall nc_shape *s, nc_collision_workspace *g;
      scene_operand{A}(s,g) && scene_outside_kept{A,B}(g) && scene_shape_layout{A,B}(s) ==>
      scene_operand{B}(s,g);
    }
*/
/*@ requires scene_chain((nc_model*)m,(double*)q,(nc_ik_workspace*)w);
    requires scene_operand((nc_shape*)a,g) && scene_operand((nc_shape*)b,g);
    requires scene_buffers((nc_model*)m,(double*)q,(nc_ik_workspace*)w,g);
    terminates \true; exits \false;
    assigns *g;
    ensures scene_pair_status: \result == NC_COLLISION_CLEAR || \result == NC_COLLISION_HIT ||
        \result == NC_COLLISION_INVALID || \result == NC_COLLISION_UNSUPPORTED ||
        \result == NC_COLLISION_INDETERMINATE;
    ensures scene_pair_clear: \result == NC_COLLISION_CLEAR ==>
        shapes_certified{Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,(nc_shape*)a,(nc_shape*)b);
*/
static nc_collision_status check_scene_pair(const nc_model *m, const nc_shape *a, const nc_shape *b,
                                            const double *q, const nc_ik_workspace *w,
                                            nc_collision_workspace *g) {
    nc_collision_status status = NC_COLLISION_INVALID;
    double a_rotation = 0.0, a_position = 0.0, b_rotation = 0.0, b_position = 0.0;
    /* The search overwrites the simplex later. Until then it holds the allowances. */
    status = place_scene_shape(m, a, q, w, &g->a, g->simplex[0]);
    if (status != NC_COLLISION_CLEAR)
        return status;
    a_rotation = g->simplex[0][0];
    a_position = g->simplex[0][1];
    /*@ ghost FirstPlaced: ; */
    /*@ assert placed_outside: scene_outside_kept{Pre,Here}(g); */
    /*@ assert placed_model: scene_model_layout{Pre,Here}((nc_model*)m,(double*)q,(nc_ik_workspace*)w); */
    /*@ assert placed_second: scene_shape_layout{Pre,Here}((nc_shape*)b); */
    /*@ assert pair_chain_kept:
        scene_chain_kept{Here,Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w); */
    /*@ assert pair_chain_ready: scene_chain((nc_model*)m,(double*)q,(nc_ik_workspace*)w); */
    /*@ assert pair_second_ready: scene_operand((nc_shape*)b,g); */
    /*@ assert pair_second_kept: scene_shape_kept{Here,Pre}((nc_shape*)b); */
    /*@ assert pair_second_output: \separated(&g->b,(nc_shape*)b) && \separated(&g->b,&__fc_errno); */
    status = place_scene_shape(m, b, q, w, &g->b, g->simplex[0]);
    if (status != NC_COLLISION_CLEAR)
        return status;
    b_rotation = g->simplex[0][0];
    b_position = g->simplex[0][1];
    /*@ ghost SecondPlaced: ; */
    /*@ assert pair_first_initialized: \initialized(&g->a); */
    /*@ assert pair_second_traced: scene_placement{Pre}((nc_model*)m,(double*)q,
        (nc_ik_workspace*)w,(nc_shape*)b,g->b,(real)b_rotation,(real)b_position); */
    /*@ assert pair_first_pose: g->a == \at(g->a,FirstPlaced); */
    /*@ assert pair_first_traced: scene_placement{Pre}((nc_model*)m,(double*)q,
        (nc_ik_workspace*)w,(nc_shape*)a,g->a,(real)a_rotation,(real)a_position); */
    /*@ assert ready_outside: scene_outside_kept{Pre,Here}(g); */
    /*@ assert ready_first: scene_shape_layout{Pre,Here}((nc_shape*)a); */
    /*@ assert ready_second: scene_shape_layout{Pre,Here}((nc_shape*)b); */
    /*@ assert pair_first_shape: scene_operand((nc_shape*)a,g); */
    /*@ assert pair_second_shape: scene_operand((nc_shape*)b,g); */
    /*@ assert pair_first_operand: pair_operand((nc_shape*)a,&g->a,g); */
    /*@ assert pair_second_operand: pair_operand((nc_shape*)b,&g->b,g); */
    status = shapes_collide_with_budget(a, &g->a, b, &g->b, a_rotation, a_position, b_rotation,
                                        b_position, g);
    if (status != NC_COLLISION_CLEAR)
        return status;
    /*@ assert pair_poses_kept:
        g->a == \at(g->a,SecondPlaced) && g->b == \at(g->b,SecondPlaced); */
    /*@ assert checked_outside: scene_outside_kept{Pre,Here}(g); */
    /*@ assert checked_first: scene_shape_layout{Pre,Here}((nc_shape*)a); */
    /*@ assert checked_second: scene_shape_layout{Pre,Here}((nc_shape*)b); */
    /*@ assert pair_first_unchanged: scene_shape_kept{Here,Pre}((nc_shape*)a); */
    /*@ assert pair_second_unchanged: scene_shape_kept{Here,Pre}((nc_shape*)b); */
    /*@ assert pair_values_separated: pair_value_separated((nc_shape*)a,g->a,(nc_shape*)b,g->b,
        a_rotation,a_position,b_rotation,b_position); */
    /*@ assert pair_inputs_separated: pair_value_separated{Pre}((nc_shape*)a,\at(g->a,Here),
        (nc_shape*)b,\at(g->b,Here),a_rotation,a_position,b_rotation,b_position); */
    return NC_COLLISION_CLEAR;
}

/*@ predicate scene_layout{L}(nc_scene *scene,nc_collision_workspace *g) =
        \valid_read(scene) && \initialized(scene) && \separated(scene,g) &&
        (scene->shape_count > 0 ==> \valid_read(scene->shapes+(0..scene->shape_count-1))) &&
        (\forall integer j; 0 <= j < scene->shape_count ==> scene_operand(&scene->shapes[j],g)) &&
        (scene->pair_count > 0 ==> \valid_read(scene->pairs+(0..scene->pair_count-1))) &&
        (\forall integer j; 0 <= j < scene->pair_count ==> \initialized(&scene->pairs[j]) &&
          \separated(&scene->pairs[j],g));
*/
/*@ lemma scene_pair_parts{L}: \forall nc_model *m, double *q, nc_ik_workspace *w, nc_scene *scene,
        integer j; scene_pair_certified(m,q,w,scene,j) ==>
      scene->pairs[j].a < scene->shape_count && scene->pairs[j].b < scene->shape_count &&
      scene->pairs[j].a != scene->pairs[j].b && shapes_certified(m,q,w,
        &scene->shapes[scene->pairs[j].a],&scene->shapes[scene->pairs[j].b]);
*/
/*@ axiomatic SceneTrace {
    predicate scene_axes_kept{A,B}(nc_model *m) = \forall integer k,i; 0 <= k < 16 && 0 <= i < 3 ==>
      \at((real)m->joints[k].axis[i],A) == \at((real)m->joints[k].axis[i],B);
    lemma scene_pose_value{A,B}: \forall nc_pose *p; fk_pose_numeric_equal{A,B}(p) ==>
      fk_trace_equal(\at(*p,A),\at(*p,B));
    lemma scene_compose_result: \forall nc_pose a,b,c,d;
      fk_trace_compose(a,b,c) && fk_trace_equal(c,d) ==> fk_trace_compose(a,b,d);
    lemma scene_equal_self: \forall nc_pose a; fk_trace_equal(a,a);
    lemma scene_compose_inputs: \forall nc_pose a,b,c,x,y;
      fk_trace_equal(a,x) && fk_trace_equal(b,y) && fk_trace_compose(a,b,c) ==>
      fk_trace_compose(x,y,c);
    lemma scene_step_values: \forall nc_pose a,b,c,x,y,z, nc_joint_kind kind, real u,v,w,q;
      fk_trace_equal(a,x) && fk_trace_equal(b,y) && fk_trace_equal(c,z) &&
      fk_trace_step(a,b,kind,u,v,w,q,c) ==> fk_trace_step(x,y,kind,u,v,w,q,z);
    lemma scene_initial_values: \forall nc_pose b,c,y,z, nc_joint_kind kind, real u,v,w,q;
      fk_trace_equal(b,y) && fk_trace_equal(c,z) &&
      fk_trace_initial_step(b,kind,u,v,w,q,c) ==> fk_trace_initial_step(y,kind,u,v,w,q,z);
    lemma scene_first_joint{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w;
      scene_axes_kept{A,B}(m) && scene_chain_kept{A,B}(m,q,w) && 1 <= \at(m->count,A) <= 16 ==>
      \at(m->joints[0].kind,A) == \at(m->joints[0].kind,B) && \at((real)q[0],A) == \at((real)q[0],B) &&
      \at((real)m->joints[0].axis[0],A) == \at((real)m->joints[0].axis[0],B) &&
      \at((real)m->joints[0].axis[1],A) == \at((real)m->joints[0].axis[1],B) &&
      \at((real)m->joints[0].axis[2],A) == \at((real)m->joints[0].axis[2],B) &&
      fk_trace_equal(\at(m->joints[0].origin,A),\at(m->joints[0].origin,B)) &&
      fk_trace_equal(\at(w->links[0],A),\at(w->links[0],B));
    predicate scene_prefix_at{L}(nc_model *m,double *q,nc_ik_workspace *w,integer j) =
      (j == 0 ? fk_trace_initial_step(m->joints[j].origin,m->joints[j].kind,
          (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],(real)m->joints[j].axis[2],
          (real)q[j],w->links[j]) :
          fk_trace_step(w->links[j-1],m->joints[j].origin,m->joints[j].kind,
          (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],(real)m->joints[j].axis[2],
          (real)q[j],w->links[j]));
    lemma scene_prefix_member{L}: \forall nc_model *m, double *q, nc_ik_workspace *w, integer n,j;
      0 <= j < n && fk_trace_prefix(m,q,w,n) ==> scene_prefix_at(m,q,w,j);
    lemma scene_prefix_initial{L}: \forall nc_model *m, double *q, nc_ik_workspace *w, integer n;
      0 < n && fk_trace_prefix(m,q,w,n) ==>
      fk_trace_initial_step(m->joints[0].origin,m->joints[0].kind,(real)m->joints[0].axis[0],
        (real)m->joints[0].axis[1],(real)m->joints[0].axis[2],(real)q[0],w->links[0]);
    lemma scene_prefix_values{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w, integer n;
      scene_axes_kept{A,B}(m) && scene_chain_kept{A,B}(m,q,w) && n <= \at(m->count,A) <= 16 &&
      fk_trace_prefix{A}(m,q,w,n) ==> fk_trace_prefix{B}(m,q,w,n);
    }
*/
/*@ axiomatic SceneResult {
    predicate scene_indices_kept{A,B}(nc_model *m,double *q,nc_ik_workspace *w,nc_scene *scene) =
      scene_model_layout{A,B}(m,q,w) &&
      \at(scene->shapes,A) == \at(scene->shapes,B) && \at(scene->pairs,A) == \at(scene->pairs,B) &&
      \at(scene->shape_count,A) == \at(scene->shape_count,B) &&
      \at(scene->pair_count,A) == \at(scene->pair_count,B) &&
      (\forall integer j; 0 <= j < \at(scene->pair_count,A) ==>
        \at(scene->pairs[j].a,A) == \at(scene->pairs[j].a,B) &&
        \at(scene->pairs[j].b,A) == \at(scene->pairs[j].b,B)) &&
      (\forall integer j; 0 <= j < \at(scene->shape_count,A) ==>
        scene_shape_layout{A,B}(\at(&scene->shapes[j],A)));
    lemma scene_chain_forward{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w;
      scene_chain_kept{B,A}(m,q,w) ==> scene_chain_kept{A,B}(m,q,w);
    lemma scene_shape_forward{A,B}: \forall nc_shape *s, nc_collision_workspace *g;
      scene_operand{A}(s,g) && scene_outside_kept{A,B}(g) && scene_shape_layout{A,B}(s) ==>
      scene_shape_kept{A,B}(s);
    lemma scene_chain_count{L}: \forall nc_model *m, double *q, nc_ik_workspace *w;
      scene_chain(m,q,w) ==> m->count <= 16;
    lemma scene_chain_carried{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w,
        nc_collision_workspace *g;
      scene_chain{A}(m,q,w) && scene_buffers{A}(m,q,w,g) && scene_outside_kept{A,B}(g) &&
      scene_model_layout{A,B}(m,q,w) ==> scene_chain_kept{A,B}(m,q,w);
    }
*/
/*@ requires scene_chain((nc_model*)m,(double*)q,(nc_ik_workspace*)w);
    requires scene_layout((nc_scene*)scene,g);
    requires scene_buffers((nc_model*)m,(double*)q,(nc_ik_workspace*)w,g);
    requires pair_index == \null || (\valid(pair_index) && \separated(pair_index,g));
    terminates \true; exits \false;
    assigns *g,*pair_index;
    ensures scene_pairs_status: \result == NC_COLLISION_CLEAR || \result == NC_COLLISION_HIT ||
        \result == NC_COLLISION_INVALID || \result == NC_COLLISION_UNSUPPORTED ||
        \result == NC_COLLISION_INDETERMINATE;
    ensures scene_pairs_clear: \result == NC_COLLISION_CLEAR ==>
        (\forall integer j; 0 <= j < scene->pair_count ==>
          scene_pair_certified((nc_model*)m,(double*)q,(nc_ik_workspace*)w,(nc_scene*)scene,j));
    ensures scene_pairs_outside: \result == NC_COLLISION_CLEAR ==> scene_outside_kept{Pre,Post}(g) &&
        scene_indices_kept{Pre,Post}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,(nc_scene*)scene) &&
        scene_chain_kept{Pre,Post}((nc_model*)m,(double*)q,(nc_ik_workspace*)w);
*/
static nc_collision_status check_scene_pairs(const nc_model *m, const nc_scene *scene,
                                             const double *q, const nc_ik_workspace *w,
                                             nc_collision_workspace *g, uint32_t *pair_index) {
    uint32_t i;
    /*@ loop invariant scene_index: 0 <= i <= scene->pair_count;
        loop invariant scene_prefix_clear: \forall integer j; 0 <= j < i ==>
          scene_pair_certified{Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,(nc_scene*)scene,j);
        loop invariant scene_prefix_indexes: \forall integer j; 0 <= j < i ==>
          scene->pairs[j].a < scene->shape_count && scene->pairs[j].b < scene->shape_count &&
          scene->pairs[j].a != scene->pairs[j].b;
        loop invariant scene_prefix_shapes: \forall integer j; 0 <= j < i ==>
          shapes_certified{Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,
            \at(&scene->shapes[scene->pairs[j].a],Pre),\at(&scene->shapes[scene->pairs[j].b],Pre));
        loop assigns i,*g;
        loop variant scene->pair_count - i;
    */
    for (i = 0; i < scene->pair_count; i++) {
        const uint32_t a = scene->pairs[i].a, b = scene->pairs[i].b;
        nc_collision_status status = NC_COLLISION_INVALID;
        if (a < scene->shape_count && b < scene->shape_count && a != b) {
            const nc_shape *first = &scene->shapes[a], *second = &scene->shapes[b];
            /*@ assert loop_outside: scene_outside_kept{Pre,Here}(g); */
            /*@ assert loop_model:
                scene_model_layout{Pre,Here}((nc_model*)m,(double*)q,(nc_ik_workspace*)w); */
            /*@ assert loop_chain_kept:
                scene_chain_kept{Here,Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w); */
            /*@ assert loop_chain_ready: scene_chain((nc_model*)m,(double*)q,(nc_ik_workspace*)w); */
            /*@ assert loop_first_input: scene_operand{Pre}((nc_shape*)first,g); */
            /*@ assert loop_first_vertices: scene_vertices_apart{Pre}((nc_shape*)first,g); */
            /*@ assert loop_first_ready: scene_operand((nc_shape*)first,g); */
            /*@ assert loop_first_kept: scene_shape_kept{Here,Pre}((nc_shape*)first); */
            /*@ assert loop_second_input: scene_operand{Pre}((nc_shape*)second,g); */
            /*@ assert loop_second_vertices: scene_vertices_apart{Pre}((nc_shape*)second,g); */
            /*@ assert loop_second_ready: scene_operand((nc_shape*)second,g); */
            /*@ assert loop_second_kept: scene_shape_kept{Here,Pre}((nc_shape*)second); */
            status = check_scene_pair(m, first, second, q, w, g);
            /*@ assert loop_shapes_clear: status == NC_COLLISION_CLEAR ==>
                shapes_certified{Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,
                    (nc_shape*)first,(nc_shape*)second); */
        }
        if (status != NC_COLLISION_CLEAR) {
            if (pair_index)
                *pair_index = i;
            return status;
        }
        /*@ assert loop_pair_clear:
            scene_pair_certified{Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,(nc_scene*)scene,i); */
    }
    /*@ assert ended_outside: scene_outside_kept{Pre,Here}(g); */
    /*@ assert ended_indices:
        scene_indices_kept{Pre,Here}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,(nc_scene*)scene); */
    /*@ assert ended_chain: scene_chain_kept{Pre,Here}((nc_model*)m,(double*)q,(nc_ik_workspace*)w); */
    /*@ assert ended_inputs: \forall integer j; 0 <= j < scene->shape_count ==>
        scene_operand{Pre}(&scene->shapes[j],g); */
    /*@ assert ended_layouts: \forall integer j; 0 <= j < scene->shape_count ==>
        scene_shape_layout{Pre,Here}(&scene->shapes[j]); */
    /*@ assert ended_shapes: \forall integer j; 0 <= j < scene->shape_count ==>
        scene_shape_kept{Pre,Here}(&scene->shapes[j]); */
    /*@ assert ended_indexes: \forall integer j; 0 <= j < scene->pair_count ==>
        scene->pairs[j].a < scene->shape_count && scene->pairs[j].b < scene->shape_count &&
        scene->pairs[j].a != scene->pairs[j].b; */
    /*@ assert ended_first: \forall integer j; 0 <= j < scene->pair_count ==>
        scene_shape_kept{Pre,Here}(&scene->shapes[scene->pairs[j].a]); */
    /*@ assert ended_second: \forall integer j; 0 <= j < scene->pair_count ==>
        scene_shape_kept{Pre,Here}(&scene->shapes[scene->pairs[j].b]); */
    /*@ assert ended_certified: \forall integer j; 0 <= j < scene->pair_count ==>
        shapes_certified{Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,
            &scene->shapes[scene->pairs[j].a],&scene->shapes[scene->pairs[j].b]); */
    /*@ assert ended_count: \at(m->count,Pre) <= 16; */
    /*@ assert ended_pairs: \forall integer j; 0 <= j < scene->pair_count ==>
        scene_pair_certified((nc_model*)m,(double*)q,(nc_ik_workspace*)w,(nc_scene*)scene,j); */
    return NC_COLLISION_CLEAR;
}

/* FK writes only the kinematic workspace, so the listed shapes and pairs stay readable. */
/*@ axiomatic SceneInput {
    predicate scene_shape_apart{L}(nc_shape *s,nc_ik_workspace *w,uint32_t *index) =
      \separated(s,w) && (s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(s->mesh.vertices[j]+(0..2),w))) && (index == \null || \separated(s,index));
    predicate scene_apart{L}(nc_scene *scene,nc_ik_workspace *w,uint32_t *index) =
      \separated(scene,w) && (index == \null || \separated(scene,index)) &&
      (\forall integer j; 0 <= j < scene->shape_count ==>
        scene_shape_apart(&scene->shapes[j],w,index)) &&
      (\forall integer j; 0 <= j < scene->pair_count ==> \separated(&scene->pairs[j],w) &&
        (index == \null || \separated(&scene->pairs[j],index)));
    predicate scene_fk_kept{A,B}(nc_ik_workspace *w) =
      (\forall double *p; \separated(p,w) ==> (\at(\is_finite(*p),A) <==> \at(\is_finite(*p),B)) &&
        \at((real)*p,A) == \at((real)*p,B)) &&
      (\forall char *p; \separated(p,w) ==> \initialized{A}(p) ==> \initialized{B}(p));
    predicate scene_sizes{L}(nc_scene *scene) =
      scene->shape_count <= 1024 && scene->pair_count <= 65536 &&
      (scene->shape_count > 0 ==> scene->shapes != \null) &&
      (scene->pair_count > 0 ==> scene->pairs != \null);
    lemma scene_fk_pose{A,B}: \forall nc_pose *p, nc_ik_workspace *w;
      \separated(p,w) && scene_fk_kept{A,B}(w) ==> fk_pose_numeric_equal{B,A}(p);
    lemma scene_fk_quality{A,B}: \forall nc_pose *p, nc_ik_workspace *w;
      fk_pose_numeric_equal{B,A}(p) && scene_fk_kept{A,B}(w) && pose_quality{A}(p) ==>
      pose_quality{B}(p);
    lemma scene_joint_origin{L}: \forall nc_joint *j; joint_quality(j) ==> pose_quality(&j->origin);
    lemma scene_model_origin{L}: \forall nc_model *m, integer k;
      model_quality(m) && 0 <= k < m->count ==> pose_quality(&m->joints[k].origin);
    lemma scene_model_count{L}: \forall nc_model *m; model_quality(m) ==> 1 <= m->count <= 16;
    lemma scene_fk_model{A,B}: \forall nc_model *m, nc_ik_workspace *w;
      \separated(m,w) && scene_fk_kept{A,B}(w) && \at(m->count,A) == \at(m->count,B) &&
      model_quality{A}(m) ==> 1 <= \at(m->count,B) <= 16 &&
      (\forall integer k; 0 <= k < \at(m->count,B) ==> pose_quality{B}(\at(&m->joints[k].origin,B)));
    lemma scene_fk_limits{L}: \forall nc_model *m, double *q, integer k;
      model_quality(m) && 0 <= k < m->count && \is_finite(q[k]) &&
      m->joints[k].lower <= q[k] <= m->joints[k].upper ==> -1e6 <= q[k] <= 1e6;
    lemma scene_fk_shape{A,B}: \forall nc_shape *s, nc_ik_workspace *w, nc_collision_workspace *g,
        uint32_t *index;
      scene_operand{A}(s,g) && scene_shape_apart{A}(s,w,index) && scene_fk_kept{A,B}(w) &&
      scene_shape_layout{A,B}(s) ==> scene_operand{B}(s,g);
    }
*/
/* Same as nc_fk, stated as one write to the whole workspace. */
/*@ requires m == \null || \valid_read(m);
    requires m == \null || \initialized(&m->count);
    requires m != \null && 1 <= m->count <= 16 ==>
        \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
    requires m != \null && 1 <= m->count <= 16 ==>
        (\forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2)));
    requires q == \null || \valid_read(q+(0..15));
    requires m != \null && q != \null && 1 <= m->count <= 16 ==> \initialized(q+(0..m->count-1));
    requires kinematics == \null || \valid(kinematics);
    requires \separated(m,kinematics) && \separated(m+(..),&__fc_errno) &&
        \separated(kinematics+(..),&__fc_errno) && \separated(q+(..),&__fc_errno);
    requires kinematics != \null ==> \separated(q+(0..15),kinematics);
    terminates \true; exits \false;
    assigns *kinematics;
    ensures links_status: \result == 0 || \result == 1;
    ensures links_inputs: \result == 1 ==> m != \null && q != \null && kinematics != \null;
    ensures links_model: \result == 1 ==> \at(model_quality((nc_model*)m),Pre);
    ensures links_limits: \result == 1 ==> (\forall integer k; 0 <= k < \at(m->count,Pre) ==>
        \at(\is_finite(q[k]) && -1e6 <= q[k] <= 1e6,Pre));
    ensures links_trace: \result == 1 ==> fk_trace_prefix((nc_model*)m,(double*)q,kinematics,m->count);
    ensures links_ready: \result == 1 ==> fk_cache_initialized(kinematics,\at(m->count,Pre));
    ensures links_numeric: \result == 1 ==> fk_cache_numeric(kinematics,\at(m->count,Pre));
*/
static int place_scene_links(const nc_model *m, const double *q, nc_ik_workspace *kinematics) {
    return nc_fk(m, q, kinematics);
}

/*@ requires m == \null || \valid_read(m);
    requires m == \null || \initialized(&m->count);
    requires m != \null && 1 <= m->count <= 16 ==>
        \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
    requires m != \null && 1 <= m->count <= 16 ==>
        (\forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2)));
    requires q == \null || \valid_read(q+(0..15));
    requires m != \null && q != \null && 1 <= m->count <= 16 ==> \initialized(q+(0..m->count-1));
    requires kinematics == \null || \valid(kinematics);
    requires \separated(m,kinematics) && \separated(m+(..),&__fc_errno) &&
        \separated(kinematics+(..),&__fc_errno) && \separated(q+(..),&__fc_errno);
    requires kinematics != \null ==> \separated(q+(0..15),kinematics);
    requires pair_index == \null || (\valid(pair_index) && \separated(pair_index,geometry));
    requires scene != \null && geometry != \null;
    requires placed_scene_layout: scene_layout((nc_scene*)scene,geometry);
    requires placed_scene_apart: scene_apart((nc_scene*)scene,kinematics,pair_index);
    requires placed_scene_buffers: scene_buffers((nc_model*)m,(double*)q,kinematics,geometry);
    terminates \true; exits \false;
    assigns *kinematics,*geometry,*pair_index;
    ensures placed_scene_status: \result == NC_COLLISION_CLEAR || \result == NC_COLLISION_HIT ||
        \result == NC_COLLISION_INVALID || \result == NC_COLLISION_UNSUPPORTED ||
        \result == NC_COLLISION_INDETERMINATE;
    ensures placed_scene_inputs: \result == NC_COLLISION_CLEAR ==>
        m != \null && q != \null && scene != \null && kinematics != \null && geometry != \null;
    ensures placed_scene_model: \result == NC_COLLISION_CLEAR ==> \old(model_quality((nc_model*)m));
    ensures placed_scene_links: \result == NC_COLLISION_CLEAR ==>
        fk_trace_prefix((nc_model*)m,(double*)q,kinematics,m->count);
    ensures placed_scene_pairs: \result == NC_COLLISION_CLEAR ==>
        (\forall integer j; 0 <= j < scene->pair_count ==>
          scene_pair_certified((nc_model*)m,(double*)q,kinematics,(nc_scene*)scene,j));
*/
static nc_collision_status check_placed_scene(const nc_model *m, const nc_scene *scene,
                                              const double *q, nc_ik_workspace *kinematics,
                                              nc_collision_workspace *geometry,
                                              uint32_t *pair_index) {
    nc_collision_status status = NC_COLLISION_INVALID;
    /*@ assert fk_joint_inputs: m != \null && 1 <= m->count <= 16 ==>
        (\forall integer k; 0 <= k < m->count ==>
          \initialized(&m->joints[k].kind) && \initialized(m->joints[k].origin.r+(0..8)) &&
          \initialized(m->joints[k].origin.p+(0..2))); */
    if (!place_scene_links(m, q, kinematics))
        return NC_COLLISION_INVALID;
    /*@ ghost ChainPlaced: ; */
    /*@ assert fk_outside: scene_fk_kept{Pre,Here}(kinematics); */
    /*@ assert fk_layouts: \forall integer j; 0 <= j < scene->shape_count ==>
        scene_shape_layout{Pre,Here}(&scene->shapes[j]); */
    /*@ assert fk_operands: \forall integer j; 0 <= j < scene->shape_count ==>
        scene_operand(&scene->shapes[j],geometry); */
    /*@ assert fk_records: \initialized(scene) &&
        (\forall integer j; 0 <= j < scene->pair_count ==> \initialized(&scene->pairs[j])); */
    /*@ assert scene_fk_layout: scene_layout((nc_scene*)scene,geometry); */
    /*@ assert fk_count: m->count == \at(m->count,Pre); */
    /*@ assert fk_model: 1 <= m->count <= 16 &&
        (\forall integer k; 0 <= k < m->count ==> pose_quality((nc_pose*)&m->joints[k].origin)); */
    /*@ assert fk_joints: \forall integer k; 0 <= k < m->count ==>
        \initialized(&m->joints[k].kind) && \initialized(m->joints[k].origin.r+(0..8)) &&
        \initialized(m->joints[k].origin.p+(0..2)); */
    /*@ assert fk_inputs: \initialized(q+(0..m->count-1)) && (\forall integer k; 0 <= k < m->count ==>
        \is_finite(q[k]) && -1e6 <= q[k] <= 1e6); */
    /*@ assert fk_links: \forall integer k; 0 <= k < m->count ==>
        \initialized(kinematics->links[k].r+(0..8)) && \initialized(kinematics->links[k].p+(0..2)) &&
        rotation_bounded(&kinematics->links[k],1e30) && translation_bounded(&kinematics->links[k],1e30); */
    /*@ assert scene_fk_chain_ready: scene_chain((nc_model*)m,(double*)q,kinematics); */
    status = check_scene_pairs(m, scene, q, kinematics, geometry, pair_index);
    if (status != NC_COLLISION_CLEAR)
        return status;
    /*@ assert result_axes: scene_axes_kept{ChainPlaced,Here}((nc_model*)m); */
    /*@ assert result_count: m->count == \at(m->count,ChainPlaced) && m->count <= 16; */
    /*@ assert result_links: fk_trace_prefix((nc_model*)m,(double*)q,kinematics,m->count); */
    return NC_COLLISION_CLEAR;
}

/*@ requires m == \null || \valid_read(m);
    requires m == \null || \initialized(&m->count);
    requires m != \null && 1 <= m->count <= 16 ==>
        \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
    requires m != \null && 1 <= m->count <= 16 ==>
        (\forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2)));
    requires q == \null || \valid_read(q+(0..15));
    requires m != \null && q != \null && 1 <= m->count <= 16 ==> \initialized(q+(0..m->count-1));
    requires kinematics == \null || \valid(kinematics);
    requires \separated(m,kinematics) && \separated(m+(..),&__fc_errno) &&
        \separated(kinematics+(..),&__fc_errno) && \separated(q+(..),&__fc_errno);
    requires kinematics != \null ==> \separated(q+(0..15),kinematics);
    requires scene == \null || (\valid_read(scene) && \initialized(scene));
    requires pair_index == \null || (\valid(pair_index) && \separated(pair_index,m) &&
        \separated(pair_index,geometry) && (scene == \null || \separated(pair_index,scene)));
    requires scene_input_layout: scene != \null && geometry != \null && scene_sizes((nc_scene*)scene) ==>
        scene_layout((nc_scene*)scene,geometry) &&
        scene_apart((nc_scene*)scene,kinematics,pair_index);
    requires scene_input_buffers: geometry != \null ==>
        scene_buffers((nc_model*)m,(double*)q,kinematics,geometry);
    terminates \true; exits \false;
    assigns *kinematics,*geometry,*pair_index;
    ensures scene_clear_status: \result == NC_COLLISION_CLEAR || \result == NC_COLLISION_HIT ||
        \result == NC_COLLISION_INVALID || \result == NC_COLLISION_UNSUPPORTED ||
        \result == NC_COLLISION_INDETERMINATE;
    ensures scene_clear_inputs: \result == NC_COLLISION_CLEAR ==>
        m != \null && q != \null && scene != \null && kinematics != \null && geometry != \null;
    ensures scene_clear_model: \result == NC_COLLISION_CLEAR ==> \old(model_quality((nc_model*)m));
    ensures scene_clear_links: \result == NC_COLLISION_CLEAR ==>
        fk_trace_prefix((nc_model*)m,(double*)q,kinematics,m->count);
    ensures scene_clear_pairs: \result == NC_COLLISION_CLEAR ==>
        (\forall integer j; 0 <= j < scene->pair_count ==>
          scene_pair_certified((nc_model*)m,(double*)q,kinematics,(nc_scene*)scene,j));
*/
nc_collision_status nc_scene_check(const nc_model *m, const nc_scene *scene,
                                   const double q[NC_IK_MAX_DOF], nc_ik_workspace *kinematics,
                                   nc_collision_workspace *geometry, uint32_t *pair_index) {
    nc_collision_status status = NC_COLLISION_INVALID;
    if (pair_index)
        *pair_index = UINT32_MAX;
    /*@ assert index_outside: scene_fk_kept{Pre,Here}(kinematics); */
    /*@ assert index_model: m != \null ==> m->count == \at(m->count,Pre); */
    /*@ assert index_joints: m != \null && 1 <= m->count <= 16 ==>
        \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1)); */
    if (!scene || !geometry || scene->shape_count > 1024u || scene->pair_count > 65536u ||
        (scene->shape_count && !scene->shapes) || (scene->pair_count && !scene->pairs))
        return NC_COLLISION_INVALID;
    /*@ assert index_input: scene_layout{Pre}((nc_scene*)scene,geometry) &&
        scene_apart{Pre}((nc_scene*)scene,kinematics,pair_index); */
    /*@ assert index_layouts: \forall integer j; 0 <= j < scene->shape_count ==>
        scene_shape_layout{Pre,Here}(&scene->shapes[j]); */
    /*@ assert index_operands: \forall integer j; 0 <= j < scene->shape_count ==>
        scene_operand(&scene->shapes[j],geometry); */
    /*@ assert index_records: \initialized(scene) &&
        (\forall integer j; 0 <= j < scene->pair_count ==> \initialized(&scene->pairs[j])); */
    /*@ assert index_layout: scene_layout((nc_scene*)scene,geometry); */
    /*@ assert index_apart: scene_apart((nc_scene*)scene,kinematics,pair_index); */
    status = check_placed_scene(m, scene, q, kinematics, geometry, pair_index);
    return status;
}

int nc_place_shape(const nc_model *m, const nc_shape *s, const double q[NC_IK_MAX_DOF],
                   const nc_ik_workspace *w, nc_pose *out, double allowance[2]) {
    return place_scene_shape(m, s, q, w, out, allowance) == NC_COLLISION_CLEAR;
}

int nc_pair_projection(const nc_shape *a, const nc_pose *ta, const double ea[2], const nc_shape *b,
                       const nc_pose *tb, const double eb[2], const double d[3], double *sum,
                       double *radius) {
    const double opposite[3] = {-d[0], -d[1], -d[2]};
    local_projection first = {.upper = 0.0, .radius = 0.0}, second = {.upper = 0.0, .radius = 0.0};
    if (!shape_projection_upper(a, ta, d, ea[0], ea[1], &first) ||
        !shape_projection_upper(b, tb, opposite, eb[0], eb[1], &second))
        return 0;
    *sum = sum_anchor_projections(first.upper, second.upper);
    *radius = second.radius;
    return 1;
}

double nc_signed_upper_add(double a, double b) {
    return projection_add_upper(a, b);
}

nc_path_status nc_path_check(const nc_model *m, const nc_scene *scene,
                             const double start[NC_IK_MAX_DOF], const double goal[NC_IK_MAX_DOF],
                             const double max_step[NC_IK_MAX_DOF], uint32_t budget,
                             nc_ik_workspace *kinematics, nc_collision_workspace *geometry,
                             nc_path_result *out) {
    double q[NC_IK_MAX_DOF];
    uint32_t i;
    if (!out)
        return NC_PATH_INVALID;
    *out = (nc_path_result){.failing_sample = UINT32_MAX,
                            .failing_pair = UINT32_MAX,
                            .collision = NC_COLLISION_INDETERMINATE};
    if (!kinematics || !geometry || !max_step || !nc_model_valid(m) ||
        !nc_configuration_valid(m, start) || !nc_configuration_valid(m, goal) || budget == 0 ||
        budget > NC_PATH_MAX_STEPS)
        return NC_PATH_INVALID;
    for (i = 0; i < m->count; i++)
        if (!isfinite(max_step[i]) || max_step[i] <= 0.0)
            return NC_PATH_INVALID;
    out->steps = nc_path_steps(m->count, start, goal, max_step, budget);
    if (out->steps == 0)
        return NC_PATH_BUDGET;
    for (i = 0; i <= out->steps; i++) {
        nc_path_interpolate(m->count, start, goal, i, out->steps, q);
        out->collision = nc_scene_check(m, scene, q, kinematics, geometry, &out->failing_pair);
        out->checked = i + 1u;
        if (out->collision != NC_COLLISION_CLEAR) {
            out->failing_sample = i;
            if (out->collision == NC_COLLISION_HIT)
                return NC_PATH_BLOCKED;
            if (out->collision == NC_COLLISION_INVALID)
                return NC_PATH_INVALID;
            return NC_PATH_INDETERMINATE;
        }
    }
    /* A finite set of clear configurations is not a continuous-path certificate.
   */
    return scene->pair_count == 0 ? NC_PATH_CLEAR : NC_PATH_INDETERMINATE;
}
