# Status (2026-12-26)

**Phase 3, core prototype gate. Waiting for the humans to play. Do not start Phase 4 without their approval.**

Works and verified by tests: propagation, occlusion, diffraction, echo timing, openings, microphone analysis, keyboard
fallback, collision, WebGPU and WebGL2 rendering, refused and missing microphone. See `TESTING.md`.

Not yet judged by a person: how it feels, how it sounds, real microphone behaviour, headphones versus speakers.

Known limits
- Calibration measures room noise and speaker leak only; the quiet/loud/hum/whistle/clap steps come with Phase 4.
- Losing the microphone mid-game shows a message, but reconnecting needs a reload.
- No pause, settings, gamepad or saving yet, by design of the gate.
- An echo's return leg is computed to where the player was when they called, not where they have since swum.

Next step: collect answers to the five questions below. If not clearly positive, improve propagation, visuals, audio
and latency, then ask again. If positive, begin Phase 4 slice 1 (movement and camera feel).

1. Did your first sound make you want to make another?
2. Did it feel like sound moving through a space, or like a radar ring?
3. Could you find the hidden passage by sound?
4. Did low and high sounds feel different in a useful way?
5. Was there lag, false triggering or missed sound?
