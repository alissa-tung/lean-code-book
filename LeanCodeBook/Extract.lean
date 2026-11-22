import Lean
import SubVerso.Highlighting

open Lean Elab SubVerso.Highlighting
open SubVerso.Compat.Frontend (FrontendItem)

namespace LeanCodeBook

private abbrev Bounds := Nat × Nat

private def bounds? (stx : Syntax) : Option Bounds := do
  let r <- stx.getRange? true
  return (r.start.byteIdx, r.stop.byteIdx)

private def termInfoRanges (cmd : FrontendItem) : Std.HashSet Bounds := Id.run do
  let mut result := {}
  for tree in cmd.info do
    let entries := tree.collectNodesBottomUp fun _ info _ acc =>
      match info with
      | .ofTermInfo i => (bounds? i.stx).toList ++ acc
      | _ => acc
    result := result.insertMany entries
  return result

private def compoundTermKind (kind : SyntaxNodeKind) : Bool :=
  ![nullKind, `num, `str, `char, `scientific, interpolatedStrKind,
    ``Parser.Term.dotIdent, ``Parser.Term.proj, ``Parser.Term.anonymousCtor,
    ``Parser.Term.type, ``Parser.Term.sort, ``Parser.Term.prop].contains kind

private partial def collectRanges (stx : Syntax) (infos : Std.HashSet Bounds)
    (ranges : Std.HashSet Bounds := {}) : Std.HashSet Bounds := Id.run do
  let .node _ kind children := stx | return ranges
  if kind == `choice then
    return children[0]?.map (collectRanges · infos ranges) |>.getD ranges
  let mut ranges := ranges
  if compoundTermKind kind then
    if let some r := bounds? stx then
      if infos.contains r then ranges := ranges.insert r
  return children.foldl (fun rs s => collectRanges s infos rs) ranges

private def termClass := `LeanCodeBook.termRange

private def withRanges (cmd : FrontendItem) (input : Parser.InputContext) : FrontendItem := Id.run do
  let mut log := cmd.messages
  for (start, stop) in collectRanges cmd.commandSyntax (termInfoRanges cmd) do
    let message : Message := {
      severity := .information
      fileName := input.fileName
      pos := input.fileMap.toPosition ⟨start⟩
      endPos := some (input.fileMap.toPosition ⟨stop⟩)
      data := .trace { cls := .num (.num termClass start) stop } "" #[]
    }
    log := log.add message
  return { cmd with messages := log }

private def range? : Highlighted.MessageContents Highlighted -> Option Bounds
  | .append #[.text "", .trace (.num (.num cls start) stop) _ #[] _] =>
    if cls == termClass then some (start, stop) else none
  | _ => none

private partial def exportCode (hl : Highlighted) : Json := Id.run do
  match hl with
  | .span messages body =>
    let mut real := #[]
    let mut range := none
    for m in messages do
      if let some r := range? m.2 then range := some r
      else real := real.push m
    let mut code := exportCode body
    if let some (a, b) := range then
      code := Json.mkObj [("termRange", Json.mkObj [
        ("startPos", toJson a), ("endPos", toJson b), ("content", code)])]
    if !real.isEmpty then
      code := Json.mkObj [("span", Json.mkObj [("info", toJson real), ("content", code)])]
    return code
  | .seq children =>
    return Json.mkObj [("seq", Json.mkObj [("highlights", .arr (children.map exportCode))])]
  | .tactics info a b body =>
    return Json.mkObj [("tactics", Json.mkObj [
      ("info", toJson info), ("startPos", toJson a), ("endPos", toJson b), ("content", exportCode body)])]
  | _ => return toJson hl

private partial def validateMarkers (atStart : Bool) : Highlighted -> Except String Bool
  | .seq children => children.foldlM validateMarkers atStart
  | .tactics _ _ _ body | .span _ body => validateMarkers atStart body
  | .point .. | .token ⟨.commentDelim, "--"⟩ => pure atStart
  | .token ⟨.lineComment, body⟩ => do
    if atStart then
      let marker := (body.dropWhile (· == '-')).trimAscii
      if marker == "ANCHOR:" || marker == "ANCHOR_END:" then throw "Expected an anchor name"
      else if (marker.dropWhile (fun c => c == '^' || c == ' ')).startsWith "PROOF_STATE:" then
        discard <| proofState? ("--" ++ body)
    return false
  | .text s | .unparsed s =>
    pure <| s.foldl (fun atStart c => c == '\n' || (atStart && c.isWhitespace)) atStart
  | .token _ => pure false

