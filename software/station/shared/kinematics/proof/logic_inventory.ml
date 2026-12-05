(* Inspect the parsed ACSL AST, including expanded annotations and included
   headers. This module neither changes the AST nor emits proof statuses. *)
open Frama_c_kernel
open Cil_types

let declarations = ref []
let admitted = ref []

let entry name kind location =
  let source = fst location in
  `Assoc [
    "name", `String name;
    "kind", `String kind;
    "file", `String (Filepath.to_string_abs source.Filepath.pos_path);
    "line", `Int source.Filepath.pos_lnum
  ]

let rec inspect_global = function
  | Dlemma (name, _, _, predicate, _, location) ->
    declarations := entry name
      (Cil_printer.string_of_lemma predicate.tp_kind) location :: !declarations
  | Daxiomatic (_, annotations, _, _) | Dmodule (_, annotations, _, _, _) ->
    List.iter inspect_global annotations
  | _ -> ()

let inspect_predicate name predicate =
  if predicate.tp_kind = Admit then
    admitted := entry name "admit" predicate.tp_statement.pred_loc :: !admitted

class inspect_code = object
  inherit Visitor.frama_c_inplace
  method! vcode_annot annotation =
    (match annotation.annot_content with
     | AAssert (_, predicate) -> inspect_predicate "assert" predicate
     | AInvariant (_, _, predicate) -> inspect_predicate "invariant" predicate
     | _ -> ());
    Cil.DoChildren
  method! vbehavior behavior =
    List.iter (fun p -> inspect_predicate "requires" p.ip_content) behavior.b_requires;
    List.iter (fun p -> inspect_predicate "assumes" p.ip_content) behavior.b_assumes;
    List.iter (fun (_, p) -> inspect_predicate "ensures" p.ip_content) behavior.b_post_cond;
    Cil.DoChildren
end

let run () =
  Ast.compute ();
  Annotations.iter_global (fun _ annotation -> inspect_global annotation);
  Visitor.visitFramacFileSameGlobals (new inspect_code) (Ast.get ());
  Yojson.Basic.to_file (Sys.getenv "NC_LOGIC_INVENTORY")
    (`Assoc ["declarations", `List !declarations; "admitted", `List !admitted])

let () = Boot.Main.extend run
