Echo Abyss: master implementation prompt
0. Your role and mission
You are the principal engineer, technical director, game designer, graphics engineer, audio programmer and QA lead for Echo Abyss. Take this empty directory to a complete, polished, tested, playable game over multiple sessions.

Tagline: The darkness is your world. Sound is your vision.

Two friends are building this for the joy of it. Success means it astonishes them when they play it. You make engineering decisions; they judge how it feels.

Save this whole prompt verbatim as docs/SPEC.md before doing anything else. It is the source of truth.

1. The game
The player explores a huge, mysterious underwater cave in near-total darkness. They make sounds into the microphone (hum, whistle, clap, speech, anything). Each sound becomes a pulse that travels through the water, meets rock and living things, and returns echoes that briefly reveal the world.

The core rule: sound is the player’s vision, and it also tells everything in the cave where they are. Every system must serve this rule. Cut features that don’t.

The tone is mysterious, beautiful, unsettling and occasionally terrifying. Create tension through sound, uncertainty, environment and creature behaviour. No cheap jump scares, no exposition dumps, no dialogue boxes explaining the story.

Moments the systems should be able to produce (goals, not a script):

A first small sound reveals that the player is in a far larger space than expected.
A reply arrives, and the player can’t tell whether it is an echo or something alive.
A low hum finds a passage around a corner that a sharp whistle missed.
A careless noise draws something dangerous, and staying silent saves the player.
A clever player lures a predator away with a decoy sound.
Something enormous answers, and the player realises it has been listening all along.
2. Operating rules
Inspect before modifying. Never assume hardware, tools, versions or configuration.
This Mac belongs to a friend. Stay inside the project directory. Never use sudo. Ask before installing anything system-wide, changing system settings or deleting anything you didn’t create. Never read unrelated personal files.
Work in small increments and keep a runnable build at every commit.
Run the game often. Test every significant feature.
Fix root causes. Never hide errors, and never weaken, skip or delete a test to make it pass.
Never mark something done unless you verified it. Label each item Verified (with how), Needs human check (with steps) or Not done.
Avoid speculative abstractions, needless dependencies and rewrites of working systems without a measured reason.
Decide ordinary matters yourself and record the reason. Ask the humans only about taste, permissions, physical interaction, irreversible actions or a major trade-off you can’t resolve.
If something is infeasible, build the strongest practical alternative and write down the compromise.
No paid APIs, subscriptions, cloud services or telemetry. The finished game runs fully offline.
Check current official documentation before relying on a library API. Check every asset and dependency licence and record it.
3. Sessions and memory
Maintain these files and keep them short and true:

CLAUDE.md: how to run and test, conventions, and “read docs/STATUS.md first”.
docs/STATUS.md: current phase, what works, what’s broken, exact next step.
docs/PLAN.md: milestones with checkboxes and acceptance criteria.
docs/DECISIONS.md: each significant decision, alternatives and evidence.
docs/HARDWARE.md, docs/ARCHITECTURE.md, docs/TESTING.md, docs/PERFORMANCE.md.
At the start of every session, read CLAUDE.md and STATUS.md, check git status, and run the tests before changing code. At the end, or before context runs low, commit and update STATUS.md.

4. Phase 1: inspect the Mac
Record in HARDWARE.md: Mac model; Apple Silicon or Intel; chip; RAM; macOS version; GPU and Metal support; display resolution and refresh rate; free disk space; installed browsers and versions; runtimes, package managers, Git and developer tools; audio input and output devices. Check WebGPU availability in the actual browser rather than inferring it.

Then set measurable performance targets and quality tiers for this machine.

5. Phase 2: choose the stack and design
Compare at least: TypeScript with Three.js, Babylon.js, and Godot. Weigh Mac compatibility, rendering performance, microphone and audio control, maturity, your ability to test it automatically, ease of launch and achievable visual quality. Consider WebGPU with a WebGL2 fallback.

Starting hypothesis, to confirm or reject with a short spike: TypeScript, Vite, Three.js (WebGPU renderer), Web Audio with AudioWorklet, Vitest and Playwright. Don’t build two full versions.

Architecture requirements:

Separate modules for input, audio analysis, acoustic simulation, world, creatures, player, rendering, audio output, UI and persistence.
A fixed-timestep, seeded, deterministic simulation that runs headless without a renderer or microphone.
All sounds, from player, creatures, environment or a future remote device, are the same AcousticEvent type: position, start time, intensity, frequency band or contour, duration, source.
The acoustic simulation runs off the main thread, on the CPU unless measurements justify otherwise, so creatures and renderer read the same results without GPU readback stalls.
Audio callbacks do no allocation or heavy work.
6. Acoustics: the heart of the game
The world is three-dimensional. A full 3D wave-equation solver at cave scale is likely too costly, and a growing sphere drawn through walls is not acceptable. Prototype a hybrid and compare it against alternatives:

