# Performance

Targets on this Mac: 60 fps (p95 under 18 ms) at the default setting; never under 30 fps on the lowest preset; a pulse
solved in under 100 ms off the main thread; sound onset to first visible response under 100 ms; load under 5 s.

Quality tiers (only High exists so far): High, pixel ratio up to 1.5 with bloom and 20,000 motes. Medium, ratio 1 and
10,000 motes. Low, ratio 0.75, WebGL2, no bloom, 5,000 motes.

Measured 2026-12-26 in Chrome 159:

| | |
| --- | --- |
| Frame time, 1280 x 800 | p50 16.7 ms, p99 17.8 ms (display-locked) |
| Frame time, 1440 x 830 on a 2x display | p50 16.7 ms, p99 17.8 ms |
| Solve one pulse, in the browser | 73 to 93 ms in the acoustics worker |
| Sound onset to pulse | 35 ms, excluding microphone hardware and driver |
| Pulse to near-field ripple | next frame, by design; not timed separately |
| Memory while calling for a minute | 6.6 to 6.7 MB JS heap on the main thread, no growth |

Not measured: microphone hardware latency, GPU memory, audio node counts, worker heaps, load time.
