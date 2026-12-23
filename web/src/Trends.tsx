import { useState } from "react";
import { code, type Machine } from "./Floor";
const labels = ["Temperature", "Vibration", "Power"];
export function Trends({ machine: m }: { machine: Machine }) {
  const [metric, pick] = useState(0),
    [cursor, point] = useState<number | null>(null);
  const v = m.history.map((h) => h[metric]),
    last = v.length - 1;
  const at = Math.min(cursor ?? last, last),
    low = Math.min(...v),
    hi = Math.max(...v),
    unit = ["°C", "mm/s", "kW"][metric],
    tint = ["#43e4c6", "#ffb75e", "#a29aff"][metric];
  const x = (n: number) => (n * 560) / Math.max(1, last),
    y = (n: number) => 97 - ((n - low) * 86) / (hi - low || 1);
  const points = v.map((n, i) => x(i) + "," + y(n)).join(" ");
  return (
    <>
      <header>
        <strong>Telemetry · {code(m.id)}</strong>
        <select
          aria-label="Sensor metric"
          value={metric}
          onChange={(e) => pick(+e.target.value)}
        >
          {labels.map((n, i) => (
            <option value={i} key={n}>
              {n}
            </option>
          ))}
        </select>
      </header>
      <header className="sample">
        <b style={{ color: tint }}>
          {v[at]} {unit}
        </b>
        <small>
          {cursor === null ? "Latest" : "Sample " + (at + 1)} · {low} – {hi}{" "}
          {unit}
        </small>
      </header>
      <svg
        className="series"
        viewBox="0 0 560 108"
        preserveAspectRatio="none"
        tabIndex={0}
        role="slider"
        aria-label="Inspect sensor samples"
        aria-valuemin={1}
        aria-valuemax={v.length}
        aria-valuenow={at + 1}
        aria-valuetext={v[at] + " " + unit}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          point(
            Math.max(0, Math.round(((e.clientX - r.left) / r.width) * last)),
          );
        }}
        onPointerLeave={() => point(null)}
        onBlur={() => point(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            point(
              Math.max(
                0,
                Math.min(last, at + (e.key === "ArrowLeft" ? -1 : 1)),
              ),
            );
          }
        }}
      >
        <defs>
          <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={tint} stopOpacity=".28" />
            <stop offset="1" stopColor={tint} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[12, 40, 68, 96].map((n) => (
          <path
            key={n}
            d={"M0 " + n + " H560"}
            stroke="#263542"
            strokeDasharray="4 5"
          />
        ))}
        <polygon
          points={"0,108 " + points + " " + x(last) + ",108"}
          fill="url(#fade)"
        />
        <polyline points={points} stroke={tint} strokeWidth="2" fill="none" />
        <path d={"M" + x(at) + " 0 V108"} stroke={tint} opacity=".6" />
        <circle cx={x(at)} cy={y(v[at])} r={4} fill={tint} />
      </svg>
      <footer>
        <span>{v.length} samples</span>
        <span>Latest</span>
      </footer>
    </>
  );
}
