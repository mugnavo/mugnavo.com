import { MARK_BASE, MARK_LEFT, MARK_RIGHT, MARK_TOP } from "#/lib/mark.ts";

type Point = [x: number, y: number];

const radians = (degrees: number) => (degrees * Math.PI) / 180;

const PITCH = radians(9);
const YAW = radians(-13);
const POINTER_TURN = radians(5);
const SETTLE_SECONDS = 2.8;

// In drawing units; smaller exaggerates the perspective
const DISTANCE = 120;
const NEAR = DISTANCE * 0.85;

const CENTER_X = (MARK_LEFT + MARK_RIGHT) / 2;
const CENTER_Y = (MARK_TOP + MARK_BASE) / 2;

const ease = (value: number) => {
  const t = Math.min(Math.max(value, 0), 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

function arcPoints(cx: number, cy: number, radius: number, start: number, sweep: number) {
  const steps = Math.ceil(Math.abs(sweep) / radians(6));
  return Array.from({ length: steps }, (_, index): Point => {
    const angle = start + (sweep * (index + 1)) / steps;
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  });
}

// Handles only the commands the mark uses: lines and circular arcs. Sampling the path with
// `getPointAtLength` instead freezes the page for about a second.
function readPath(d: string): Point[][] {
  const outlines: Point[][] = [];
  let outline: Point[] = [];
  let x = 0;
  let y = 0;
  for (const [, command, args] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const values = (args.match(/-?[\d.]+/g) ?? []).map(Number);
    const relative = command === command.toLowerCase();
    const kind = command.toLowerCase();
    if (kind === "z") {
      [x, y] = outline[0];
      continue;
    }
    if (kind === "m") {
      outline = [];
      outlines.push(outline);
    }
    const size = kind === "a" ? 7 : kind === "h" ? 1 : 2;
    for (let index = 0; index < values.length; index += size) {
      const [fromX, fromY] = [x, y];
      const step = values.slice(index, index + size);
      if (kind === "h") {
        x = step[0] + (relative ? fromX : 0);
      } else {
        x = step[size - 2] + (relative ? fromX : 0);
        y = step[size - 1] + (relative ? fromY : 0);
      }
      if (kind !== "a") {
        outline.push([x, y]);
        continue;
      }
      const [radius, , , large, clockwise] = step;
      const [halfX, halfY] = [(fromX - x) / 2, (fromY - y) / 2];
      const half = Math.hypot(halfX, halfY);
      const offset =
        (Math.sqrt(Math.max(radius ** 2 - half ** 2, 0)) / half) * (large === clockwise ? -1 : 1);
      const cx = (fromX + x) / 2 + offset * halfY;
      const cy = (fromY + y) / 2 - offset * halfX;
      const start = Math.atan2(fromY - cy, fromX - cx);
      let sweep = Math.atan2(y - cy, x - cx) - start;
      if (clockwise && sweep < 0) sweep += Math.PI * 2;
      if (!clockwise && sweep > 0) sweep -= Math.PI * 2;
      outline.push(...arcPoints(cx, cy, radius, start, sweep));
    }
  }
  return outlines;
}

function readOutlines(shape: SVGGeometryElement): Point[][] {
  if (shape instanceof SVGLineElement) {
    const { x1, y1, x2, y2 } = shape;
    return [
      [
        [x1.baseVal.value, y1.baseVal.value],
        [x2.baseVal.value, y2.baseVal.value],
      ],
    ];
  }
  if (shape instanceof SVGPolylineElement) {
    return [Array.from(shape.points, ({ x, y }): Point => [x, y])];
  }
  if (shape instanceof SVGCircleElement) {
    const { cx, cy, r } = shape;
    const points = arcPoints(cx.baseVal.value, cy.baseVal.value, r.baseVal.value, 0, Math.PI * 2);
    return [[points[points.length - 1], ...points]];
  }
  const move = shape.transform.baseVal.consolidate()?.matrix;
  return readPath(shape.getAttribute("d") ?? "").map((points) =>
    points.map(([x, y]): Point => [x + (move?.e ?? 0), y + (move?.f ?? 0)]),
  );
}

// Points are projected by hand because Chrome blurs an SVG this large under a CSS 3D transform
export function mountMarkTilt(svg: SVGSVGElement) {
  const box = svg.viewBox.baseVal;
  const eyeX = box.x + box.width / 2;
  const eyeY = box.y + box.height / 2;

  // Circles don't stay circles in perspective, so every shape becomes a path
  const shapes = Array.from(
    svg.querySelectorAll<SVGGeometryElement>("line, polyline, circle, path"),
    (shape) => {
      const outlines = readOutlines(shape);
      const path = shape instanceof SVGPathElement ? shape : createPath(shape);
      if (path === shape) {
        // Keeps the dashes evenly spaced while the outline changes length on screen
        if (!path.hasAttribute("pathLength")) {
          path.setAttribute("pathLength", String(path.getTotalLength()));
        }
        path.removeAttribute("transform");
      } else {
        shape.replaceWith(path);
      }
      return { path, outlines, closed: path === shape };
    },
  );
  const labels = Array.from(svg.querySelectorAll("text"), (element) => ({
    element,
    x: element.x.baseVal[0].value,
    y: element.y.baseVal[0].value,
    rotation: element.getAttribute("transform") ?? "",
  }));

  const draw = (pitch: number, yaw: number) => {
    const [sinPitch, cosPitch] = [Math.sin(pitch), Math.cos(pitch)];
    const [sinYaw, cosYaw] = [Math.sin(yaw), Math.cos(yaw)];
    const depthAt = ([x, y]: Point) =>
      (y - CENTER_Y) * sinPitch - (x - CENTER_X) * sinYaw * cosPitch;
    const project = (point: Point): Point => {
      const x = (point[0] - CENTER_X) * cosYaw;
      const y = (point[1] - CENTER_Y) * cosPitch + (point[0] - CENTER_X) * sinYaw * sinPitch;
      const scale = DISTANCE / (DISTANCE - depthAt(point));
      return [eyeX + (CENTER_X + x - eyeX) * scale, eyeY + (CENTER_Y + y - eyeY) * scale];
    };
    // The guides are long enough to reach behind the viewer, where projection breaks down
    const clip = (point: Point, other: Point): Point => {
      const depth = depthAt(point);
      if (depth <= NEAR) return point;
      const t = (depth - NEAR) / (depth - depthAt(other));
      return [point[0] + (other[0] - point[0]) * t, point[1] + (other[1] - point[1]) * t];
    };

    for (const { path, outlines, closed } of shapes) {
      const d = outlines.map((points) => {
        const visible =
          points.length === 2 ? [clip(points[0], points[1]), clip(points[1], points[0])] : points;
        const line = visible.map((point) => {
          const [x, y] = project(point);
          return `${x.toFixed(3)} ${y.toFixed(3)}`;
        });
        return `M${line.join("L")}${closed ? "Z" : ""}`;
      });
      path.setAttribute("d", d.join(""));
    }
    for (const { element, x, y, rotation } of labels) {
      const [toX, toY] = project([x, y]);
      element.setAttribute("transform", `translate(${toX - x} ${toY - y}) ${rotation}`);
    }
  };

  // The new paths are empty until drawn, so fill them before the browser paints
  draw(0, 0);

  const pointer = { x: 0, y: 0 };
  const turn = { x: 0, y: 0 };
  let elapsed = 0;
  let previous: number | undefined;
  let frame = 0;
  let visible = false;

  const animate = (now: number) => {
    // Capped so returning to the tab doesn't skip ahead
    const delta = Math.min((now - (previous ?? now)) / 1000, 0.1);
    previous = now;
    elapsed += delta;

    const follow = 1 - Math.exp(-2.5 * delta);
    turn.x += (pointer.x - turn.x) * follow;
    turn.y += (pointer.y - turn.y) * follow;
    const tilt =
      ease(elapsed / SETTLE_SECONDS) * (1 - ease(window.scrollY / (svg.clientHeight * 0.9)));
    draw((PITCH - turn.y * POINTER_TURN) * tilt, (YAW + turn.x * POINTER_TURN) * tilt);

    const settled =
      elapsed >= SETTLE_SECONDS && Math.hypot(pointer.x - turn.x, pointer.y - turn.y) < 0.001;
    frame = settled ? 0 : requestAnimationFrame(animate);
  };
  const wake = () => {
    if (!visible || frame) return;
    previous = undefined;
    frame = requestAnimationFrame(animate);
  };
  const pause = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

  const controller = new AbortController();
  const { signal } = controller;
  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "mouse") return;
      pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
      wake();
    },
    { signal },
  );
  window.addEventListener("scroll", wake, { passive: true, signal });

  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wake();
    else pause();
  });
  visibility.observe(svg);

  return () => {
    controller.abort();
    visibility.disconnect();
    pause();
  };
}

function createPath(shape: SVGGeometryElement) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  for (const name of ["stroke", "stroke-width", "vector-effect", "fill"]) {
    path.setAttribute(name, shape.getAttribute(name) ?? "");
  }
  return path;
}
