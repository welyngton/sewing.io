import Phaser from 'phaser';
import { ARENA_R, CELL, CENTER, GRID } from '../sim/config';
import { THREADS } from '../sim/machines';
import type { World } from '../sim/World';
import { ATLAS_COLS, ATLAS_ROWS, buildAtlas, TILE, TILE_PAD, TILE_PX } from './patterns';

/** Janela do mapa enviada à placa de vídeo a cada quadro, em células. */
const WIN = 128;
/** Maior extensão visível que a janela comporta, em unidades do mundo. */
export const MAX_VIEW = (WIN - 6) * CELL;

const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform sampler2D uCells;
uniform sampler2D uPalette;
uniform sampler2D uAtlas;
uniform vec2 uView;
uniform vec2 uOrigin;
uniform vec2 uTileShift;
uniform vec2 uQuiltShift;
uniform vec2 uCenter;
varying vec2 outTexCoord;

const float CELL = ${CELL}.0;
const float WIN = ${WIN}.0;
const float RADIUS = ${ARENA_R}.0;

vec2 cellAt(vec2 c) {
  vec4 t = texture2D(uCells, vec2((c.x + 0.5) / WIN, 1.0 - (c.y + 0.5) / WIN));
  return vec2(floor(t.r * 255.0 + 0.5), t.g);
}

vec3 palette(float id, float row) {
  return texture2D(uPalette, vec2((id + 0.5) / 128.0, 1.0 - (row + 0.5) / 4.0)).rgb;
}

vec2 stitch(float index, vec2 w) {
  vec2 f = fract((w + uTileShift) / ${TILE}.0);
  vec2 slot = vec2(mod(index, ${ATLAS_COLS}.0), floor(index / ${ATLAS_COLS}.0));
  vec2 px = slot * ${TILE_PX}.0 + ${TILE_PAD}.0 + f * ${TILE_PX - TILE_PAD * 2}.0;
  vec2 uv = px / vec2(${ATLAS_COLS * TILE_PX}.0, ${ATLAS_ROWS * TILE_PX}.0);
  return texture2D(uAtlas, vec2(uv.x, 1.0 - uv.y)).rg;
}

vec3 hoop(float d, vec2 w) {
  float a = atan(w.y - uCenter.y, w.x - uCenter.x);
  float grain = sin(a * 900.0 + sin(d * 0.35) * 2.0) * 0.5 + 0.5;
  float ring = d - RADIUS;
  vec3 wood = mix(vec3(0.70, 0.46, 0.25), vec3(0.80, 0.57, 0.34), grain * 0.5 + 0.25);
  float bevel = sin(clamp(ring / 90.0, 0.0, 1.0) * 3.14159);
  wood *= 0.62 + 0.5 * bevel;
  float gap = smoothstep(3.0, 0.0, abs(ring - 42.0));
  wood *= 1.0 - gap * 0.55;
  float stripe = step(0.5, fract((w.x + uTileShift.x + w.y + uTileShift.y) / 128.0));
  vec3 table = mix(vec3(0.150, 0.215, 0.330), vec3(0.165, 0.235, 0.355), stripe);
  table *= 1.0 - 0.45 * smoothstep(70.0, 0.0, ring - 90.0);
  return mix(wood, table, smoothstep(88.0, 91.0, ring));
}