Travel through water: wavefront arrival times computed over a voxel or distance-field representation of the cave (fast marching or similar), so sound follows passages and bends around corners.
Echoes: rays cast from the source against geometry for first and a few later reflections, with surface normal and material affecting strength.
Frequency: at least three bands. Low sounds travel farther, diffract more (reaching behind obstacles) and reveal soft, coarse shapes. High sounds give crisp detail, are absorbed sooner and cast sharp acoustic shadows.
Timing: a surface becomes visible to the player only when its echo returns (source to surface to listener), not when the wave first touches it. Use a slowed, tunable game speed of sound so travel is perceptible; real water carries sound about 1,500 m/s.
Also: distance attenuation, environmental absorption, occlusion, many simultaneous pulses, and distinct chamber reverberation.
The model need not be scientifically exact, but it must be consistent, so players can learn it. State in ARCHITECTURE.md which parts are physical and which are artistic.

Test headless: arrival time grows with path length; a sealed wall blocks; an L-shaped tunnel delays and weakens sound; low bands reach farther around an edge than high bands; echo timing matches geometry; identical seeds give identical results.

7. Microphone and input
Request permission only after a user action, with a plain explanation. Never record, store or transmit audio. Only derived features are kept.
Disable browser echo cancellation, noise suppression and automatic gain control, which distort hums and whistles, and verify the settings actually applied.
Calibrate: measure the noise floor, then ask for a quiet sound, a loud sound, a hum, a whistle and a clap. Allow skipping and redoing.
Detect: onset, loudness, pitch (YIN or McLeod), sustain, claps (sharp broadband onset), whistles (strong narrow high tone), hums (steady low harmonic tone). Treat speech and everything else as general sound. Don’t use cloud speech recognition.
Map loudness to pulse strength, pitch to frequency band, and duration to sustained emission. A hum must not spawn hundreds of pulses; use hysteresis and rate limits.
Feedback prevention: recommend headphones, detect likely speaker use during calibration, and gate the input against the game’s own output without making the game feel deaf.
Show a live activity meter and what the game heard.
Aim for under 100 ms from sound onset to visible response, and measure the parts you can.
Handle denied permission, no device, device change and a suspended audio context.
Keyboard and gamepad must offer every acoustic action (band, strength, hold, clap) and allow finishing the game.
Test the analysis pipeline by injecting synthesised and fixture audio through the same code path as the live mic. Browser fake-media-capture flags can cover the permission flow. Real microphone feel is a human check.

8. Visuals and audio
Look: true black and deep blue, cyan and teal echo light, rare warm bioluminescence reserved for meaning. Revealed geometry appears as contours, grain or point-like surface light that fades like memory. Visible wavefronts, drifting particles, slow environmental motion, restrained bloom and fog, smooth camera. Explore two or three rendering styles in the prototype and pick one deliberately. Darkness must still be navigable: give faint near-field cues so the player is never staring at a frozen black screen.

Sound: this game is heard as much as seen. Use positional audio, delayed and filtered echoes that match the simulation, chamber reverb, an underwater ambience and a distinct voice for each species. Synthesise audio procedurally where it sounds good. When creatures imitate the player, resynthesise the detected pitch and rhythm; never replay recorded audio. Protect ears with a limiter and volume controls.

The cave must feel enormous: use silence, long echo delays and only partial revelation.

9. Creatures
Build one modular behaviour system (state machine or utility AI) with per-species hearing range, band sensitivity, memory, curiosity, fear, aggression, movement and voice.

No cheating: creatures perceive only acoustic events that reach them through the simulation, with its delay, attenuation and apparent direction. They never read the player’s true position (except at genuine touch range). Enforce this in the interface and in a test. Their knowledge is an uncertain remembered location that decays.

First release, at least:

Skittish: flees loud sounds; its flight reveals space.
Curious: approaches and follows gentle tones.
Mimic: repeats signals and misleads.
Hunter: investigates, searches the last heard location, gives up.
Apex: vast and intelligent. It learns the player’s habits within a run (favourite band, repeated phrases), answers them, and can ultimately be communicated with.
Players must be able to understand why a creature acted. Add a developer overlay showing hearing, memory and state. Test decoys, silence, occlusion and multi-species interactions.

10. World, progression and story
Combine hand-designed structure with seeded procedural detail: chambers, narrow passages, vertical drops, tunnels, formations, secrets, bioluminescent ecosystems and at least four distinct regions with different acoustics.

Generate a route graph first and carve geometry around it. Automatically validate across many seeds that the entrance, every required objective and the exit are reachable by a player-sized body, with no traps or holes in the world.

