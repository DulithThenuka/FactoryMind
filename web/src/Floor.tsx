import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { useEffect, useRef, useState } from "react";
import {
  RotateCcw,
  Focus,
  Plus,
  Minus,
  Maximize2,
  Minimize2,
  Layers,
} from "lucide-react";
export type Machine = {
  lifecycle?: string;
  health?: number | null;
  id: number;
  line: string;
  name: string;
  status: string;
  risk: number;
  values: number[];
  history: number[][];
};
export const color: Record<string, string> = {
  Critical: "#ff616a",
  Warning: "#ffb547",
  Normal: "#39e4bc",
};
export const code = (i: number) => "M-" + String(i).padStart(3, "0");

function build(host: HTMLDivElement, select: (id: number) => void) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  const canvas = renderer.domElement;
  host.append(canvas);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-20, 20, 12, -12, 0.1, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = 1.48;
  controls.minZoom = 0.75;
  controls.maxZoom = 5;
  const reset = () => {
    camera.position.set(19, 28, 36);
    camera.zoom = 1;
    controls.target.set(0, 0.6, 0);
    camera.updateProjectionMatrix();
    controls.update();
  };
  reset();
  const marker = document.createElement("span");
  marker.className = "pin";
  host.append(marker);
  const anchor = new T.Vector3();
  const draw = () => {
    renderer.render(scene, camera);
    const p = anchor.clone().project(camera);
    marker.style.left = "clamp(64px," + (p.x + 1) * 50 + "%,calc(100% - 64px))";
    marker.hidden = Math.abs(p.x) > 1 || Math.abs(p.y) > 1;
    marker.style.top = "max(46px," + (1 - p.y) * 50 + "%)";
  };
  controls.addEventListener("change", draw);
  const observer = new ResizeObserver(() => {
    const w = host.clientWidth,
      h = host.clientHeight,
      ratio = w / h;
    const size = Math.max(11.5, 20 / ratio);
    camera.left = -size * ratio;
    camera.right = size * ratio;
    camera.top = size;
    camera.bottom = -size;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    draw();
  });
  observer.observe(host);
  scene.add(new T.HemisphereLight(0xdcefff, 0x65798f, 1.65));
  const sun = new T.DirectionalLight(0xfff9eb, 2.25);
  sun.position.set(6, 12, 4);
  scene.add(sun);
  const grid = new T.GridHelper(100, 100, 0x2d526a, 0x1c3447);
  grid.position.y = -0.83;
  grid.material.transparent = true;
  grid.material.opacity = 0.62;
  scene.add(grid);
  const rim = new T.DirectionalLight(0x6be1ff, 1.4);
  rim.position.set(-8, 4, -7);
  scene.add(rim);

  const batches = new Map<string, T.BufferGeometry[]>();
  function part(
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    round = false,
    angle = 0,
  ) {
    const g = round
      ? new T.CylinderGeometry(w / 2, w / 2, h, 16)
      : new T.BoxGeometry(w, h, d);
    g.rotateZ(angle);
    g.translate(x, y, z);
    const key = c + Number(round);
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key)!.push(g);
  }
  const steel = "#8499ac",
    white = "#e0e7eb",
    dark = "#233444",
    blue = "#167c9e",
    yellow = "#ffae32";
  part("#344655", 0, -0.39, 0, 32, 0.72, 21);
  part("#637484", 0, -0.06, 0, 31.9, 0.1, 20.9);
  for (let j = -15; j <= 15; j++) part("#495c6b", j, 0, 0, 0.019, 0.01, 21);
  for (let j = -10; j <= 10; j++) part("#495c6b", 0, 0, j, 32, 0.01, 0.019);
  for (const side of [-1, 1]) {
    part("#21c6c1", 0, -0.32, side * 10.52, 32, 0.09, 0.06);
    part("#21c6c1", side * 16.02, -0.32, 0, 0.06, 0.09, 21);
    for (let j = 0; j < 10; j++) {
      const x = side * 15.4,
        z = j * 2 - 9;
      part(yellow, x, 0.2, z, 0.13, 0.44, 0.13, true);
      part(dark, x, 0.3, z, 0.14, 0.1, 0.14, true);
      part(steel, x, 0.39, z, 0.06, 0.07, 2);
    }
  }
  const targets: T.Mesh[] = [],
    lights: T.Mesh<T.SphereGeometry, T.MeshBasicMaterial>[] = [];
  for (let row = 0; row < 5; row++) {
    const z = row * 4 - 8;
    for (const sign of [-1, 1]) {
      part(yellow, 0, 0.01, z + sign * 1.55, 30, 0.02, 0.055);
      part(steel, sign * 14.8, 1.35, z - 1.2, 0.14, 2.7, 0.14);
    }
    part(steel, 0, 2.7, z - 1.2, 0.15, 29.8, 0.15, true, Math.PI / 2);
    part(blue, 0, 2.52, z - 1.2, 0.1, 29.8, 0.1, true, Math.PI / 2);
    part(dark, 0, 0.46, z + 0.94, 29, 0.23, 0.56);
    for (let j = 0; j < 88; j++)
      part(steel, j * 0.325 - 14.2, 0.59, z + 0.94, 0.24, 0.04, 0.5);
    for (let k = 0; k < 10; k++) {
      const x = k * 2.8 - 12.6;
      part(dark, x, 0.15, z, 2.35, 0.3, 1.76);
      part(white, x, 0.54, z, 2.15, 0.59, 1.54);
      part(blue, x, 0.36, z + 0.78, 2.1, 0.18, 0.04);
      if (row === 2) {
        part(steel, x, 0.96, z, 0.86, 0.4, 1, true);
        part(yellow, x - 0.22, 1.52, z, 0.38, 1.2, 0.38, false, 0.48);
        part(yellow, x + 0.06, 2.02, z, 1.41, 0.32, 0.33, false, -0.18);
        part(dark, x + 0.7, 1.72, z, 0.22, 0.47, 0.22);
      } else if (row === 3) {
        for (const offset of [-0.5, 0.5]) {
          part(steel, x + offset, 1.35, z, 0.92, 1.35, 1, true);
          part(blue, x + offset, 1.91, z, 0.95, 0.18, 1, true);
          part(white, x + offset, 2.04, z, 0.79, 0.12, 1, true);
        }
      } else {
        const h = [1.18, 1.53, 0, 0, 0.73][row];
        part(row === 1 ? blue : white, x, 0.8 + h / 2, z, 2.1, h, 1.46);
        part(dark, x - 0.22, 0.81 + h / 2, z + 0.74, 1.29, h * 0.73, 0.06);
        part("#426479", x - 0.21, 0.84 + h / 2, z + 0.78, 1.13, h * 0.52, 0.04);
        part(steel, x - 0.21, 0.82 + h / 2, z + 0.81, 0.055, h * 0.73, 0.04);
        part(dark, x + 0.77, 1.25, z + 0.76, 0.36, 0.47, 0.15);
        part("#49d8f0", x + 0.77, 1.32, z + 0.85, 0.25, 0.18, 0.02);
        for (let j = 0; j < 5; j++)
          part(steel, x - 0.75 + j * 0.16, 0.81 + h, z, 0.085, 0.055, 0.65);
      }
      part(steel, x - 0.83, 1.5, z - 0.62, 0.065, 2.13, 0.065);
      const lamp = new T.Mesh(
        new T.SphereGeometry(0.153, 12, 8),
        new T.MeshBasicMaterial(),
      );
      lamp.position.set(x - 0.83, 2.63, z - 0.62);
      scene.add(lamp);
      lights.push(lamp);
      const box = new T.Mesh(
        new T.BoxGeometry(2.36, 2.55, 1.95),
        new T.MeshBasicMaterial({ visible: false }),
      );
      box.position.set(x, 1.26, z);
      scene.add(box);
      targets.push(box);
    }
  }
  for (const [key, list] of batches) {
    scene.add(
      new T.Mesh(
        mergeGeometries(list),
        new T.MeshStandardMaterial({ color: key.slice(0, 7) }),
      ),
    );
    list.forEach((g) => g.dispose());
  }
  const outline = new T.LineSegments(
    new T.EdgesGeometry(new T.BoxGeometry(2.55, 2.85, 2.1)),
    new T.LineBasicMaterial({ color: 0x51faff, depthTest: false }),
  );
  outline.renderOrder = 2;
  scene.add(outline);
  let start = [0, 0];
  canvas.onpointerdown = (e) => {
    start = [e.clientX, e.clientY];
  };
  canvas.onpointerup = (e) => {
    if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5) return;
    const rect = canvas.getBoundingClientRect(),
      ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) * 2) / rect.width - 1,
        1 - ((e.clientY - rect.top) * 2) / rect.height,
      ),
      camera,
    );
    const hit = ray.intersectObjects(targets)[0];
    if (hit) select(targets.indexOf(hit.object as T.Mesh) + 1);
  };
  return {
    reset,
    zoom(f: number) {
      camera.zoom = Math.min(5, Math.max(0.75, camera.zoom * f));
      camera.updateProjectionMatrix();
      draw();
    },
    focus(id: number) {
      const delta = targets[id - 1].position.clone().sub(controls.target);
      camera.position.add(delta);
      controls.target.copy(targets[id - 1].position);
      camera.zoom = 2.5;
      camera.updateProjectionMatrix();
      controls.update();
      draw();
    },

    update: (rows: Machine[], id: number) => {
      rows.forEach((r, i) => lights[i].material.color.set(color[r.status]));
      outline.position.copy(targets[id - 1].position);
      anchor.copy(outline.position);
      anchor.y += 1.7;
      marker.textContent = code(id) + " · " + rows[id - 1].status;
      marker.style.color = color[rows[id - 1].status];
      draw();
    },
    dispose: () => {
      observer.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.LineSegments) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
      grid.geometry.dispose();
      grid.material.dispose();
      marker.remove();
      renderer.dispose();
      canvas.remove();
    },
  };
}

