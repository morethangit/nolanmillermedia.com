import { useRef, useState } from "react";
import { beatsPerBar } from "./model/grid";
import type { Project } from "./model/types";
import { useStore } from "./store";

const OPEN_KEY = "cuesketch.analysisOpen";
const SIGNATURES: [number, number][] = [
  [4, 4],
  [3, 4],
  [6, 8],
  [12, 8],
  [2, 4],
];

function confidenceWord(c: number) {
  return c >= 0.5 ? "high" : c >= 0.25 ? "medium" : "low";
}

export function AnalysisPanel(props: {
  project: Project;
  onTapTempo: () => void;
}) {
  const { project: p } = props;
  const analyzing = useStore((s) => s.analyzing);
  const st = useStore.getState();
  const fileRef = useRef<HTMLInputElement>(null);
  const a = p.analysis;
  const compound = p.timeSignature[1] === 8 && p.timeSignature[0] % 3 === 0;
  const unaccepted = p.sections.filter((s) => !s.accepted).length;
  const sug = a?.suggestedSections?.length ?? 0;
  const [userOpen, setUserOpen] = useState(
    () => localStorage.getItem(OPEN_KEY) === "open",
  );
  // Folded to one line once there's a result to show; open by itself while analysing or with suggestions to accept.
  const forced = !!analyzing || !a || unaccepted > 0;
  const open = forced || userOpen;
  const toggle = () => {
    localStorage.setItem(OPEN_KEY, userOpen ? "closed" : "open");
    setUserOpen(!userOpen);
  };
  const usingSuggestions =
    sug > 0 &&
    p.sections.length === sug &&
    p.sections.every((s, i) => s.group === a!.suggestedSections![i]!.group);

  return (
    <section
      className={`analysis ${open ? "" : "folded"}`}
      aria-label="Analysis"
    >
      <button
        className="an-head"
        aria-expanded={open}
        onClick={toggle}
        disabled={forced}
        title={
          forced ? undefined : open ? "Fold away" : "Grid, tempo and key tools"
        }
      >
        <span>Tempo and key</span>
        {a && !analyzing && (
          <span className="an-sum small">
            <strong data-testid="bpm">
              {a.bpm > 0 ? a.bpm.toFixed(1) : "—"}
            </strong>{" "}
            BPM · <span data-testid="key">{a.key ?? "—"}</span> ·{" "}
            {p.timeSignature.join("/")}
          </span>
        )}
        {!forced && (
          <span className="muted small" aria-hidden>
            {open ? "▾" : "▸"}
          </span>
        )}
      </button>
      {!open ? null : analyzing ? (
        <div className="progress-row" role="status">
          <div className="bar" aria-hidden>
            <span
              style={{ width: `${Math.round(analyzing.fraction * 100)}%` }}
            />
          </div>
          <span className="small">{analyzing.stage}…</span>
          <button className="btn small" onClick={st.cancelAnalysis}>
            Cancel
          </button>
        </div>
      ) : !a ? (
        <div className="row">
          <span className="muted small">Not analysed yet.</span>
          <button className="btn small primary" onClick={() => st.analyze()}>
            Analyse
          </button>
        </div>
      ) : (
        <>
          <div className="row tempo-row">
            <strong className="big-num">
              {a.bpm > 0 ? a.bpm.toFixed(1) : "—"}
            </strong>
            <span className="muted small">
              BPM ·{" "}
              {a.engine === "manual"
                ? "tapped"
                : a.engine === "allin1"
                  ? "from allin1"
                  : `detected, ${confidenceWord(a.bpmConfidence)} confidence`}
            </span>
          </div>
          {a.bpm > 0 && (
            <div className="row" aria-label="Tempo alternatives">
              <span className="muted small">Feels like:</span>
              <button
                className="btn small"
                onClick={() => st.setTempo("half")}
                title="Halve the tempo"
              >
                ½ → {(a.bpm / 2).toFixed(1)}
              </button>
              <button
                className="btn small"
                onClick={() => st.setTempo("double")}
                title="Double the tempo"
              >
                ×2 → {(a.bpm * 2).toFixed(1)}
              </button>
              {compound && (
                <>
                  <button
                    className="btn small"
                    onClick={() => st.setTempo("third")}
                  >
                    ÷3 → {(a.bpm / 3).toFixed(1)}
                  </button>
                  <button
                    className="btn small"
                    onClick={() => st.setTempo("triple")}
                  >
                    ×3 → {(a.bpm * 3).toFixed(1)}
                  </button>
                </>
              )}
            </div>
          )}
          <div className="row">
            <label className="row">
              <span className="label">Key</span>
              <strong>{a.key ?? "—"}</strong>
            </label>
            <label className="row">
              <span className="label">Time</span>
              <select
                className="input sig"
                value={p.timeSignature.join("/")}
                onChange={(e) =>
                  st.setTimeSignature(
                    e.target.value.split("/").map(Number) as [number, number],
                  )
                }
                aria-label="Time signature"
              >
                {SIGNATURES.map((ts) => (
                  <option key={ts.join("/")} value={ts.join("/")}>
                    {ts.join("/")}
                  </option>
                ))}
              </select>
            </label>
            <span className="muted small">
              {beatsPerBar(p.timeSignature)} beats per bar
            </span>
          </div>
          <div className="row">
            <button
              className="btn small primary"
              onClick={() => st.setBeatOne()}
              disabled={!a.beats.length}
              title="Move the playhead to the first beat of a bar, then press this"
            >
              Beat 1 is here
            </button>
            <button
              className="btn small"
              onClick={() => st.nudgeGrid(-0.01)}
              disabled={!a.beats.length}
              aria-label="Move grid 10 ms earlier"
            >
              ← 10 ms
            </button>
            <button
              className="btn small"
              onClick={() => st.nudgeGrid(0.01)}
              disabled={!a.beats.length}
              aria-label="Move grid 10 ms later"
            >
              10 ms →
            </button>
          </div>
          {unaccepted > 0 && (
            <div className="suggest">
              <span className="small">
                {unaccepted} suggested section{unaccepted > 1 ? "s" : ""}{" "}
                (dashed). Matching colours are likely repeats: tap one and give
                it a type.
              </span>
              <button
                className="btn small primary"
                onClick={st.acceptAllSections}
              >
                Accept all
              </button>
            </div>
          )}
          {sug > 0 && !usingSuggestions && unaccepted === 0 && (
            <button
              className="btn small"
              onClick={() =>
                confirm(
                  "Replace your sections with the suggested ones? (Undo brings yours back.)",
                ) && st.applySuggestions()
              }
            >
              Use the {sug} suggested sections instead
            </button>
          )}
        </>
      )}
      {open && (
        <div className="row">
          <button className="btn small" onClick={props.onTapTempo}>
            Tap tempo…
          </button>
          {a && !analyzing && (
            <button className="btn small" onClick={() => st.analyze()}>
              Re-analyse
            </button>
          )}
          <button
            className="btn small"
            onClick={() => fileRef.current?.click()}
            title="JSON from the allin1 analyzer run on a computer"
          >
            Import allin1…
          </button>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        hidden
        data-testid="allin1-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void st.importAllin1(f);
        }}
      />
    </section>
  );
}
