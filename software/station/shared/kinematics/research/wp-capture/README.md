# Variable capture in WP proof tactics (Frama-C 32.1)

Frama-C 32.1's WP can prove a false goal when a strategy or proof script applies
certain tactics below the root of a proof tree. The Frama-C/WP replays of this
library therefore run on a patched build. This directory holds the patch and a
small reproduction.

## The defect

Each proof tree has one pool of used variable names, filled from the root goal
only. Simplifying a child goal introduces new free variables from other, local
pools. A tactic that needs a fresh variable while it is being selected takes it
from the tree's pool, which does not know those variables, so the new bound
variable can have the name of a free variable of the goal and capture it.

- Affected, seen or read in the sources: `Wp.unfold`, `Wp.instance`, and
  `Wp.split` on a quantified formula. `Wp.compound` and `Wp.modmask` draw
  variables the same way and were not tested.
- Only at tactic depth two or more: at the root the pool is complete.
- Not affected by reading the sources: `Wp.lemma`, `Wp.induction`, `Wp.rewrite`,
  `Wp.cut`, `Wp.range`, `Wp.clear`, `Wp.filter`, and `Wp.split` on a
  conjunction or disjunction.

## Reproduction

[cap.c](cap.c) has three asserts and [strat.c](strat.c) the strategies for them.
`goal_false` is false: `touch` initializes only part of each element.

```sh
frama-c cap.c strat.c -wp -wp-model Typed+float -wp-prover qed,tip -wp-cache none \
  -wp-session sess -wp-script init -wp-auto-depth 40 -wp-auto-width 200 \
  -wp-par 1 -wp-timeout 10 -wp-prop goal_false,goal_true,goal_root
```

| Build | Result |
| --- | --- |
| Frama-C 32.1 as released | 3 of 3 proved, `goal_false` included |
| With the patch | 2 of 3: `goal_false` times out, `goal_true` and `goal_root` are proved |
| With only the patch's check, without its correction | the check fires on `goal_false` and on `goal_true` |

## The patch

[frama-c-32.1-wp-pool.patch](frama-c-32.1-wp-pool.patch) applies to the Frama-C
32.1 sources with `patch -p1`. It is offered under Frama-C's licence, LGPL 2.1.

- Correction: before a tactic is selected, the free variables of the current
  goal are added to the tree's pool. This is done at the four places that
  select tactics (strategies, saved scripts, the automatic search, the tactic
  API).
- Check: every fresh variable drawn while a tactic is selected is compared with
  the goal's free variables. On a match the tactic is refused and WP prints
  `WP-CAPTURE-ASSERT: tactic ... goal ... variable ...`. No replay of this
  library has printed that line.
- `WP-CAPTURE-ASSERT (process)` is a report only. It is printed when a variable
  drawn while a tactic runs has the name of a free variable of the goal. The
  replays print it for the tactics `Instance` and `Lemma`, whose substitution
  uses a private pool seeded with both operands, so no capture follows. Treat
  the line for any other tactic as a failed replay.

Build it next to the released version and pass it to every replay script with
`--frama-c`:

```sh
opam source frama-c.32.1 --dir target/frama-c-32.1
(cd target/frama-c-32.1 && patch -p1 < "$OLDPWD"/software/station/shared/kinematics/research/wp-capture/frama-c-32.1-wp-pool.patch \
  && opam exec --switch proof -- dune build --release @install \
  && opam exec --switch proof -- dune install --prefix "$OLDPWD"/target/frama-c-wp-pool)
```

Run `target/frama-c-wp-pool/bin/frama-c` with `OCAMLPATH` starting with
`target/frama-c-wp-pool/lib`, so that the patched plug-ins are loaded and not
those of the opam switch.

The defect has not been reported to the Frama-C developers yet.