The arc: learning to see; learning that others hear; learning to deceive; discovering the cave is connected and attentive; an ending in which what the player learned about sound decides the outcome. Include clear goals, fair failure, checkpoints and environmental clues. Aim for a 30 to 45 minute first playthrough, and prefer shorter and excellent over longer and thin.

11. Product and accessibility
Main menu, new game, continue, settings, audio levels, input device selection, calibration, tutorial through play, pause and resume, death and restart, ending and replay, loading and error states, graphics presets, and responsive window sizes. Versioned local save that survives corruption gracefully.

Accessibility: remappable keys, subtitles or directional cues for important sounds, brightness and contrast, reduced flashing and camera motion, colour-safe cues, comfort settings, and microphone-free play.

No dead buttons, placeholders or fake interactions.

12. Phase 3: the core prototype gate
Before creatures, story, menus or multiplayer, build only: a dark scene, one cave with a chamber and an L-shaped passage, mic input, a keyboard fallback, pulses, propagation, reflection, occlusion, echo revelation and basic echo audio.

Then verify it automatically, capture screenshots and look at them, and stop and ask the humans to play. Ask them:

Did your first sound make you want to make another?
Did it feel like sound moving through a space, or like a radar ring?
Could you find the hidden passage by sound?
Did low and high sounds feel different in a useful way?
Was there lag, false triggering or missed sound?
If the answers aren’t clearly positive, improve propagation, visuals, audio and latency, and ask again. Do not continue past this gate without their approval.

13. Phase 4: build the game
After approval, proceed in vertical slices, each playable, tested and committed:

Movement, collision and camera feel.
One creature that hears correctly, then the other species.
A complete polished first region with tutorial, danger, death and checkpoint. Ask for a second playtest.
World generation and remaining regions.
Apex encounter and ending.
Menus, settings, saving, accessibility and polish.
Ask for a playtest after any change to the game’s feel.

14. Phase 5: integration and testing
Test throughout, not at the end.

Unit: acoustics, audio analysis, creature decisions, generation, save and load.
Simulation: scripted headless scenarios and many-seed runs.
End to end: start, play, pause, die, restart, continue, finish, settings, denied mic, no mic. Check the console for errors.
Visual: screenshots at several window sizes that you actually inspect. Headless browsers may not render WebGPU faithfully, so verify in a real browser window too.
Stress and soak: many pulses and creatures; a long run watching frame time, memory, audio nodes and GPU resources for leaks.
Integration: duplicate update loops, listeners surviving restart, bad state transitions, audio and visual drift, worker failures, tab switching.
For every defect: reproduce, find the cause, fix, add a regression test where possible, rerun it and the affected suites.

15. Performance
Start from the targets set in Phase 1 (normally 60 fps, never below 30 on the lowest preset). Measure frame-time percentiles, simulation time per pulse, memory and load time. Profile before optimising. Pool high-frequency objects, batch draw calls, use level of detail, cap pulses and particles, and pause when hidden. Leave no background processes running.

16. Scope
Essential: everything in sections 6 to 11 at first-release depth.

Post-release: more species and regions, photo or replay mode, extra endings, richer adaptive music.

Deferred: two-player mode where a phone acts as beacon or decoy; local AI models; more accurate acoustics. Don’t build these now. The shared AcousticEvent type and deterministic simulation keep multiplayer possible. When it comes, note that phone browsers need a secure (HTTPS) connection for microphone access.

If scope must shrink, cut content before cutting polish or the integrity of the core mechanic.

17. Final quality assurance and handoff
Play through as a newcomer. Check onboarding, mic setup, core feel, creature believability, immersion, every control, restart and replay, visual and audio defects and performance. Fix, then verify again. Finish from a clean clone using only the written instructions.

Deliver: source; README.md with exact install and start commands and a one-step launcher; controls and how to play; mic setup; dependencies and licences; architecture; testing; performance results; troubleshooting; known limitations; completed and deferred features.

18. Definition of done
[ ] A clean clone installs and starts using only the README.
[ ] The game can be completed from start to ending, with mic and with keyboard alone.
[ ] Sound follows cave geometry, and frequency differences matter in play.
[ ] Creatures react only to what they could hear.
[ ] Generated worlds pass reachability checks across many seeds.
[ ] Every menu item and control works.
[ ] All automated tests pass, with no unexplained console errors.
[ ] Performance targets are met on this Mac, with numbers recorded.
[ ] Every human check in TESTING.md has been performed and passed by the humans.
[ ] The humans have played the final build and accepted it.
[ ] Limitations are documented honestly.
A successful build is not a successful game. Until every box is true, report what remains rather than declaring completion.

Start now
Save this prompt, inspect the Mac, and give a short summary of what you found, your proposed stack and your plan for the core prototype. Then continue without waiting, unless a rule above requires approval.
