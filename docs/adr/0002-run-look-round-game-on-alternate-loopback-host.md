# Run live look-round game previews on the alternate loopback hostname

A game compiling shaders blocks the main thread of every page in its browser process, freezing the review page beside it. Serving the game on the other loopback hostname (`localhost` versus `127.0.0.1`) isolates it in its own process and keeps it preloaded in a nearly transparent frame (since Chrome gives `display: none` or fully transparent frames zero or one frame a second). The trade-off is cross-origin `postMessage` communication, requiring games to allow framing and check the `look-round` origin.