private def checkMessages (messages : MessageLog) : IO Unit := do
  for msg in messages.toList do
    if msg.severity == .error then throw <| IO.userError (← msg.toString)

private def moduleSetup (path : System.FilePath) : IO ModuleSetup := do
  let lake := (← findSysroot) / "bin" / "lake"
  let output <- IO.Process.run { cmd := lake.toString, args := #["-q", "setup-file", path.toString] }
  IO.ofExcept (Json.parse output >>= fromJson?)

private partial def highlightCommands (header : HeaderSyntax) (input : Parser.InputContext)
    (initial : Language.Lean.CommandParsedSnapshot) : IO (Array Highlighted) := do
  let mut snap := initial
  let mut items := #[]
  repeat
    let tree := Language.toSnapshotTree { snap with nextCmdSnap? := none }
    let messages := tree.getAll.foldl (fun acc s => acc ++ s.diagnostics.msgLog) {}
    checkMessages messages
    let info := snap.elabSnap.infoTreeSnap.get.infoTree?.toArray.toPArray'
    items := items.push (withRanges { commandSyntax := snap.stx, info, messages } input)
    let some next := snap.nextCmdSnap? | break
    snap := next.get
  let result := (SubVerso.Compat.Frontend.FrontendResult.mk header items).updateLeading input.fileMap.source
  let action := Frontend.runCommandElabM <| Command.liftTermElabM <| highlightFrontendResult result
  let (code, _) <- (action { inputCtx := input }).run {
    parserState := snap.parserState, commandState := snap.elabSnap.resultSnap.get.cmdState,
    cmdPos := snap.parserState.pos
  }
  return code

private def extract (mod : Name) (path : System.FilePath) : IO Json := do
  let setup <- moduleSetup path
  setup.dynlibs.forM Lean.loadDynlib
  let input := Parser.mkInputContext (← IO.FS.readFile path) path.toString
  let (header, parserState, msgs) <- Parser.parseHeader input
  let opts := Elab.async.setIfNotSet setup.options.toOptions true
  let opts := pp.tagAppFns.setIfNotSet opts true
  let (env, msgs) <- processHeaderCore (HeaderSyntax.startPos header) (setup.imports?.getD (HeaderSyntax.imports header))
    (setup.isModule || HeaderSyntax.isModule header) (Elab.inServer.set opts true) msgs input
    (mainModule := mod) (package? := setup.package?) (plugins := setup.plugins) (arts := setup.importArts)
  checkMessages msgs
  let first <- Language.Lean.processCommands input parserState (Command.mkState env msgs opts)
  let code <- highlightCommands header input first.get
  let document := code.foldl (· ++ ·) Highlighted.empty
  discard <| IO.ofExcept (validateMarkers true document)
  let anchors <- IO.ofExcept document.anchored
  let entries (data : SubVerso.Compat.HashMap String Highlighted) :=
    Json.mkObj (data.toArray.toList.map fun (key, value) => (key, exportCode value))
  return Json.mkObj [
    ("module", toJson mod.toString),
    ("anchors", entries anchors.anchors),
    ("proofStates", entries anchors.proofStates)]

unsafe def run (args : List String) : IO Unit := do
  let [moduleName, fileName] := args | throw <| IO.userError "Usage: lean-code-extract MODULE OUTPUT.json"
  initSearchPath (← findSysroot)
  enableInitializersExecution
  let mod := moduleName.toName
  let paths <- SubVerso.Compat.initSrcSearchPath
  let some file <- (paths ++ [("." : System.FilePath)] : SearchPath).findModuleWithExt "lean" mod
    | throw <| IO.userError s!"No Lean source for {mod}"
  let output <- extract mod file
  let target : System.FilePath := fileName
  if let some dir := target.parent then IO.FS.createDirAll dir
  IO.FS.writeFile target (output.compress ++ "\n")

end LeanCodeBook

unsafe def main (args : List String) : IO UInt32 := do
  try
    LeanCodeBook.run args
    return 0
  catch error =>
    IO.eprintln error
    return 1
