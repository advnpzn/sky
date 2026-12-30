import type { CustomLayerInterface, Map as SkyMap } from "maplibre-gl";

// The map is already a live WebGL canvas. Sample it once, then shade only
// the rectangles beneath floating controls. Text and hit targets stay in HTML.
const vertex = `#version 300 es
uniform vec2 viewport;
uniform vec4 box;
out vec2 point;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  point = (corner - .5) * box.zw;
  gl_Position = vec4(2. * (box.xy + corner * box.zw) / viewport - 1., 0., 1.);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D scene;
uniform vec2 viewport;
uniform vec4 box;
uniform float radius;
uniform float specular;
in vec2 point;
out vec4 color;
void main() {
  // Distance to the rounded contour and its outward normal, in CSS pixels.
  vec2 halfSize = box.zw * .5;
  vec2 q = abs(point) - halfSize + radius;
  vec2 arc = max(q, 0.);
  float inside = radius - length(arc) - min(max(q.x, q.y), 0.);
  if (inside < 0.) discard;
  vec2 normal = sign(point) * arc / max(.001, length(arc));
  float rim = 1. - smoothstep(0., min(15., radius * .8), inside);
  float bend = rim * min(11., radius * .46);
  vec2 uv = (box.xy + halfSize + point - normal * bend) / viewport;
  // A subtle colour split along the lip keeps the centre neutral.
  vec2 spread = normal * bend * .095 / viewport;
  vec3 field = vec3(texture(scene, uv + spread).r, texture(scene, uv).g,
                    texture(scene, uv - spread).b);
  float shine = dot(normal, vec2(-.6, .8));
  float light = pow(abs(shine), 4.) * rim * rim;
  field = mix(field, vec3(.23, .38, .61), .22 * specular * rim * (1. - rim) * 4.);
  field = mix(field, vec3(1.), light * .76 * specular);
  color = vec4(field, 1.);
}`;

function createOptics(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  if (!program) return;
  for (const [type, code] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) {
      gl.deleteProgram(program);
      return;
    }
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  const scene = gl.createTexture();
  const buffer = gl.createFramebuffer();
  function destroy() {
    gl.deleteProgram(program);
    gl.deleteFramebuffer(buffer);
    gl.deleteTexture(scene);
  }
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) || !scene || !buffer) {
    destroy();
    return;
  }
  const viewport = gl.getUniformLocation(program, "viewport");
  const box = gl.getUniformLocation(program, "box");
  const radius = gl.getUniformLocation(program, "radius");
  const specular = gl.getUniformLocation(program, "specular");
  gl.bindTexture(gl.TEXTURE_2D, scene);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  let width = 0,
    height = 0;

  return {
    destroy,
    draw(bounds: DOMRect, surfaces: HTMLElement[], intensity: number) {
      // Bound the extra texture to one pixel per CSS pixel and at most 8 MiB,
      // including on high-density phones. Never read pixels back to the CPU.
      const scale = Math.min(
        1,
        2048 / bounds.width,
        2048 / bounds.height,
        Math.sqrt(2097152 / (bounds.width * bounds.height)),
      );
      const w = Math.max(1, Math.floor(bounds.width * scale));
      const h = Math.max(1, Math.floor(bounds.height * scale));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, scene);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, buffer);
      if (width !== w || height !== h) {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          w,
          h,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null,
        );
        gl.framebufferTexture2D(
          gl.DRAW_FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          scene,
          0,
        );
        if (
          gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) !==
          gl.FRAMEBUFFER_COMPLETE
        ) {
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
          return false;
        }
        width = w;
        height = h;
      }
      gl.blitFramebuffer(
        0,
        0,
        gl.drawingBufferWidth,
        gl.drawingBufferHeight,
        0,
        0,
        w,
        h,
        gl.COLOR_BUFFER_BIT,
        gl.LINEAR,
      );
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.useProgram(program);
      gl.disable(gl.DEPTH_TEST);
      gl.uniform2f(viewport, bounds.width, bounds.height);
      gl.uniform1f(specular, intensity);
      for (const el of surfaces) {
        const rect = el.getBoundingClientRect();
        if (
          !rect.width ||
          !rect.height ||
          rect.right <= bounds.left ||
          rect.left >= bounds.right ||
          rect.bottom <= bounds.top ||
          rect.top >= bounds.bottom
        )
          continue;
        const style = getComputedStyle(el);
        if (style.visibility !== "visible" || moving(el)) continue;
        const r = Math.min(
          parseFloat(style.borderTopLeftRadius),
          rect.width / 2,
          rect.height / 2,
        );
        if (!(r > 0)) continue;
        gl.uniform4f(
          box,
          rect.left - bounds.left,
          bounds.bottom - rect.bottom,
          rect.width,
          rect.height,
        );
        gl.uniform1f(radius, r);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      return true;
    },
  };
}