void main() {
  vec2 w = uOrigin + vec2(outTexCoord.x, 1.0 - outTexCoord.y) * uView;
  float d = distance(w, uCenter);
  if (d > RADIUS) {
    gl_FragColor = vec4(hoop(d, w), 1.0);
    return;
  }

  // Quatro células vizinhas votam no dono do ponto: o contorno sai arredondado.
  vec2 g = w / CELL - 0.5;
  vec2 i = floor(g);
  vec2 f = g - i;
  vec2 c00 = cellAt(i);
  vec2 c10 = cellAt(i + vec2(1.0, 0.0));
  vec2 c01 = cellAt(i + vec2(0.0, 1.0));
  vec2 c11 = cellAt(i + vec2(1.0, 1.0));
  vec4 id = vec4(c00.x, c10.x, c01.x, c11.x);
  vec4 wt = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  vec4 votes = vec4(
    dot(wt, vec4(equal(id, id.xxxx))),
    dot(wt, vec4(equal(id, id.yyyy))),
    dot(wt, vec4(equal(id, id.zzzz))),
    dot(wt, vec4(equal(id, id.wwww))));
  float best = max(max(votes.x, votes.y), max(votes.z, votes.w));
  float who = votes.x == best ? id.x : votes.y == best ? id.y : votes.z == best ? id.z : id.w;
  vec4 others = votes * vec4(notEqual(id, vec4(who)));
  float rival = max(max(others.x, others.y), max(others.z, others.w));
  float margin = best - rival;
  float flash = dot(wt, vec4(c00.y, c10.y, c01.y, c11.y));

  vec3 color;
  if (who < 0.5) {
    // Linho cru em retalhos, com riscos de giz para dar noção de movimento.
    vec2 st = stitch(0.0, w);
    vec2 q = (w + uQuiltShift) / 768.0;
    vec2 cell = floor(q);
    float tone = fract(sin(dot(mod(cell, 25.0), vec2(12.99, 78.23))) * 437.58);
    color = mix(vec3(0.925, 0.870, 0.760), vec3(0.890, 0.835, 0.735), step(0.5, tone));
    color *= 0.72 + st.r * 0.56;
    vec2 e = (0.5 - abs(fract(q) - 0.5)) * 768.0;
    float dash = step(0.42, fract((w.x + w.y + uTileShift.x + uTileShift.y) / 32.0));
    float seam = max(smoothstep(2.2, 1.0, abs(e.x - 1.0)), smoothstep(2.2, 1.0, abs(e.y - 1.0)));
    color = mix(color, vec3(0.66, 0.54, 0.44), seam * dash * 0.65);
    color *= 0.70 + 0.30 * smoothstep(0.0, 0.75, margin);
    color += flash * 0.12;
  } else {
    vec3 base = palette(who, 0.0);
    vec3 accent = palette(who, 1.0);
    float index = floor(palette(who, 2.0).r * 255.0 + 0.5);
    vec2 st = stitch(index, w);
    color = mix(base, accent, st.g) * (0.42 + st.r * 1.16);
    // Bainha: borda escura e uma carreira de pespontos claros.
    float hem = smoothstep(0.80, 0.72, margin);
    color = mix(color, base * 0.80, hem * 0.85);
    float dash = step(0.38, fract((w.x - w.y + uTileShift.x - uTileShift.y) / 16.0));
    float row = smoothstep(0.12, 0.04, abs(margin - 0.50));
    color = mix(color, mix(accent, vec3(1.0), 0.25), row * dash * 0.9);
    color *= 0.50 + 0.50 * smoothstep(0.02, 0.20, margin);
    color = mix(color, vec3(1.0, 0.98, 0.90), flash * 0.75);
  }
  color *= 1.0 - 0.45 * smoothstep(-60.0, 0.0, d - RADIUS);
  gl_FragColor = vec4(color, 1.0);
}
`;

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Desenha todo o chão visível em um único retângulo com shader. */
export class Territory {
  private readonly cells = new Uint8Array(WIN * WIN * 4).fill(255);
  private readonly palette = new Uint8Array(128 * 4 * 4).fill(255);
  private readonly shader: Phaser.GameObjects.Shader;
  private winX = 0;
  private winY = 0;
  private viewX = 0;
  private viewY = 0;
  private viewW = 1;
  private viewH = 1;

  constructor(scene: Phaser.Scene, private readonly world: World) {
    const { textures } = scene;
    if (!textures.exists('stitches')) textures.addCanvas('stitches', buildAtlas());
    for (const key of ['cells', 'palette']) if (textures.exists(key)) textures.remove(key);
    textures.addUint8Array('cells', this.cells, WIN, WIN)!.setFilter(Phaser.Textures.FilterMode.NEAREST);
    textures.addUint8Array('palette', this.palette, 128, 4)!.setFilter(Phaser.Textures.FilterMode.NEAREST);

    this.shader = scene.add
      .shader(
        {
          name: 'Territory',
          fragmentSource: FRAGMENT,
          setupUniforms: (set: (name: string, value: unknown) => void) => {
            const ox = this.winX * CELL;
            const oy = this.winY * CELL;
            set('uCells', 0);
            set('uPalette', 1);
            set('uAtlas', 2);
            set('uView', [this.viewW, this.viewH]);
            set('uOrigin', [this.viewX - ox, this.viewY - oy]);
            // Restos de divisão pequenos preservam a precisão do shader em um mapa enorme.
            set('uTileShift', [mod(ox, 256), mod(oy, 256)]);
            set('uQuiltShift', [mod(ox, 19200), mod(oy, 19200)]);
            set('uCenter', [CENTER - ox, CENTER - oy]);
          },
        } as Phaser.Types.GameObjects.Shader.ShaderQuadConfig,
        0, 0, 16, 16, ['cells', 'palette', 'stitches'],
      )
      .setOrigin(0, 0)
      .setDepth(0);
  }

  update(scene: Phaser.Scene, x: number, y: number, w: number, h: number): void {
    this.viewX = x;
    this.viewY = y;
    this.viewW = w;
    this.viewH = h;
    this.winX = Math.floor(x / CELL) - 2;
    this.winY = Math.floor(y / CELL) - 2;
    this.shader.setPosition(x, y).setSize(w, h);

    const { owner, previous, changedAt, time } = this.world;
    const { cells } = this;
    let o = 0;
    for (let wy = 0; wy < WIN; wy++) {
      const cy = this.winY + wy;
      for (let wx = 0; wx < WIN; wx++, o += 4) {
        const cx = this.winX + wx;
        if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) {
          cells[o] = cells[o + 1] = 0;
          continue;
        }
        const c = cy * GRID + cx;
        const age = time - changedAt[c];
        cells[o] = age < 0 ? previous[c] : owner[c];
        cells[o + 1] = age >= 0 && age < 0.45 ? (1 - age / 0.45) * 255 : 0;
      }
    }
    for (const p of this.world.players) {
      const t = THREADS[p.thread];
      for (let k = 0; k < 3; k++) {
        this.palette[p.id * 4 + k] = (t.base >> (16 - k * 8)) & 255;
        this.palette[(128 + p.id) * 4 + k] = (t.accent >> (16 - k * 8)) & 255;
      }
      this.palette[(256 + p.id) * 4] = p.machine.pattern;
    }
    this.upload(scene, 'cells', cells, WIN, WIN);
    this.upload(scene, 'palette', this.palette, 128, 4);
  }

  private upload(scene: Phaser.Scene, key: string, data: Uint8Array, w: number, h: number): void {
    const gl = scene.textures.get(key).source[0].glTexture;
    gl?.update(data as never, w, h, gl.flipY, gl.wrapS, gl.wrapT, gl.minFilter, gl.magFilter, gl.format);
  }
}
