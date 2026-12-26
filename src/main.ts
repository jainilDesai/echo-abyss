import type { PulseMessage, ToAcoustics, WorldMessage } from './acoustics/acoustics.worker.ts';
import { SoundOut } from './audio/sound-out.ts';
import { Keyboard, VOICES } from './input/keyboard.ts';
import type { HeardSound, MicFrame } from './mic/analyzer.ts';
import { Microphone } from './mic/microphone.ts';
import { Renderer } from './render/renderer.ts';
import { Simulation, STEP, type SoundRequest } from './sim/simulation.ts';
import { SdfGrid } from './world/sdf-grid.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const canvas = $<HTMLCanvasElement>('view');
const status = $('status'), heard = $('heard');

const acoustics = new Worker(new URL('./acoustics/acoustics.worker.ts', import.meta.url), { type: 'module' });
const ask = (m: ToAcoustics, transfer: Transferable[] = []) => acoustics.postMessage(m, transfer);

const stats = { frames: [] as number[], computeMs: 0, pulses: 0, micToEmitMs: 0, emitToLightMs: 0, backend: '' };

async function boot(): Promise<void> {
  const world = await new Promise<WorldMessage>((resolve, reject) => {
    acoustics.onmessage = ({ data }) => resolve(data);
    acoustics.onerror = (e) => reject(new Error(e.message || 'The acoustic worker failed to start.'));
    ask({ type: 'init', seed: Number(params.get('seed') ?? 1), particles: 20_000 });
  });
  const { nx, ny, nz, cell, data } = world.grid;
  const sim = new Simulation(new SdfGrid(nx, ny, nz, cell, data), world.spawn, world.goal);
  const view = await Renderer.create(canvas, world, params.has('webgl'));
  stats.backend = view.backend;
  const keys = new Keyboard(canvas);
  let sound: SoundOut | null = null;
  let mic: Microphone | null = null;
  let playing = false;
  const sentAt = new Map<number, number>();

  const emit = (request: SoundRequest, audible: boolean) => {
    if (!playing) return;
    const event = sim.emit(request);
    sentAt.set(event.id, performance.now());
    ask({ type: 'pulse', event, listener: event.position });
    view.call(event);
    if (audible) sound?.playCall(event);
  };

  acoustics.onmessage = ({ data: m }: MessageEvent<PulseMessage>) => {
    const spare = view.addPulse(m.event, m.light, m.openings);
    ask({ type: 'recycle', light: spare }, [spare.buffer]);
    sound?.playEchoes(m.event, m.taps, m.reverb, sim.time - m.event.startTime);
    stats.computeMs = m.computeMs;
    stats.emitToLightMs = performance.now() - (sentAt.get(m.event.id) ?? 0);
    sentAt.delete(m.event.id);
    stats.pulses++;
  };
  acoustics.onerror = (e) => fail(new Error(e.message || 'The acoustic worker stopped.'));

  keys.onSound = (s) => {
    emit(s, true);
    heard.textContent = `${s.kind === 'clap' ? 'clap' : VOICES[keys.voice]!.name}, strength ${Math.round(s.intensity * 100)}%`;
  };
  keys.onKey = (code) => {
    if (code === 'Backquote') $('debug').hidden = !$('debug').hidden;
    else if (code === 'KeyV') {
      view.setStyle((['blend', 'contours', 'grain', 'soft light'].indexOf(view.style) + 1) % 4);
      heard.textContent = `rendering style: ${view.style}`;
    } else if (/Digit[123]|KeyR|KeyF/.test(code))
      heard.textContent = `${VOICES[keys.voice]!.name}, strength ${Math.round(keys.strength * 100)}%`;
  };

  const onHeard = (s: HeardSound, now: number) => {
    if (s.type === 'end') return;
    emit({ kind: s.kind, intensity: s.strength, bands: s.bands, pitch: s.pitch, duration: s.type === 'sustain' ? 0.7 : s.kind === 'clap' ? 0.06 : 0.35 }, false);
    if (s.type === 'start') stats.micToEmitMs = (now - s.onset) * 1000;
    heard.textContent = `heard ${s.kind === 'voice' ? 'a sound' : `a ${s.kind}`}${s.pitch ? ` near ${Math.round(s.pitch)} Hz` : ''}`;
  };
  const onFrame = (f: MicFrame, ctx: AudioContext) => {
    $('level').style.transform = `scaleX(${f.level})`;
    $('threshold').style.left = `${f.threshold * 100}%`;
    if (f.sound) onHeard(f.sound, ctx.currentTime);
  };

  const begin = () => {
    playing = true;
    $('title').hidden = true;
    $('hud').hidden = false;
    canvas.requestPointerLock?.()?.catch?.(() => {});
  };

  const start = async (useMic: boolean) => {
    $('choices').hidden = true;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.resume();
    sound = new SoundOut(ctx);
    document.addEventListener('visibilitychange', () => void (document.hidden ? ctx.suspend() : ctx.resume()));
    if (!useMic) return begin();
    try {
      status.textContent = 'Waiting for your permission to listen…';
      mic = await Microphone.create(ctx);
      mic.onLost = () => {
        heard.textContent = 'Microphone disconnected. Space still calls.';
      };
      mic.onFrame = (f) => onFrame(f, ctx);
      await mic.open();
      status.textContent = 'Learning the quiet of your room. Stay silent for two seconds; you will hear a short tone.';
      const { coupling } = await mic.calibrate(() => sound!.probe(), () => sound!.level);
      heard.textContent = mic.warnings.length
        ? `Your browser kept ${mic.warnings.join(', ')} on; hums may be missed.`
        : coupling > 0.02 ? 'I can hear your speakers. Headphones will work much better.' : 'Make a small sound.';
      begin();
    } catch (e) {
      mic?.close();
      mic = null;
      const name = e instanceof DOMException ? e.name : '';
      status.textContent =
        name === 'NotAllowedError' ? 'Microphone permission was refused. Allow it in the address bar and try again, or play by keyboard.'
        : name === 'NotFoundError' ? 'No microphone was found. Connect one and try again, or play by keyboard.'
        : `The microphone could not start (${e instanceof Error ? e.message : e}). You can play by keyboard.`;
      await ctx.close();
      sound = null;
      $('choices').hidden = false;
    }
  };
  $('with-mic').onclick = () => void start(true);
  $('with-keys').onclick = () => void start(false);
  canvas.addEventListener('click', () => {
    if (playing) canvas.requestPointerLock?.()?.catch?.(() => {});
  });
  addEventListener('resize', () => view.resize());

  let last = performance.now(), owed = 0;
  view.three.setAnimationLoop(() => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    if (stats.frames.push(dt) > 600) stats.frames.shift();
    // A long gap means the tab slept; do not replay it.
    owed += Math.min(dt / 1000, 0.1);
    const { yaw, pitch } = stepAll();
    const p = sim.position, v = sim.velocity;
    view.camera.position.set(p[0] + v[0] * owed, p[1] + v[1] * owed, p[2] + v[2] * owed);
    view.camera.rotation.set(pitch, yaw, 0);
    sound?.face(yaw, pitch);
    if (mic && sound) mic.outputLevel = sound.level;
    view.render(sim.time + owed);
    if (!$('debug').hidden) debug();
  });
  let controls = keys.step(0);
  function stepAll() {
    while (owed >= STEP) {
      controls = keys.step(STEP);
      sim.step(playing ? controls : { ...controls, forward: 0, right: 0, up: 0 });
      owed -= STEP;
    }
    return controls;
  }

  function debug(): void {
    const f = [...stats.frames].sort((a, b) => a - b);
    const at = (q: number) => f[Math.floor((f.length - 1) * q)]?.toFixed(1);
    $('debug').textContent = [
      `${stats.backend}  style ${view.style} (V)`,
      `frame ms  p50 ${at(0.5)}  p95 ${at(0.95)}  p99 ${at(0.99)}`,
      `pulses ${stats.pulses}  simulate ${stats.computeMs.toFixed(0)} ms  emit to light ${stats.emitToLightMs.toFixed(0)} ms`,
      `sound onset to emit ${stats.micToEmitMs.toFixed(0)} ms (excludes hardware latency)`,
      `position ${sim.position.map((n) => n.toFixed(1)).join(', ')}`,
      sim.foundGoalAt === null ? 'hidden chamber not found' : `hidden chamber found at ${sim.foundGoalAt.toFixed(0)} s`,
    ].join('\n');
  }

  // Test access: only with ?test, and only to what a tester needs.
  if (params.has('test')) Object.assign(window, { echo: { sim, stats, keys, soundLevel: () => sound?.level ?? 0 } });
  status.textContent = '';
  $('choices').hidden = false;
}

function fail(e: Error): void {
  console.error(e);
  $('title').hidden = false;
  $('choices').hidden = true;
  status.textContent = `Echo Abyss could not start: ${e.message}`;
}

boot().catch(fail);
