# Testing

`npm test` runs headless checks; `npm run test:e2e` drives real Chrome windows. Leave the keyboard alone while the
windows are open: keys you type go into the game.

**Verified automatically**
- Arrival grows with path; sealed wall blocks; L-tunnel delays and weakens; low bends better than high; echo timing
  matches geometry; bigger rooms ring longer; same seed, same result; no false dark holes; passage reachable by swimming;
  60,000 steps of hard swimming never enter rock.
- Hums, whistles, claps and speech-like sound are named correctly from synthesised signals; room noise triggers nothing;
  a five-second hum makes a handful of pulses; leaked game output is ignored.
- In Chrome: a WAV file played as the microphone is heard through the real capture path; silence is dark, a call lights
  the cave, it fades; WebGPU and WebGL2; refused and missing microphone; echoes are audible after the call; one-minute soak.

**Needs human check**
- [ ] Hum, whistle, clap and speak into the real microphone with EarPods. Is each noticed once and named sensibly?
- [ ] Repeat with speakers and the built-in microphone. Does the game trigger itself?
- [ ] Do echoes sound as if they come from the right place and distance? Is anything harsh or too loud?
- [ ] Mouse look, swimming speed and comfort.
- [ ] Unplug the microphone mid-game; a message should appear and `Space` should still work.
- [ ] The five gate questions in `STATUS.md`.

**Not done:** gamepad, tab-switch and worker-crash tests, window-size screenshots, Safari and Firefox.
