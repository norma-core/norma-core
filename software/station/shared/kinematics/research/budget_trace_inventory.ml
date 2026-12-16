(* Read-only inspection of parsed inductive definitions. This module does not
   modify the AST, generate assumptions, or emit proof statuses. *)
open Frama_c_kernel
open Cil_types

let declarations = ref []

let rec strip_forall count predicate =
  match predicate.pred_content with
  | Pforall (variables, body) -> strip_forall (count + List.length variables) body
  | _ -> count, predicate

let rec conjunction predicate =
  match predicate.pred_content with
  | Pand (left, right) -> conjunction left @ conjunction right
  | _ -> [predicate]

let rec applications predicate =
  match predicate.pred_content with
  | Papp (info, _, _) -> [info.l_var_info.lv_name]
  | Pand (left, right) | Por (left, right) | Pxor (left, right)
  | Pimplies (left, right) | Piff (left, right) ->
      applications left @ applications right
  | Pnot p | Pforall (_, p) | Pexists (_, p) | Pat (p, _) | Plet (_, p) ->
      applications p
  | Pif (_, left, right) -> applications left @ applications right
  | _ -> []

let case_entry owner (name, labels, parameters, predicate) =
  let bound_count, body = strip_forall 0 predicate in
  let premise, conclusion = match body.pred_content with
    | Pimplies (premise, conclusion) -> Some premise, conclusion
    | _ -> None, body
  in
  let premise_conjuncts = match premise with
    | Some p -> conjunction p
    | None -> []
  in
  let direct_self p = match p.pred_content with
    | Papp (info, _, _) -> info.l_var_info.lv_name = owner
    | _ -> false
  in
  let self_count p = List.length (List.filter ((=) owner) (applications p)) in
  let total_self = List.fold_left (fun n p -> n + self_count p) 0 premise_conjuncts in
  let direct_count = List.length (List.filter direct_self premise_conjuncts) in
  let pretty p = Format.asprintf "%a" Printer.pp_predicate p in
  `Assoc [
    "name", `String name;
    "labels", `Int (List.length labels);
    "type_parameters", `Int (List.length parameters);
    "bound_variables", `Int bound_count;
    "self_premises", `Int total_self;
    "direct_self_premises", `Int direct_count;
    "conclusion_is_self_application", `Bool (direct_self conclusion);
    "premise_conjuncts", `List (List.map (fun p -> `String (pretty p)) premise_conjuncts);
    "conclusion", `String (pretty conclusion);
    "body", `String (pretty predicate)
  ]

let rec inspect = function
  | Dfun_or_pred (info, location) ->
      (match info.l_body with
       | LBinductive cases ->
           let name = info.l_var_info.lv_name in
           let source = fst location in
           declarations := `Assoc [
             "name", `String name;
             "file", `String (Filepath.to_string_abs source.Filepath.pos_path);
             "line", `Int source.Filepath.pos_lnum;
             "cases", `List (List.map (case_entry name) cases)
           ] :: !declarations
       | _ -> ())
  | Daxiomatic (_, annotations, _, _) | Dmodule (_, annotations, _, _, _) ->
      List.iter inspect annotations
  | _ -> ()

let run () =
  Ast.compute ();
  Annotations.iter_global (fun _ annotation -> inspect annotation);
  Yojson.Basic.to_file (Sys.getenv "NC_INDUCTIVE_INVENTORY")
    (`Assoc ["declarations", `List !declarations])

let () = Boot.Main.extend run
