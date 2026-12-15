export const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;

// Unit quad positions in [0, 1] x [0, 1], top-left = (0, 0), bottom-right = (1, 1)
in vec2 a_pos;

uniform vec2 u_origSize;      // (origWidth, origHeight), e.g. (2463, 2527)
uniform vec2 u_texCoverage;   // (texWidth * binning, texHeight * binning)
uniform vec2 u_viewportSize;  // (canvasCssWidth, canvasCssHeight)
uniform vec2 u_pan;           // (panX, panY) in CSS pixels
uniform float u_zoom;         // CSS pixels per detector pixel
uniform float u_flipY;        // 0.0 = normal (y down), 1.0 = flipped vertically

out vec2 v_texCoord;

void main() {
  // Detector coordinate covered by this quad vertex
  vec2 detPos = a_pos * u_origSize;

  // Map detector coord to texture UV so binning=1 and binning=2 align identically
  v_texCoord = detPos / u_texCoverage;

  // Apply optional vertical flip in detector space
  float detY = mix(detPos.y, u_origSize.y - detPos.y, u_flipY);
  vec2 screenPos = vec2(detPos.x, detY) * u_zoom + u_pan;

  // Convert screen CSS coordinates to WebGL NDC [-1, 1]
  vec2 ndc;
  ndc.x = (screenPos.x / max(u_viewportSize.x, 1.0)) * 2.0 - 1.0;
  ndc.y = 1.0 - (screenPos.y / max(u_viewportSize.y, 1.0)) * 2.0;

  gl_Position = vec4(ndc, 0.0, 1.0);
}
`

export const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 v_texCoord;

uniform sampler2D u_dataTex;     // R32F texture with raw int32 counts
uniform sampler2D u_lutTex;      // 256x1 RGBA colormap LUT

uniform float u_min;
uniform float u_max;
uniform int u_scaleMode;         // 0 = Linear, 1 = Log, 2 = Sqrt
uniform float u_countCutoff;     // e.g. 1048574.0
uniform int u_showOverload;      // 1 = highlight >= countCutoff in red
uniform int u_showBadPixels;     // 1 = highlight -2 in cyan
uniform int u_showGaps;          // 1 = highlight -1 in gap color
uniform vec3 u_gapColor;         // Light gray for white bg, dark slate for dark bg

out vec4 outColor;

void main() {
  float val = texture(u_dataTex, v_texCoord).r;

  // 1. Special pixel masks (highest priority)
  if (val < -1.5) {
    if (u_showBadPixels == 1) {
      outColor = vec4(0.0, 0.737, 0.831, 1.0); // #00bcd4 cyan
      return;
    }
    outColor = vec4(u_gapColor, 1.0);
    return;
  }

  if (val < -0.5) {
    if (u_showGaps == 1) {
      outColor = vec4(u_gapColor, 1.0);
      return;
    }
    // Fall back to LUT at 0
    outColor = texture(u_lutTex, vec2(0.0, 0.5));
    return;
  }

  if (u_showOverload == 1 && val >= u_countCutoff) {
    outColor = vec4(0.937, 0.267, 0.267, 1.0); // #ef4444 red
    return;
  }

  // 2. Dynamic range normalization
  float t = 0.0;
  float span = max(u_max - u_min, 1e-5);
  if (u_scaleMode == 0) {
    // Linear
    t = (val - u_min) / span;
  } else if (u_scaleMode == 1) {
    // Log
    float denom = log(max(u_max - u_min, 1.0) + 1.0);
    t = log(max(val - u_min, 0.0) + 1.0) / max(denom, 1e-5);
  } else {
    // Sqrt
    t = sqrt(max(val - u_min, 0.0)) / sqrt(span);
  }

  t = clamp(t, 0.0, 1.0);

  // 3. Colormap LUT lookup
  outColor = texture(u_lutTex, vec2(t, 0.5));
}
`
