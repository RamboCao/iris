import { buildCurveLutTextureData } from './curveLut.ts';
import { HSL_COLOR_IDS } from './recipe.ts';
import type { HistogramData, IrisRecipe } from './types.ts';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);
const vec2 UV[4] = vec2[4](
  vec2(0.0, 1.0),
  vec2(1.0, 1.0),
  vec2(0.0, 0.0),
  vec2(1.0, 0.0)
);
out vec2 vUv;
void main() {
  vUv = UV[gl_VertexID];
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uImage;
uniform sampler2D uCurveLut;
uniform vec2 uTexelSize;

// View controls
uniform float uSplitX;       // < 0 disabled; 0..1 shows original on left
uniform int uShowOriginal;   // 1 = bypass all grading (Space peek)
uniform int uHeatmapMaskIdx; // >= 0 overlays red mask heatmap for that mask

// Geometry
uniform float uRotateRad;

// Basic Light
uniform float uExposure;
uniform float uContrast;
uniform float uHighlights;
uniform float uShadows;
uniform float uWhites;
uniform float uBlacks;
uniform int uSigmoid;

// White Balance
uniform float uTemp;
uniform float uTint;

// Color
uniform float uVibrance;
uniform float uSaturation;
uniform vec3 uHsl[8]; // .x=hue, .y=sat, .z=luma (-1..1)

// Calibration (3 Primaries)
uniform float uShadowTint;
uniform vec2 uCalRed;
uniform vec2 uCalGreen;
uniform vec2 uCalBlue;

// Presence & Detail
uniform float uDehaze;
uniform float uClarity;
uniform float uVignette;
uniform float uSharpening;
uniform float uLumaDenoise;
uniform float uColorDenoise;

// Universal Multi-Layer Masks (up to 8 live layers on GPU)
uniform int uMaskCount;
uniform vec4 uMaskMeta[8];   // x=type(0=cp,1=linear,2=radial), y=enabled, z=invert, w=feather
uniform vec4 uMaskGeom[8];   // x=cx, y=cy, z=rx, w=ry (or angle in w for linear)
uniform vec2 uMaskSens[8];   // x=chromaTol, y=lumaTol
uniform vec4 uMaskAdjA[8];   // x=dehaze, y=exposure, z=contrast, w=saturation
uniform vec3 uMaskAdjB[8];   // x=temp, y=highlights, z=shadows

vec3 srgbToLinear(vec3 c) {
  vec3 low = c / 12.92;
  vec3 high = pow(max((c + 0.055) / 1.055, vec3(0.0)), vec3(2.4));
  return mix(low, high, step(vec3(0.04045), c));
}

vec3 linearToSrgb(vec3 c) {
  vec3 cl = max(c, vec3(0.0));
  vec3 low = cl * 12.92;
  vec3 high = 1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055;
  return clamp(mix(low, high, step(vec3(0.0031308), cl)), 0.0, 1.0);
}

float lumaOf(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 rgbToHsl(vec3 c) {
  float maxC = max(c.r, max(c.g, c.b));
  float minC = min(c.r, min(c.g, c.b));
  float l = 0.5 * (maxC + minC);
  float d = maxC - minC;
  float s = 0.0;
  float h = 0.0;
  if (d > 1e-5) {
    s = l > 0.5 ? d / max(1e-5, 2.0 - maxC - minC) : d / max(1e-5, maxC + minC);
    if (maxC == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    else if (maxC == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
  }
  return vec3(h, s, l);
}

float hue2rgb(float p, float q, float t) {
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hslToRgb(vec3 hsl) {
  if (hsl.y <= 1e-5) return vec3(hsl.z);
  float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
  float p = 2.0 * hsl.z - q;
  return vec3(
    hue2rgb(p, q, hsl.x + 1.0 / 3.0),
    hue2rgb(p, q, hsl.x),
    hue2rgb(p, q, hsl.x - 1.0 / 3.0)
  );
}

float hueBandWeight(float h, float center, float halfWidth) {
  float d = abs(h - center);
  d = min(d, 1.0 - d);
  float t = clamp(1.0 - d / halfWidth, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

vec3 sigmoidRollOff(vec3 c) {
  vec3 threshold = vec3(0.68);
  vec3 over = max(c - threshold, vec3(0.0));
  vec3 compressed = threshold + (vec3(0.32) * over) / (vec3(0.32) + over);
  return mix(c, compressed, step(threshold, c));
}

vec3 sampleStabilized(vec2 uv) {
  // 5-tap average around U Point control point to avoid single-pixel noise
  vec3 s = texture(uImage, uv).rgb * 0.4;
  s += texture(uImage, uv + vec2(uTexelSize.x * 2.0, 0.0)).rgb * 0.15;
  s += texture(uImage, uv - vec2(uTexelSize.x * 2.0, 0.0)).rgb * 0.15;
  s += texture(uImage, uv + vec2(0.0, uTexelSize.y * 2.0)).rgb * 0.15;
  s += texture(uImage, uv - vec2(0.0, uTexelSize.y * 2.0)).rgb * 0.15;
  return s;
}

float computeMaskWeight(int idx, vec2 uv, vec3 baseSrgb) {
  vec4 meta = uMaskMeta[idx];
  if (meta.y < 0.5) return 0.0;
  int mType = int(meta.x + 0.5);
  bool inv = meta.z > 0.5;
  float feather = clamp(meta.w, 0.1, 0.95);
  vec4 g = uMaskGeom[idx];
  float w = 0.0;

  if (mType == 0) {
    // Control Point (U Point): Spatial Radial Falloff x Chroma/Luma Contour Snapping
    vec2 d = (uv - g.xy) / max(vec2(0.03), vec2(g.z, g.w));
    float dist = length(d);
    float inner = max(0.05, 1.0 - feather);
    float spatial = 1.0 - smoothstep(inner, 1.0, dist);
    if (spatial > 0.001) {
      vec3 refCol = sampleStabilized(g.xy);
      float refL = lumaOf(refCol);
      float curL = lumaOf(baseSrgb);
      vec3 refChroma = refCol - vec3(refL);
      vec3 curChroma = baseSrgb - vec3(curL);
      float cDist = length(curChroma - refChroma);
      float lDist = abs(curL - refL);
      vec2 sens = uMaskSens[idx];
      float cSim = exp(-pow(cDist / max(0.04, sens.x * 0.45), 2.0));
      float lSim = exp(-pow(lDist / max(0.05, sens.y * 0.55), 2.0));
      w = spatial * cSim * lSim;
    }
  } else if (mType == 1) {
    // Linear Gradient
    float ang = radians(g.w);
    vec2 dir = vec2(sin(ang), cos(ang));
    float proj = dot(uv - g.xy, dir);
    float halfBand = max(0.06, feather * 0.45);
    w = 1.0 - smoothstep(-halfBand, halfBand, proj);
  } else {
    // Radial Gradient
    vec2 d = (uv - g.xy) / max(vec2(0.03), vec2(g.z, g.w));
    float dist = length(d);
    float inner = max(0.05, 1.0 - feather);
    w = 1.0 - smoothstep(inner, 1.0, dist);
  }

  return inv ? (1.0 - w) : w;
}

void main() {
  // 1. Straighten rotation + auto scale to prevent black borders
  vec2 uv = vUv;
  if (abs(uRotateRad) > 0.0001) {
    float c = cos(uRotateRad);
    float s = sin(uRotateRad);
    float scale = 1.0 / (abs(c) + abs(s));
    vec2 centered = (uv - 0.5) * scale;
    uv = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c) + 0.5;
  }

  vec3 rawSrgb = texture(uImage, uv).rgb;
  if (uShowOriginal == 1 || (uSplitX >= 0.0 && vUv.x < uSplitX)) {
    outColor = vec4(rawSrgb, 1.0);
    return;
  }

  // 2. Detail pass: Edge-preserving Luma/Color Denoise + Unsharp Mask Sharpening
  vec3 workSrgb = rawSrgb;
  if (uLumaDenoise > 0.001 || uColorDenoise > 0.001 || uSharpening > 0.001 || abs(uClarity) > 0.001) {
    vec3 n1 = texture(uImage, uv + vec2(uTexelSize.x, 0.0)).rgb;
    vec3 n2 = texture(uImage, uv - vec2(uTexelSize.x, 0.0)).rgb;
    vec3 n3 = texture(uImage, uv + vec2(0.0, uTexelSize.y)).rgb;
    vec3 n4 = texture(uImage, uv - vec2(0.0, uTexelSize.y)).rgb;
    vec3 avg = 0.25 * (n1 + n2 + n3 + n4);
    float edge = clamp(length(workSrgb - avg) * 6.0, 0.0, 1.0);

    // Bilateral-like denoise in smooth regions
    if (uLumaDenoise > 0.001 || uColorDenoise > 0.001) {
      float curL = lumaOf(workSrgb);
      float avgL = lumaOf(avg);
      float newL = mix(curL, avgL, uLumaDenoise * 0.65 * (1.0 - edge));
      vec3 curC = workSrgb - vec3(curL);
      vec3 avgC = avg - vec3(avgL);
      vec3 newC = mix(curC, avgC, uColorDenoise * 0.8 * (1.0 - edge * 0.5));
      workSrgb = clamp(vec3(newL) + newC, 0.0, 1.0);
    }

    // Unsharp mask sharpening
    if (uSharpening > 0.001) {
      workSrgb = clamp(workSrgb + (workSrgb - avg) * (uSharpening * 1.15), 0.0, 1.0);
    }
    if (abs(uClarity) > 0.001) {
      workSrgb = clamp(workSrgb + (workSrgb - avg) * (uClarity * 0.45), 0.0, 1.0);
    }
  }

  // 3. Convert to Linear Light for physically accurate Exposure & White Balance
  vec3 lin = srgbToLinear(workSrgb);

  // White balance
  lin.r *= (1.0 + uTemp * 0.45 + uTint * 0.14);
  lin.g *= (1.0 - uTint * 0.24);
  lin.b *= (1.0 - uTemp * 0.45 + uTint * 0.14);

  // Exposure
  lin *= exp2(uExposure);

  // Highlights / Shadows / Whites / Blacks tonal recovery in linear space
  float yLin = lumaOf(lin);
  float shadowMask = pow(1.0 - clamp(yLin * 1.4, 0.0, 1.0), 2.0);
  float highMask = smoothstep(0.35, 1.0, yLin);
  lin *= exp2(uShadows * 0.85 * shadowMask + uHighlights * 0.75 * highMask);
  lin += vec3(uBlacks * 0.06 * shadowMask + uWhites * 0.10 * highMask);
  lin = max(lin, vec3(0.0));

  // Sigmoid highlight roll-off (preserves snow peaks & bright clouds)
  if (uSigmoid == 1) {
    lin = sigmoidRollOff(lin);
  }

  // 4. Display-referred grading (Dehaze, Contrast, Tone Curve, Calibration, HSL)
  vec3 col = linearToSrgb(lin);

  // Global Dehaze (atmospheric black point anchor + contrast + subtle chroma recovery)
  if (uDehaze > 0.001) {
    float bp = uDehaze * 0.085;
    col = clamp((col - vec3(bp)) / max(0.05, 1.0 - bp), 0.0, 1.0);
    float dCont = 1.0 + uDehaze * 0.36;
    col = clamp((col - 0.5) * dCont + 0.5, 0.0, 1.0);
    float dl = lumaOf(col);
    col = clamp(mix(vec3(dl), col, 1.0 + uDehaze * 0.22), 0.0, 1.0);
  }

  // Global Contrast
  if (abs(uContrast) > 0.001) {
    float cFac = 1.0 + uContrast * 0.65;
    col = clamp((col - 0.5) * cFac + 0.5, 0.0, 1.0);
  }

  // 4-Channel Tone Curve LUT (Master RGB -> Individual R/G/B)
  float mr = texture(uCurveLut, vec2(col.r, 0.5)).a;
  float mg = texture(uCurveLut, vec2(col.g, 0.5)).a;
  float mb = texture(uCurveLut, vec2(col.b, 0.5)).a;
  col = vec3(
    texture(uCurveLut, vec2(mr, 0.5)).r,
    texture(uCurveLut, vec2(mg, 0.5)).g,
    texture(uCurveLut, vec2(mb, 0.5)).b
  );

  // 3-Primary Calibration Matrix + Shadow Tint
  {
    float shadowW = pow(1.0 - lumaOf(col), 2.0);
    col.g -= uShadowTint * 0.08 * shadowW;
    col.r += uShadowTint * 0.04 * shadowW;
    col.b += uShadowTint * 0.04 * shadowW;

    float rH = uCalRed.x, rS = uCalRed.y;
    float gH = uCalGreen.x, gS = uCalGreen.y;
    float bH = uCalBlue.x, bS = uCalBlue.y;
    vec3 cal;
    cal.r = col.r * (1.0 + rS * 0.28) - col.g * gH * 0.24 + col.b * bH * 0.22;
    cal.g = col.g * (1.0 + gS * 0.28) + col.r * rH * 0.24 - col.b * bH * 0.26;
    cal.b = col.b * (1.0 + bS * 0.30) - col.r * rH * 0.16 + col.g * gH * 0.26;
    col = clamp(cal, 0.0, 1.0);
  }

  // 8-Band Smooth HSL Mixer + Complementary Muddy Color Suppression
  {
    vec3 hsl = rgbToHsl(col);
    const float CENTERS[8] = float[8](0.0, 0.0833, 0.1667, 0.3333, 0.50, 0.625, 0.7639, 0.8889);
    const float WIDTHS[8]  = float[8](0.09, 0.09,   0.10,   0.14,   0.13, 0.14,  0.12,   0.11);
    float dH = 0.0, dS = 0.0, dL = 0.0;
    for (int i = 0; i < 8; i++) {
      float w = hueBandWeight(hsl.x, CENTERS[i], WIDTHS[i]);
      dH += w * uHsl[i].x;
      dS += w * uHsl[i].y;
      dL += w * uHsl[i].z;
    }
    hsl.x = fract(hsl.x + dH * 0.10);
    hsl.y = clamp(hsl.y * (1.0 + dS * 0.90), 0.0, 1.0);
    hsl.z = clamp(hsl.z + dL * 0.22 * hsl.y, 0.0, 1.0);
    col = hslToRgb(hsl);
  }

  // Vibrance (protects already-saturated pixels) + Global Saturation
  {
    float l = lumaOf(col);
    float maxC = max(col.r, max(col.g, col.b));
    float minC = min(col.r, min(col.g, col.b));
    float curSat = maxC - minC;
    float vibGain = uVibrance * (1.0 - curSat) * 0.75;
    col = clamp(mix(vec3(l), col, 1.0 + uSaturation * 0.85 + vibGain), 0.0, 1.0);
  }

  // 5. Universal Multi-Layer Local Masks (Control Point U Point + Linear/Radial)
  vec3 heatmapOverlay = vec3(0.0);
  float heatmapAlpha = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uMaskCount) break;
    float mw = computeMaskWeight(i, uv, rawSrgb);
    if (mw > 0.001) {
      vec3 mCol = col;
      vec4 adjA = uMaskAdjA[i]; // x=dehaze, y=exposure, z=contrast, w=sat
      vec3 adjB = uMaskAdjB[i]; // x=temp, y=highlights, z=shadows

      // Local Temp + Exposure in linear
      if (abs(adjA.y) > 0.001 || abs(adjB.x) > 0.001 || abs(adjB.y) > 0.001 || abs(adjB.z) > 0.001) {
        vec3 ml = srgbToLinear(mCol);
        ml.r *= (1.0 + adjB.x * 0.4);
        ml.b *= (1.0 - adjB.x * 0.4);
        ml *= exp2(adjA.y);
        float my = lumaOf(ml);
        ml *= exp2(adjB.z * 0.7 * pow(1.0 - clamp(my * 1.4, 0.0, 1.0), 2.0) + adjB.y * 0.65 * smoothstep(0.35, 1.0, my));
        mCol = linearToSrgb(sigmoidRollOff(max(ml, vec3(0.0))));
      }
      // Local Dehaze
      if (adjA.x > 0.001) {
        float lbp = adjA.x * 0.095;
        mCol = clamp((mCol - vec3(lbp)) / max(0.05, 1.0 - lbp), 0.0, 1.0);
        mCol = clamp((mCol - 0.5) * (1.0 + adjA.x * 0.48) + 0.5, 0.0, 1.0);
        float ml2 = lumaOf(mCol);
        mCol = clamp(mix(vec3(ml2), mCol, 1.0 + adjA.x * 0.25), 0.0, 1.0);
      }
      // Local Contrast + Saturation
      if (abs(adjA.z) > 0.001) {
        mCol = clamp((mCol - 0.5) * (1.0 + adjA.z * 0.6) + 0.5, 0.0, 1.0);
      }
      if (abs(adjA.w) > 0.001) {
        float ml3 = lumaOf(mCol);
        mCol = clamp(mix(vec3(ml3), mCol, 1.0 + adjA.w * 0.8), 0.0, 1.0);
      }
      col = mix(col, mCol, mw);

      if (i == uHeatmapMaskIdx) {
        heatmapOverlay = vec3(0.94, 0.27, 0.27);
        heatmapAlpha = mw * 0.48;
      }
    }
  }

  // 6. Natural Vignette
  if (uVignette > 0.001) {
    float dist = distance(vUv, vec2(0.5));
    float vig = smoothstep(0.38, 0.86, dist);
    col *= (1.0 - vig * uVignette * 0.72);
  }

  if (heatmapAlpha > 0.001) {
    col = mix(col, heatmapOverlay, heatmapAlpha);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export interface RenderOptions {
  splitX?: number;
  showOriginal?: boolean;
  heatmapMaskIndex?: number;
}

export class IrisWebGLRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private imageTex: WebGLTexture;
  private curveLutTex: WebGLTexture;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private imageWidth = 1;
  private imageHeight = 1;
  private histCanvas: HTMLCanvasElement;
  private histCtx: CanvasRenderingContext2D | null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
      antialias: false,
    });
    if (!gl) {
      throw new Error('WebGL2 is required for Iris color engine');
    }
    this.gl = gl;
    this.program = this.createProgram(VERTEX_SHADER_SRC, FRAGMENT_SHADER_SRC);
    this.imageTex = this.createTexture(gl.LINEAR);
    this.curveLutTex = this.createTexture(gl.LINEAR);

    this.histCanvas = document.createElement('canvas');
    this.histCanvas.width = 160;
    this.histCanvas.height = 106;
    this.histCtx = this.histCanvas.getContext('2d', { willReadFrequently: true });

    this.cacheUniformLocations();
  }

  private compileShader(type: number, src: string): WebGLShader {
    const { gl } = this;
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create WebGL shader');
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
      gl.deleteShader(shader);
      throw new Error(log);
    }
    return shader;
  }

  private createProgram(vsSrc: string, fsSrc: string): WebGLProgram {
    const { gl } = this;
    const vs = this.compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    if (!prog) throw new Error('Failed to create WebGL program');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) || 'Unknown program link error';
      gl.deleteProgram(prog);
      throw new Error(log);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  private createTexture(filter: number): WebGLTexture {
    const { gl } = this;
    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create WebGL texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    return tex;
  }

  private cacheUniformLocations() {
    const { gl, program } = this;
    const names = [
      'uImage', 'uCurveLut', 'uTexelSize',
      'uSplitX', 'uShowOriginal', 'uHeatmapMaskIdx', 'uRotateRad',
      'uExposure', 'uContrast', 'uHighlights', 'uShadows', 'uWhites', 'uBlacks', 'uSigmoid',
      'uTemp', 'uTint', 'uVibrance', 'uSaturation', 'uHsl',
      'uShadowTint', 'uCalRed', 'uCalGreen', 'uCalBlue',
      'uDehaze', 'uClarity', 'uVignette', 'uSharpening', 'uLumaDenoise', 'uColorDenoise',
      'uMaskCount', 'uMaskMeta', 'uMaskGeom', 'uMaskSens', 'uMaskAdjA', 'uMaskAdjB',
    ];
    for (const name of names) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
  }

  public setImage(source: TexImageSource & { width: number; height: number; naturalWidth?: number; naturalHeight?: number }) {
    const { gl } = this;
    this.imageWidth = source.naturalWidth || source.width || 1;
    this.imageHeight = source.naturalHeight || source.height || 1;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  public render(recipe: IrisRecipe, options: RenderOptions = {}) {
    const { gl, program, uniforms } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(program);

    // Upload 4-channel 256x1 Tone Curve LUT texture
    const lutData = buildCurveLutTextureData(recipe.color.toneCurve);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.curveLutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lutData);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);

    gl.uniform1i(uniforms.uImage, 0);
    gl.uniform1i(uniforms.uCurveLut, 1);
    gl.uniform2f(uniforms.uTexelSize, 1 / Math.max(1, this.imageWidth), 1 / Math.max(1, this.imageHeight));

    gl.uniform1f(uniforms.uSplitX, options.splitX ?? -1);
    gl.uniform1i(uniforms.uShowOriginal, options.showOriginal ? 1 : 0);
    gl.uniform1i(uniforms.uHeatmapMaskIdx, options.heatmapMaskIndex ?? -1);
    gl.uniform1f(uniforms.uRotateRad, (recipe.geometry.straighten * Math.PI) / 180);

    gl.uniform1f(uniforms.uExposure, recipe.basic.exposure);
    gl.uniform1f(uniforms.uContrast, recipe.basic.contrast / 100);
    gl.uniform1f(uniforms.uHighlights, recipe.basic.highlights / 100);
    gl.uniform1f(uniforms.uShadows, recipe.basic.shadows / 100);
    gl.uniform1f(uniforms.uWhites, recipe.basic.whites / 100);
    gl.uniform1f(uniforms.uBlacks, recipe.basic.blacks / 100);
    gl.uniform1i(uniforms.uSigmoid, recipe.basic.toneRollOff === 'sigmoid' ? 1 : 0);

    gl.uniform1f(uniforms.uTemp, recipe.whiteBalance.tempShift / 100);
    gl.uniform1f(uniforms.uTint, recipe.whiteBalance.tintShift / 100);
    gl.uniform1f(uniforms.uVibrance, recipe.color.vibrance / 100);
    gl.uniform1f(uniforms.uSaturation, recipe.color.saturation / 100);

    // Pack 8-band HSL (combining explicit HSL + suppressed muddy color channels)
    const hslVec = new Float32Array(24);
    const suppressed = new Set(recipe.color.colorCleanup.suppressChannels);
    HSL_COLOR_IDS.forEach((id, idx) => {
      const ch = recipe.color.hsl[id];
      const suppressSat = suppressed.has(id) ? -0.55 : 0;
      hslVec[idx * 3 + 0] = ch.h / 100;
      hslVec[idx * 3 + 1] = Math.max(-1, Math.min(1, ch.s / 100 + suppressSat));
      hslVec[idx * 3 + 2] = ch.l / 100;
    });
    gl.uniform3fv(uniforms.uHsl, hslVec);

    const cal = recipe.color.calibration;
    gl.uniform1f(uniforms.uShadowTint, cal.shadowTint / 50);
    gl.uniform2f(uniforms.uCalRed, cal.redPrimary.h / 50, cal.redPrimary.s / 50);
    gl.uniform2f(uniforms.uCalGreen, cal.greenPrimary.h / 50, cal.greenPrimary.s / 50);
    gl.uniform2f(uniforms.uCalBlue, cal.bluePrimary.h / 50, cal.bluePrimary.s / 50);

    gl.uniform1f(uniforms.uDehaze, recipe.presence.dehaze / 100);
    gl.uniform1f(uniforms.uClarity, recipe.presence.clarity / 100);
    gl.uniform1f(uniforms.uVignette, recipe.presence.vignette / 100);
    gl.uniform1f(uniforms.uSharpening, recipe.presence.detail.sharpening / 100);
    gl.uniform1f(uniforms.uLumaDenoise, recipe.presence.detail.lumaDenoise / 100);
    gl.uniform1f(uniforms.uColorDenoise, recipe.presence.detail.colorDenoise / 100);

    // Pack up to 8 Universal Masks
    const masks = recipe.masks.slice(0, 8);
    gl.uniform1i(uniforms.uMaskCount, masks.length);
    const meta = new Float32Array(32);
    const geom = new Float32Array(32);
    const sens = new Float32Array(16);
    const adjA = new Float32Array(32);
    const adjB = new Float32Array(24);

    masks.forEach((m, i) => {
      const typeCode = m.type === 'control_point' ? 0 : m.type === 'linear_gradient' ? 1 : 2;
      meta[i * 4 + 0] = typeCode;
      meta[i * 4 + 1] = m.enabled ? 1 : 0;
      meta[i * 4 + 2] = m.invert ? 1 : 0;
      meta[i * 4 + 3] = m.geometry.feather;

      geom[i * 4 + 0] = m.geometry.x;
      geom[i * 4 + 1] = m.geometry.y;
      geom[i * 4 + 2] = m.geometry.rx;
      geom[i * 4 + 3] = m.type === 'linear_gradient' ? m.geometry.angle : m.geometry.ry;

      sens[i * 2 + 0] = m.sensitivity.chromaTolerance;
      sens[i * 2 + 1] = m.sensitivity.lumaTolerance;

      adjA[i * 4 + 0] = m.adjustments.dehaze / 100;
      adjA[i * 4 + 1] = m.adjustments.exposure;
      adjA[i * 4 + 2] = m.adjustments.contrast / 100;
      adjA[i * 4 + 3] = m.adjustments.saturation / 100;

      adjB[i * 3 + 0] = m.adjustments.tempShift / 100;
      adjB[i * 3 + 1] = m.adjustments.highlights / 100;
      adjB[i * 3 + 2] = m.adjustments.shadows / 100;
    });

    gl.uniform4fv(uniforms.uMaskMeta, meta);
    gl.uniform4fv(uniforms.uMaskGeom, geom);
    gl.uniform2fv(uniforms.uMaskSens, sens);
    gl.uniform4fv(uniforms.uMaskAdjA, adjA);
    gl.uniform3fv(uniforms.uMaskAdjB, adjB);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Computes real 256-bin RGB + Luma histogram from the currently rendered WebGL canvas */
  public computeHistogram(): HistogramData {
    const r = new Uint32Array(256);
    const g = new Uint32Array(256);
    const b = new Uint32Array(256);
    const luma = new Uint32Array(256);
    if (!this.histCtx || this.canvas.width === 0 || this.canvas.height === 0) {
      return { r, g, b, luma, pixelCount: 0, p05: 0.05, p50: 0.5, p95: 0.95, shadowClipped: false, highlightClipped: false };
    }
    const w = this.histCanvas.width;
    const h = this.histCanvas.height;
    this.histCtx.drawImage(this.canvas, 0, 0, w, h);
    const pixels = this.histCtx.getImageData(0, 0, w, h).data;
    const count = w * h;
    for (let i = 0; i < pixels.length; i += 4) {
      const rv = pixels[i];
      const gv = pixels[i + 1];
      const bv = pixels[i + 2];
      r[rv]++;
      g[gv]++;
      b[bv]++;
      const lv = Math.min(255, Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv));
      luma[lv]++;
    }

    let acc = 0;
    let p05 = 0;
    let p50 = 0.5;
    let p95 = 1;
    let got05 = false;
    let got50 = false;
    for (let i = 0; i < 256; i++) {
      acc += luma[i];
      const ratio = acc / count;
      if (!got05 && ratio >= 0.05) { p05 = i / 255; got05 = true; }
      if (!got50 && ratio >= 0.5) { p50 = i / 255; got50 = true; }
      if (ratio >= 0.95) { p95 = i / 255; break; }
    }

    return {
      r,
      g,
      b,
      luma,
      pixelCount: count,
      p05,
      p50,
      p95,
      shadowClipped: (luma[0] + luma[1]) / count > 0.025,
      highlightClipped: (luma[254] + luma[255]) / count > 0.025,
    };
  }

  public dispose() {
    const { gl } = this;
    gl.deleteTexture(this.imageTex);
    gl.deleteTexture(this.curveLutTex);
    gl.deleteProgram(this.program);
  }
}
