typedef struct {
    double q[4];
    int s;
} R;

/*@ predicate init_r{L}(R *r) = \initialized(r->q+(0..3)) && \initialized(&r->s);
    predicate prefix{A,B}(R *r, integer n) =
      \forall integer k; 0 <= k < n ==> (init_r{A}(r+k) ==> init_r{B}(r+k));
*/

/*@ requires \valid(r+(0..3));
    assigns r[0..3];
    ensures diag: \forall integer i; 0 <= i < 4 ==> \initialized(&r[i].q[i]) && \initialized(&r[i].s);
*/
void touch(R *r);

/*@ requires \valid(r+(0..3));
    assigns r[0..3];
    ensures full: \forall integer i; 0 <= i < 4 ==> init_r(r+i);
*/
void fill(R *r);

/* False: after touch only the diagonal q cells are known initialized. */
/*@ requires \valid(r+(0..3));
    requires \forall integer k; 0 <= k < 4 ==> init_r(r+k);
*/
void f(R *r, int n) {
    touch(r);
    /*@ assert goal_false: 0 <= n <= 4 ==> prefix{Pre,Here}(r,n); */
}

/* True, same strategy shape (the unfold runs below an introduced variable). */
/*@ requires \valid(r+(0..3));
    requires \forall integer k; 0 <= k < 4 ==> init_r(r+k);
*/
void g(R *r, int n) {
    fill(r);
    /*@ assert goal_true: 0 <= n <= 4 ==> prefix{Pre,Here}(r,n); */
}

/* True, unfold at the root: no introduced variable is involved. */
/*@ requires \valid(r);
    requires \initialized(r->q+(0..3)) && \initialized(&r->s);
*/
void h(R *r) {
    /*@ assert goal_root: init_r(r); */
}
