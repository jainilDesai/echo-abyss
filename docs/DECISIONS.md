# Decisions

**Location.** The session began in a home folder, so the project was placed in `~/Documents/projects/echo-abyss`.

**Stack: TypeScript, Vite, Three.js WebGPU renderer, Web Audio.** Godot is not installed, would be a large download on
a disk with 6 GB free, and is harder to drive automatically with a scripted microphone. Babylon.js is comparable to
Three.js; Three's shader language compiles one source to both WebGPU and WebGL2, which the tests exercise. This
comparison is by judgement and documentation; only the chosen stack was built.

**Tests use installed Chrome in visible windows.** No browser download, and headless WebGPU is not representative.

**Propagation: any-angle wavefront (lazy Theta*).** Measured with `npm run bench`; reference solvers are simple and untuned.

| Method, 1 m grid | L-tunnel length (truth 36.2 m) | Time per pulse |
| --- | --- | --- |
| Any-angle | 37.1 | 15 ms |
| Fast marching, first order | 38.2 | 24 ms |
| Dijkstra, 26 neighbours | 38.2 | 16 ms |

It is the most accurate and the only one that gives the bend angle and the apparent direction of a sound, which drive
diffraction loss, audio panning and, later, what creatures perceive.

**Openings glimmer.** The player's ear and eye are in one place, so everything a sound bends around to reach is also
out of sight, and a low hum's advantage was invisible in the first screenshots. Bent echoes seem to come from the edge
they last passed, so their energy is now drawn there. In the prototype the strongest opening is the real way onward
from every spot probed, and low sound finds it far more strongly than high.

**Light is stored per surface point, not in screen or volume textures.** Each pulse gives every mesh vertex a delay
and three strengths; the shader works out brightness from time alone. A long hum is a few pulses, not hundreds.

**Rendering style: blend** of soft light (low), contours (mid) and grain (high), so a look tells you what was heard.
Pure contours read as a map, pure grain hid shape, pure soft light lost detail (`docs/screens/style-*.png`, `V` in game).

**Immediate ripple.** Within about 3 m the echo is drawn analytically on the next frame, because the full solution takes
about 85 ms in the browser. Rock farther than that is due back later than the solution arrives.
