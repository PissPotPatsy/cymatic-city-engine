# Imports Cymatic City glTF exports with Godot's own glTF importer and reports what it built.
# Godot 4.3 or later, no project needed (run on 4.6.2):
#
#   node bin/cymatic.mjs generate -f 432 --infra --out city.glb
#   node bin/cymatic.mjs generate -f 432 --instanced --out city-instanced.glb
#   godot --headless --script scripts/godot/check_import.gd -- city.glb city-instanced.glb
#
# Exits 0 when every file imports with meshes and a sensible size, 1 otherwise. Paste the output into
# CHANGELOG (Phase 6, "Godot import").
extends SceneTree

func _init() -> void:
	var paths := OS.get_cmdline_user_args()
	if paths.is_empty():
		printerr("usage: godot --headless --script check_import.gd -- city.glb [more.glb ...]")
		quit(2)
		return
	print("Godot %s" % Engine.get_version_info().string)
	var failed := 0
	for path in paths:
		if not check(path):
			failed += 1
	quit(1 if failed > 0 else 0)

func check(path: String) -> bool:
	var doc := GLTFDocument.new()
	var state := GLTFState.new()
	var err := doc.append_from_file(path, state)
	if err != OK:
		printerr("%s: import failed: %s" % [path, error_string(err)])
		return false
	var root: Node = doc.generate_scene(state)
	if root == null:
		printerr("%s: no scene generated" % path)
		return false
	var nodes := 0
	var meshes := 0
	var multimeshes := 0
	var instances := 0
	var surfaces := 0
	var lines := 0
	var box := AABB()
	var have_box := false
	# walk the tree, carrying each node's transform (the scene is not in the tree, so no global_transform)
	var stack: Array = [[root, Transform3D.IDENTITY]]
	while not stack.is_empty():
		var item: Array = stack.pop_back()
		var n: Node = item[0]
		var xf: Transform3D = item[1]
		if n is Node3D:
			xf = xf * (n as Node3D).transform
		nodes += 1
		var local := AABB()
		var has := false
		# run without a project, the editor's build starts as if in the editor and leaves the importer's own mesh nodes
		# in the scene (4.6.2: ImporterMeshInstance3D); in a project it hands over MeshInstance3D. Both are the mesh.
		var m: Mesh = null
		if n is MeshInstance3D:
			m = (n as MeshInstance3D).mesh
		elif n is ImporterMeshInstance3D and (n as ImporterMeshInstance3D).mesh != null:
			m = (n as ImporterMeshInstance3D).mesh.get_mesh()
		if m != null:
			meshes += 1
			surfaces += m.get_surface_count()
			for s in m.get_surface_count():
				var prim: int = (m as ArrayMesh).surface_get_primitive_type(s) if m is ArrayMesh else Mesh.PRIMITIVE_TRIANGLES
				if prim == Mesh.PRIMITIVE_LINES or prim == Mesh.PRIMITIVE_LINE_STRIP:
					lines += 1
			local = m.get_aabb()
			has = true
		elif n is MultiMeshInstance3D and (n as MultiMeshInstance3D).multimesh != null:
			var mm: MultiMesh = (n as MultiMeshInstance3D).multimesh
			multimeshes += 1
			instances += mm.instance_count
			local = mm.get_aabb()
			has = true
		if has:
			var world := xf * local
			box = world if not have_box else box.merge(world)
			have_box = true
		for c in n.get_children():
			stack.push_back([c, xf])
	var size := box.size
	var ok := (meshes + multimeshes) > 0 and size.x > 1.0 and size.z > 1.0 and size.x < 1.0e6 and size.z < 1.0e6
	print("%s: %s | %d nodes, %d meshes (%d surfaces, %d line surfaces), %d multimeshes with %d instances, extent %.0f x %.0f x %.0f m" % [
		path, "OK" if ok else "FAILED", nodes, meshes, surfaces, lines, multimeshes, instances, size.x, size.y, size.z])
	var used: Variant = state.json.get("extensionsUsed") # present and null when the file names none
	if used is Array and not (used as Array).is_empty():
		print("  extensions: %s" % ", ".join(PackedStringArray(used)))
		if "EXT_mesh_gpu_instancing" in used and multimeshes == 0:
			print("  note: this Godot does not read EXT_mesh_gpu_instancing: one unit mesh a group shows, not its copies")
	root.free()
	return ok
