extends RefCounted

const TICKS_PER_SECOND := 60
const FIELD := Vector2(800, 600)
const REACH := 34.0
const SPEED := 320.0 / TICKS_PER_SECOND

var ring := FIELD / 2
var light := Vector2.ZERO
var reached := 0
var _chance := RandomNumberGenerator.new()


func _init(run_seed: int) -> void:
	_chance.seed = run_seed
	_place_light()


func advance(steering: Vector2) -> void:
	ring = (ring + steering * SPEED).clamp(Vector2.ZERO, FIELD)
	if ring.distance_squared_to(light) < REACH * REACH:
		reached += 1
		_place_light()


func _place_light() -> void:
	light = Vector2(
		_chance.randf_range(REACH, FIELD.x - REACH), _chance.randf_range(REACH, FIELD.y - REACH)
	)
