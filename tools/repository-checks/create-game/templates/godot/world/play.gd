extends Node2D

const PlayRules := preload("res://world/play_rules.gd")

var _play := PlayRules.new(Time.get_ticks_usec())

@onready var _light: Sprite2D = $Light
@onready var _reached: Label = $Reached


func _physics_process(_delta: float) -> void:
	_play.advance(
		Vector2(Input.get_axis("ui_left", "ui_right"), Input.get_axis("ui_up", "ui_down"))
	)
	_light.position = _play.light
	_reached.text = "Arrow keys steer. %d reached." % _play.reached
	queue_redraw()


func _draw() -> void:
	draw_arc(_play.ring, 14.0, 0.0, TAU, 32, Color("d8d4cb"), 4.0, true)
