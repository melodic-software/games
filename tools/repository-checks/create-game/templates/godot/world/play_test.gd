extends SceneTree

const PlayRules := preload("res://world/play_rules.gd")


func _init() -> void:
	var first := _play_for(7, 2000)
	var again := _play_for(7, 2000)
	var other := _play_for(8, 2000)
	var failures: Array[String] = []
	if first.reached == 0:
		failures.append("Reaching the light must count.")
	if first.ring != again.ring or first.light != again.light or first.reached != again.reached:
		failures.append("The same seed must give the same run.")
	if first.light == other.light:
		failures.append("Another seed must give another run.")
	for failure in failures:
		printerr(failure)
	if failures.is_empty():
		print("3 checks passed")
	quit(failures.size())


func _play_for(run_seed: int, ticks: int) -> PlayRules:
	var play := PlayRules.new(run_seed)
	for tick in ticks:
		play.advance((play.light - play.ring).sign())
	return play
