# Architecture

```
mic ─ worklet (copy only) ─ analysis worker ─┐
keyboard ────────────────────────────────────┤→ Simulation.emit → AcousticEvent
                                             │        │
                     acoustics worker ◄──────┴────────┘
          propagation → lit points, openings, echo taps, reverb
                     │                         │
                 Renderer                  SoundOut
```

| Module | Role |
| --- | --- |
| `src/acoustics` | Event type, propagation, echoes, openings, tuning. Pure, plus its worker |
| `src/world` | Clearance grid, cave shape, mesh. Pure |
| `src/sim` | Fixed 60 Hz deterministic player state. Pure |
| `src/mic` | Capture worklet, analysis worker, `Analyzer` (pure) |
| `src/audio` | Positional echoes, reverb, ambience, limiter |
| `src/render` | Three.js scene and shaders |
| `src/main.ts` | Wires the parts together; owns the frame loop |

Creatures and persistence have no modules yet; they arrive with Phase 4.

## What is physical and what is artistic

| Physical in kind | Artistic |
| --- | --- |
| Paths through water, exact in straight runs, bending at edges | Sound travels at 30 m/s, not 1500 |
| A surface lights after source to surface to listener | Loss, absorption and reflection values are tuned by eye |
| Low bands bend and carry; high bands absorb and shadow | Distance loss is gentler than 1/r so far rock is visible |
| Echo delay, direction and band balance come from ray bounces | Colours, afterglow, contours, grain |
| Reverb time follows the chamber's mean free path | Reverb clamped to 0.6 to 7 s |

Approximations: 1 m propagation grid; one shortest path per point; later reflections are heard but not drawn; the
listener is fixed at the moment of the call.