export function Floor({
  rows,
  id,
  select,
}: {
  rows: Machine[];
  id: number;
  select: (i: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    scene = useRef<ReturnType<typeof build> | null>(null);
  const [expanded, expand] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  const [flat, setFlat] = useState(false),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    if (flat) return;
    try {
      scene.current = build(ref.current!, select);
    } catch {
      setFlat(true);
      setFailed(true);
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, [flat, select]);
  useEffect(() => scene.current?.update(rows, id), [rows, id, flat]);
  return (
    <section className={"floor" + (expanded ? " expanded" : "")}>
      <header>
        <strong>Production floor</strong>
        <div className="actions">
          <button disabled={failed} onClick={() => setFlat(!flat)}>
            <Layers size={15} />
            {flat ? "2D" : "3D"} view
          </button>
          <button
            title={expanded ? "Exit full view" : "Expand floor"}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </header>
      {!flat && (
        <div className="orbit">
          {[
            ["Zoom in", Plus, () => scene.current?.zoom(1.2)],
            ["Zoom out", Minus, () => scene.current?.zoom(1 / 1.2)],
            ["Focus selection", Focus, () => scene.current?.focus(id)],
            ["Reset view", RotateCcw, () => scene.current?.reset()],
          ].map(([label, I, fn]) => {
            const Icon = I as typeof Plus;
            return (
              <button
                key={String(label)}
                title={String(label)}
                onClick={fn as () => void}
              >
                <Icon size={16} />
              </button>
            );
          })}
        </div>
      )}
      {flat ? (
        <div className="map">
          {rows.map((m) => (
            <button
              key={m.id}
              title={code(m.id) + " · " + m.status}
              aria-label={code(m.id) + " " + m.status}
              style={{
                color: color[m.status],
                borderColor: m.id === id ? "white" : "",
              }}
              onClick={() => select(m.id)}
            >
              {m.id}
            </button>
          ))}
        </div>
      ) : (
        <div className="scene" ref={ref} />
      )}
      <footer>
        {flat
          ? "Select a machine"
          : "Drag to orbit · Scroll to zoom · Click to inspect"}{" "}
        <span className="legend">
          {Object.entries(color)
            .reverse()
            .map(([label, c]) => (
              <small key={label} style={{ color: c }}>
                ● {label}
              </small>
            ))}
        </span>
      </footer>
    </section>
  );
}
