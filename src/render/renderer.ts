import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, dot, exp, float, floor, Fn, fract, fwidth, instancedBufferAttribute, instanceIndex, int, ivec2,
  max, mix, normalize, normalWorld, pass, positionWorld, pow, sin, smoothstep, textureLoad, uniform, uniformArray,
  uv, varying, vec3, vec4, vertexIndex,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { WorldMessage } from '../acoustics/acoustics.worker.ts';
import { MAX_OPENINGS, type Opening } from '../acoustics/openings.ts';
import { SOUND_SPEED } from '../acoustics/tuning.ts';
import type { AcousticEvent, Vec3 } from '../acoustics/types.ts';

/** Pulses that can glow at once. Each owns a texture holding (delay, low, mid, high) for every lit point. */
const SLOTS = 8;
const WIDTH = 512;
/** Seconds for an echo's afterglow to fall to 1/e, per band. */
const MEMORY = [4.5, 3.2, 2.4] as const;
const EMPTY = 1e6;
/** Glints drawn in each opening. */
const GLINTS = 36;

export const STYLES = ['blend', 'contours', 'grain', 'soft light'] as const;

// The TSL node types do not survive composition through helpers, so shader values are untyped here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

const hash3: Node = Fn(([p]: Node) => {
  const q = fract(vec3(p).mul(vec3(0.1031, 0.103, 0.0973))).toVar();
  q.addAssign(dot(q, q.yxz.add(33.33)));
  return fract(q.xxy.add(q.yxx).mul(q.zyx));
});

/** Specks scattered through space; rock cuts through them, giving a stable grain with no texture maps. */
const specks: Node = Fn(([p, scale, radius]: Node) => {
  // Tilt the lattice off the world axes and swirl it, so the cells never line up on a wall.
  const r = vec3(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6)).add(p.z.mul(0.5)), p.z.mul(0.86).sub(p.y.mul(0.5)));
  const q = r.mul(scale).add(sin(r.yzx.mul(scale).mul(0.37)).mul(0.9));
  const id = floor(q);
  const h = hash3(id);
  const d = fract(q).sub(h.mul(0.44).add(0.28)).length();
  return smoothstep(radius, radius.mul(0.35), d).mul(pow(h.x, 2.5).mul(1.6));
});

export class Renderer {
  readonly three: THREE.WebGPURenderer;
  readonly camera = new THREE.PerspectiveCamera(76, 1, 0.05, 200);
  readonly #scene = new THREE.Scene();
  readonly #pipeline: THREE.RenderPipeline;
  readonly #textures: THREE.DataTexture[] = [];
  readonly #slots = Array.from({ length: SLOTS }, () => new THREE.Vector4(EMPTY, 0, 0, 0));
  /** Per opening: position with arrival time, then band strengths with duration. */
  readonly #openAt = Array.from({ length: SLOTS * MAX_OPENINGS }, () => new THREE.Vector4(0, 0, 0, EMPTY));
  readonly #openLight = Array.from({ length: SLOTS * MAX_OPENINGS }, () => new THREE.Vector4());
  readonly #time = uniform(0);
  readonly #style = uniform(0);
  #style_ = 0;
  /** The player's latest call, drawn at once at arm's length while the worker solves the rest. */
  readonly #callAt = new THREE.Vector4(0, 0, 0, EMPTY);
  readonly #callBands = new THREE.Vector3();
  readonly #call = uniform(this.#callAt);
  readonly #callLight = uniform(this.#callBands);