const shapes = "header > .surface, .stack, .map-credit, .workspace .surface";
function moving(el: Element) {
  if (typeof CSSTransition === "undefined") return false;
  return el
    .getAnimations()
    .some(
      (a) =>
        a instanceof CSSTransition &&
        ["transform", "width", "left", "visibility"].includes(
          a.transitionProperty,
        ),
    );
}

export function mountLenses(map: SkyMap) {
  const canvas = map.getCanvas();
  const app = canvas.closest<HTMLElement>("#app")!;
  const workspace = canvas.closest<HTMLElement>(".workspace")!;
  let optics: ReturnType<typeof createOptics>;
  let surfaces: HTMLElement[] = [];
  const repaint = () => map.triggerRepaint();
  const resize = new ResizeObserver((entries) => {
    if (entries.some((e) => !moving(e.target))) repaint();
  });
  // Track only the containers that add/remove floating controls. Flight
  // list updates and scrolling must not cause extra WebGL renders.
  function measure() {
    resize.disconnect();
    surfaces = Array.from(app.querySelectorAll<HTMLElement>(shapes));
    for (const el of surfaces) resize.observe(el);
    repaint();
  }
  const layout = new MutationObserver(measure);
  const preferences = matchMedia(
    "(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)",
  );
  let unavailable = false;
  const layer: CustomLayerInterface = {
    id: "sky-glass",
    type: "custom",
    render(gl) {
      const bounds = canvas.getBoundingClientRect();
      const style = getComputedStyle(app);
      if (
        unavailable ||
        !bounds.width ||
        !bounds.height ||
        style.getPropertyValue("--veil").trim() === "100%"
      ) {
        app.removeAttribute("data-lenses");
        return;
      }
      // Initialize inside the custom render pass, where MapLibre restores
      // its GL bindings after our draw. Reuse resources on style changes.
      optics ??= createOptics(gl);
      const intensity = parseFloat(style.getPropertyValue("--specular"));
      if (!optics?.draw(bounds, surfaces, intensity)) {
        optics?.destroy();
        optics = undefined;
        unavailable = true;
      }
      app.toggleAttribute("data-lenses", !unavailable);
    },
  };
  const addLayer = () => {
    if (!map.getLayer(layer.id)) map.addLayer(layer);
  };
  function lost() {
    unavailable = false;
    optics = undefined;
    app.removeAttribute("data-lenses");
  }
  const onTransition = (event: TransitionEvent) => {
    if (event.target instanceof Element && event.target.matches(shapes))
      repaint();
  };
  map.on("style.load", addLayer);
  map.on("webglcontextlost", lost);
  preferences.addEventListener("change", repaint);
  layout.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  for (const el of [workspace, ...app.querySelectorAll(".mapWindow, .tools")])
    layout.observe(el, {
      childList: true,
      attributes: true,
      attributeFilter: ["class", "data-sheet", "data-dragging"],
    });
  const events = [
    "transitionrun",
    "transitionend",
    "transitioncancel",
  ] as const;
  for (const name of events) app.addEventListener(name, onTransition);
  measure();
  return () => {
    resize.disconnect();
    layout.disconnect();
    for (const name of events) app.removeEventListener(name, onTransition);
    preferences.removeEventListener("change", repaint);
    map.off("style.load", addLayer);
    map.off("webglcontextlost", lost);
    optics?.destroy();
    app.removeAttribute("data-lenses");
  };
}