  static async create(canvas: HTMLCanvasElement, world: WorldMessage, forceWebGL: boolean): Promise<Renderer> {
    const three = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL });
    await three.init();
    const r = new Renderer(three, world);
    r.resize();
    await three.compileAsync(r.#scene, r.camera);
    return r;
  }

  private constructor(three: THREE.WebGPURenderer, world: WorldMessage) {
    this.three = three;
    three.toneMapping = THREE.ACESFilmicToneMapping;
    this.#scene.background = new THREE.Color(0x000000);
    this.camera.rotation.order = 'YXZ';

    const points = (world.positions.length + world.particles.length) / 3;
    for (let i = 0; i < SLOTS; i++) {
      const height = Math.ceil(points / WIDTH);
      const t = new THREE.DataTexture(new Float32Array(WIDTH * height * 4), WIDTH, height, THREE.RGBAFormat, THREE.FloatType);
      t.needsUpdate = true;
      this.#textures.push(t);
    }

    this.#scene.add(this.#rock(world), this.#motes(world), this.#openings(), this.#lantern(world.goal));

    const scene = pass(this.#scene, this.camera);
    const color = scene.getTextureNode('output');
    this.#pipeline = new THREE.RenderPipeline(three);
    this.#pipeline.outputNode = color.add(bloom(color, 0.55, 0.55, 0.12));
  }

  /** Echo light at a point, split by band: x low, y mid, z high; w the just-arrived flash. */
  #echoLight(index: Node): Node {
    const slots = uniformArray(this.#slots, 'vec4');
    const coord = ivec2(int(index).mod(WIDTH), int(index).div(WIDTH));
    const arrivals = this.#textures.map((t) => varying(textureLoad(t, coord)));
    return Fn(() => {
      const light = vec3(0).toVar();
      const flash = float(0).toVar();
      arrivals.forEach((a: Node, i) => {
        const slot: Node = slots.element(i);
        const age = this.#time.sub(slot.x).sub(a.x);
        const after = max(age.sub(slot.y), 0);
        // Low sounds swell in; high ones snap.
        const rise = vec3(smoothstep(0, 0.32, age), smoothstep(0, 0.12, age), smoothstep(0, 0.035, age));
        const fade = vec3(exp(after.div(-MEMORY[0])), exp(after.div(-MEMORY[1])), exp(after.div(-MEMORY[2])));
        const got = a.yzw.mul(rise);
        light.addAssign(got.mul(fade));
        // The passing front is bright however faint the echo, or distant arrivals would go unnoticed.
        flash.addAssign(smoothstep(0, 0.03, got.x.add(got.y).add(got.z)).mul(exp(max(age, 0).mul(-5))));
      });
      return vec4(light, flash);
    })();
  }

  /** Echo from the last call within ~3 m, where nothing can be in the way. */
  #ripple(p: Node): Node {
    const call: Node = this.#call;
    const reach = p.sub(call.xyz).length();
    const age = this.#time.sub(call.w).sub(reach.mul(2 / SOUND_SPEED));
    return smoothstep(0, 0.03, age).mul(exp(max(age, 0).mul(-6))).mul(smoothstep(3.4, 1, reach));
  }

  #rock(world: WorldMessage): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(world.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(world.normals, 3));
    g.setIndex(new THREE.BufferAttribute(world.indices, 1));
    const m = new THREE.MeshBasicNodeMaterial();
    const echo = this.#echoLight(vertexIndex);
    m.colorNode = Fn(() => {
      const p: Node = positionWorld;
      const n: Node = normalize(normalWorld);
      const view: Node = cameraPosition.sub(p);
      const distance = view.length();
      const e = echo.toVar();
      // Lift faint echoes: hearing, like sight, is closer to logarithmic than linear.
      const light = pow(max(e.xyz, 1e-5), vec3(0.62)).mul(1.5);

      // Contours: height lines, bent a little so they read as strata rather than a scan.
      const height = p.y.add(sin(p.x.mul(0.7)).mul(0.22)).add(sin(p.z.mul(0.9).add(p.x.mul(0.3))).mul(0.18))
        .add(sin(p.x.mul(2.3).add(p.y)).mul(sin(p.z.mul(1.9).sub(p.y.mul(0.6)))).mul(0.12)).mul(1.35);
      const width = fwidth(height);
      const line = smoothstep(width.mul(1.6), 0, abs(fract(height).sub(0.5))).mul(smoothstep(0.7, 0.15, width))
        // Strata break up and vary in weight, as worn rock does.
        .mul(smoothstep(-0.75, 0.5, sin(p.x.mul(0.83).add(floor(height).mul(2.4))).add(sin(p.z.mul(0.67).add(floor(height).mul(1.3)))).mul(0.6)).mul(0.9).add(0.1));
      const near = smoothstep(38, 4, distance);
      const fine = specks(p, float(8.5), float(0.27)).mul(near);
      const coarse = specks(p.add(17.3), float(3.7), float(0.27));
      const rim = float(1).sub(abs(dot(n, normalize(view)))).pow(2);
      const shade = n.y.mul(0.22).add(0.62).add(rim.mul(0.5));

      const s = this.#style;
      const wantLines = s.equal(0).or(s.equal(1)).select(float(1), 0);
      const wantGrain = s.equal(0).or(s.equal(2)).select(float(1), 0);
      const wantSoft = s.equal(0).select(float(0.55), s.equal(3).select(float(1.4), 0.06));

      const deep = vec3(0.012, 0.085, 0.42), teal = vec3(0.01, 0.42, 0.44), ice = vec3(0.5, 0.82, 1.15);
      const out = deep.mul(light.x).mul(shade).mul(wantSoft.mul(1.9)).toVar();
      out.addAssign(mix(deep, teal, 0.35).mul(light.x).mul(coarse).mul(wantGrain).mul(0.7));
      out.addAssign(teal.mul(light.y).mul(shade.mul(wantSoft).mul(0.45).add(line.mul(wantLines).mul(0.9)).add(coarse.mul(wantGrain).mul(0.8))));
      out.addAssign(ice.mul(light.z).mul(shade.mul(wantSoft).mul(0.1).add(line.mul(wantLines).mul(1.1)).add(fine.mul(wantGrain).mul(2.6))));
      out.mulAssign(e.w.mul(2.6).add(0.9));

      // Touch-range sense, so total silence is dark but never a dead screen.
      const touch = pow(smoothstep(4.5, 0.4, distance), 2);
      out.addAssign(deep.mul(touch).mul(shade).mul(coarse.mul(0.5).add(0.16)));
      const ripple = this.#ripple(p).mul(0.35).mul(shade);
      const callLight: Node = this.#callLight;
      out.addAssign(deep.mul(callLight.x).add(teal.mul(callLight.y)).add(ice.mul(callLight.z).mul(0.5)).mul(ripple));
      return out.mul(exp(distance.mul(-0.018)));
    })();
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Suspended silt. It scatters sound as it passes, which is how a wavefront in open water is seen. */
  #motes(world: WorldMessage): THREE.Sprite {
    const count = world.particles.length / 3;
    const home: Node = instancedBufferAttribute(new THREE.InstancedBufferAttribute(world.particles, 3));
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const phase = float(instanceIndex).mul(1.7);
    const t = this.#time;
    const place = home.add(vec3(sin(t.mul(0.21).add(phase)), sin(t.mul(0.16).add(phase.mul(1.3))), sin(t.mul(0.19).add(phase.mul(0.7)))).mul(0.35));
    m.positionNode = place;
    const distance = varying(cameraPosition.sub(place).length());
    // Never smaller than about a pixel, or distant motes flicker.
    m.scaleNode = max(float(0.024), cameraPosition.sub(place).length().mul(0.0016));
    const ripple: Node = varying(this.#ripple(place));
    const callLight: Node = this.#callLight;
    const echo = this.#echoLight(float(instanceIndex).add(world.positions.length / 3));
    m.colorNode = Fn(() => {
      const e = echo.toVar();
      const disc = smoothstep(0.5, 0.05, uv().sub(0.5).length());
      const tint = (v: Node) => vec3(0.05, 0.2, 0.7).mul(v.x).add(vec3(0.04, 0.7, 0.7).mul(v.y)).add(vec3(0.6, 0.9, 1.1).mul(v.z));
      const glow = tint(e);
      const own = vec3(0.02, 0.09, 0.16).mul(smoothstep(6, 1, distance));
      const lit = glow.mul(e.w.mul(9).add(0.25)).mul(1.6).add(tint(callLight).mul(ripple).mul(2)).add(own);
      return vec4(lit.mul(disc).mul(exp(distance.mul(-0.02))).mul(smoothstep(0.4, 1.8, distance)), 1);
    })();
    const sprite = new THREE.Sprite(m);
    sprite.count = count;
    sprite.frustumCulled = false;
    return sprite;
  }

  /** Silt stirring in a gap where echoes return from space out of sight. */
  #openings(): THREE.Sprite {
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const at: Node = uniformArray(this.#openAt, 'vec4').element(int(instanceIndex).div(GLINTS));
    const light: Node = uniformArray(this.#openLight, 'vec4').element(int(instanceIndex).div(GLINTS));
    const h: Node = hash3(vec3(float(instanceIndex).mul(0.731), float(instanceIndex).mul(1.173), float(instanceIndex).mul(0.419)));
    const h2: Node = hash3(h.mul(91.7));
    const t = this.#time;
    // Scatter through a ball, wheeling slowly, denser toward the middle.
    const angle = h.x.mul(6.283).add(t.mul(h2.x.sub(0.5)).mul(0.9));
    const reach = h.y.mul(2.1).add(0.1);
    const place: Node = at.xyz.add(vec3(angle.cos().mul(reach), h.z.sub(0.5).mul(2.6), angle.sin().mul(reach)));
    m.positionNode = place;
    const distance: Node = cameraPosition.sub(place).length();
    // The first glint of each opening is a broad haze; the rest are points.
    const haze: Node = int(instanceIndex).mod(GLINTS).equal(0);
    m.scaleNode = haze.select(float(5.5), max(h2.y.mul(0.05).add(0.03), distance.mul(0.0026)));
    const age: Node = t.sub(at.w).sub(h2.z.mul(0.7));
    const after = max(age.sub(light.w), 0);
    const flicker = sin(t.mul(h2.x.mul(2.5).add(1)).add(h.x.mul(40))).mul(0.35).add(0.65);
    const swell: Node = varying(smoothstep(0, 0.5, age).mul(exp(after.div(-3.2))).mul(flicker));
    const isHaze: Node = varying(haze.select(float(1), 0));
    const far: Node = varying(exp(distance.mul(-0.012)).mul(smoothstep(0.5, 3, distance)));
    const v: Node = varying(light);
    m.colorNode = Fn(() => {
      const d: Node = uv().sub(0.5).length().mul(2);
      const shape = mix(smoothstep(1, 0.1, d).mul(2.6), pow(max(float(1).sub(d), 0), 2).mul(0.24), isHaze);
      const tint = vec3(0.12, 0.42, 1.3).mul(v.x).add(vec3(0.05, 0.9, 0.9).mul(v.y)).add(vec3(0.8, 1, 1.2).mul(v.z));
      return vec4(tint.mul(shape).mul(swell).mul(far).mul(2.4), 1);
    })();
    const s = new THREE.Sprite(m);
    s.count = SLOTS * MAX_OPENINGS * GLINTS;
    s.frustumCulled = false;
    return s;
  }

  /** The one warm light in the cave: proof that you found the hidden chamber. */
  #lantern(at: Vec3): THREE.Sprite {
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const pulse = sin(this.#time.mul(0.9)).mul(0.2).add(0.8);
    m.colorNode = Fn(() => {
      const d = uv().sub(0.5).length().mul(2);
      const glow = pow(max(float(1).sub(d), 0), 3).mul(0.8).add(smoothstep(0.09, 0.03, d).mul(2));
      return vec4(vec3(1, 0.5, 0.16).mul(glow).mul(pulse), 1);
    })();
    const s = new THREE.Sprite(m);
    s.position.set(...at);
    s.scale.setScalar(5);
    return s;
  }

  /** Show the first instant of a call without waiting for the simulation. */
  call(event: AcousticEvent): void {
    this.#callAt.set(...event.position, event.startTime);
    this.#callBands.set(...event.bands).multiplyScalar(0.3 + event.intensity);
  }

  /** Give a pulse a slot, taking the one whose light is most faded. Returns the previous buffer for reuse. */
  addPulse(event: AcousticEvent, light: Float32Array, openings: Opening[]): Float32Array {
    let slot = 0;
    for (let i = 1; i < SLOTS; i++) {
      const end = (s: THREE.Vector4) => (s.x === EMPTY ? -1 : s.x + s.y);
      if (end(this.#slots[i]!) < end(this.#slots[slot]!)) slot = i;
    }
    const t = this.#textures[slot]!;
    (t.image.data as Float32Array).set(light);
    t.needsUpdate = true;
    this.#slots[slot]!.set(event.startTime, event.duration, 0, 0);
    for (let i = 0; i < MAX_OPENINGS; i++) {
      const o = openings[i], k = slot * MAX_OPENINGS + i;
      if (o) {
        this.#openAt[k]!.set(...o.position, event.startTime + o.delay);
        this.#openLight[k]!.set(...o.gains, event.duration);
      } else this.#openAt[k]!.w = EMPTY;
    }
    return light;
  }

  get style(): string {
    return STYLES[this.#style_]!;
  }

  setStyle(i: number): void {
    this.#style_ = i % STYLES.length;
    this.#style.value = this.#style_;
  }

  get backend(): string {
    return (this.three.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  }

  resize(): void {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.three.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.three.setSize(innerWidth, innerHeight);
  }

  render(time: number): void {
    this.#time.value = time;
    this.#pipeline.render();
  }
}

