import { useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  addEdge,
  useNodesState,
  useEdgesState,
  Node,
  Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowRight, GitBranch, Plus, Trash2 } from "lucide-react";

type Row = Record<string, any>;
type Step = Node<{
  label: string;
  kind: string;
  input: string;
  when: string;
  source: string;
  field: string;
}>;
const fields: Record<string, string> = {
  text: "text",
  json: "data",
  batch: "values",
  aggregate: "values",
  csv: "text",
  report: "text",
  pdf: "text",
  thumbnail: "file",
  checksum: "file",
};
const outputs: Record<string, string[]> = {
  text: ["words", "characters", "common"],
  aggregate: ["count", "mean", "total"],
  csv: ["rows", "columns"],
  json: ["canonical"],
  report: ["markdown"],
  pdf: ["pdf"],
  thumbnail: ["png"],
  checksum: ["sha256"],
  demo: ["ok"],
  batch: [],
};
function createStep(
  i: number,
  kind = "text",
  params: Row = { text: "TaskForge" },
  title = "Step " + i,
): Step {
  return {
    id: String(i),
    position: {
      x: 30 + ((i - 1) % 3) * 190,
      y: 35 + Math.floor((i - 1) / 3) * 115,
    },
    data: {
      label: title,
      kind,
      input: JSON.stringify(params),
      when: "success",
      source: "",
      field: "",
    },
  };
}
function template(): Step[] {
  const source = createStep(
    1,
    "batch",
    { values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
    "Batch totals",
  );
  const target = createStep(
    2,
    "aggregate",
    { values: [0] },
    "Aggregate totals",
  );
  target.data.source = "1";
  return [source, target];
}
const initial: Edge[] = [
  { id: "1-2", source: "1", target: "2", animated: true },
];
export default function Builder({
  run,
  flows,
  cancel,
  inspect,
  samples,
  working,
}: {
  run: (n: any[]) => void;
  flows: Row[];
  cancel: (id: string) => void;
  inspect: (id: string) => void;
  samples: Row;
  working: boolean;
}) {
  const [nodes, setNodes, changeNodes] = useNodesState<Step>(template());
  const [edges, setEdges, changeEdges] = useEdgesState<Edge>(initial);
  const [selected, choose] = useState("2");
  const [error, setError] = useState("");
  const current = nodes.find((n) => n.id === selected) ?? nodes[0];
  const parents = (id: string) =>
    edges.filter((e) => e.target === id).map((e) => e.source);
  const inputs = nodes.filter((n) => parents(current?.id).includes(n.id));
  const source = inputs.find((n) => n.id === current?.data.source);
  function patch(data: Partial<Step["data"]>) {
    setError("");
    setNodes((ns) =>
      ns.map((n) =>
        n.id === current.id ? { ...n, data: { ...n.data, ...data } } : n,
      ),
    );
  }
  function valid(source: string, target: string) {
    const seen = new Set<string>();
    function reaches(id: string): boolean {
      if (source === id) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return edges.some((e) => e.source === id && reaches(e.target));
    }
    return !reaches(target) && !parents(target).includes(source);
  }
  function disconnect(source: string, target: string) {
    setEdges((es) =>
      es.filter((e) => e.source !== source || e.target !== target),
    );
    if (current.data.source === source) patch({ source: "", field: "" });
  }
  function execute() {
    try {
      const steps = nodes.map((n) => {
        const { label, kind, when, source, field, input } = n.data;
        const needs = parents(n.id);
        if (!label.trim()) throw Error("Name step " + n.id);
        if (when === "failure" && !needs.length)
          throw Error(label + " needs a dependency for the failure condition.");
        if (source && !needs.includes(source))
          throw Error(
            label +
              " lost a bound input. Choose a new input or switch to fixed parameters.",
          );
        const bindings = source
          ? { [fields[kind]]: { node: source, field } }
          : {};
        let params;
        try {
          params = JSON.parse(input);
          if (!params || Array.isArray(params) || typeof params !== "object")
            throw Error();
        } catch {
          throw Error("Enter a JSON object for " + label);
        }
        return {
          id: n.id,
          job: { name: label.trim(), kind, params },
          needs,
          when,
          bindings,
        };
      });
      setError("");
      run(steps);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <section>
        <h3>
          Dependency graph{" "}
          <button
            disabled={nodes.length >= 50}
            onClick={() => {
              const next = createStep(
                Math.max(0, ...nodes.map((n) => Number(n.id))) + 1,
              );
              setNodes([...nodes, next]);
              choose(next.id);
            }}
          >
            <Plus size={16} />
            Add step
          </button>
        </h3>
        <p>
          Choose a step to edit its job. Connect the ports or use the dependency
          checkboxes. The starting workflow sums two batches and sends the
          totals to the next step.
        </p>
        <div className="editor">
          <div className="canvas">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={changeNodes}
              onEdgesChange={changeEdges}
              onConnect={(c) =>
                setEdges((es) => addEdge({ ...c, animated: true }, es))
              }
              onNodeClick={(_, n) => choose(n.id)}
              isValidConnection={(c) => valid(c.source, c.target)}
              fitView
              fitViewOptions={{ maxZoom: 1.15, padding: 0.2 }}
              deleteKeyCode={null}
            >
              <Controls />
              <Background />
            </ReactFlow>
          </div>
          {current && (
            <div className="formGrid">
              <label>
                Edit step
                <select
                  aria-label="Edit step"
                  value={current.id}
                  onChange={(e) => choose(e.target.value)}
                >
                  {nodes.map((n) => (
                    <option value={n.id} key={n.id}>
                      {n.id} · {n.data.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="line">
                <label>
                  Step name
                  <input
                    maxLength={100}
                    value={current.data.label}
                    onChange={(e) => patch({ label: e.target.value })}
                  />
                </label>
                <label>
                  Handler
                  <select
                    value={current.data.kind}
                    onChange={(e) =>
                      patch({
                        kind: e.target.value,
                        input: JSON.stringify(samples[e.target.value]),
                        source: "",
                        field: "",
                      })
                    }
                  >
                    {Object.keys(samples).map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
              </div>
              {nodes.length > 1 && (
                <fieldset>
                  <legend>Wait for</legend>
                  <div className="line">
                    {nodes
                      .filter((n) => n.id !== current.id)
                      .map((n) => {
                        const checked = parents(current.id).includes(n.id);
                        return (
                          <label className="line" key={n.id}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!checked && !valid(n.id, current.id)}
                              onChange={() =>
                                checked
                                  ? disconnect(n.id, current.id)
                                  : setEdges((es) =>
                                      addEdge(
                                        {
                                          id: n.id + "-" + current.id,
                                          source: n.id,
                                          target: current.id,
                                          animated: true,
                                        },
                                        es,
                                      ),
                                    )
                              }
                            />
                            {n.data.label}
                          </label>
                        );
                      })}
                  </div>
                </fieldset>
              )}
              <label>
                Run condition
                <select
                  value={current.data.when}
                  onChange={(e) => patch({ when: e.target.value })}
                >
                  <option value="success">Every dependency succeeds</option>
                  <option value="failure" disabled={!inputs.length}>
                    Any dependency fails
                  </option>
                  <option value="always">After all dependencies finish</option>
                </select>
              </label>
              {fields[current.data.kind] && (
                <label>
                  Source for {fields[current.data.kind]}
                  <select
                    value={current.data.source}
                    onChange={(e) =>
                      patch({ source: e.target.value, field: "" })
                    }
                  >
                    <option value="">Fixed parameters</option>
                    {inputs.map((n) => (
                      <option value={n.id} key={n.id}>
                        {n.data.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {source && (
                <label>
                  Result field
                  <select
                    value={current.data.field}
                    onChange={(e) => patch({ field: e.target.value })}
                  >
                    <option value="">Entire result</option>
                    {outputs[source.data.kind]?.map((field) => (
                      <option key={field}>{field}</option>
                    ))}
                  </select>
                </label>
              )}
              {current.data.source && !source && (
                <p role="alert">
                  Bound step is missing. Reconnect it or choose fixed
                  parameters.
                </p>
              )}
              {source ? (
                <p>
                  At execution, the selected result replaces{" "}
                  <code>{fields[current.data.kind]}</code>. The result must
                  match the input type expected by this handler.
                </p>
              ) : (
                <label>
                  JSON parameters
                  <textarea
                    value={current.data.input}
                    onChange={(e) => patch({ input: e.target.value })}
                  />
                </label>
              )}
              <button
                onClick={() => {
                  const id = current.id;
                  const rest = nodes.filter((n) => n.id !== id);
                  setNodes(rest);
                  choose(rest[0]?.id || "");
                  setEdges((es) =>
                    es.filter((e) => e.source !== id && e.target !== id),
                  );
                }}
              >
                <Trash2 size={15} />
                Remove step
              </button>
            </div>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="line">
          <button
            className="primary"
            onClick={execute}
            disabled={!nodes.length || working}
          >
            <GitBranch size={16} />
            Run workflow
          </button>
          <button
            onClick={() => {
              if (confirm("Replace the current graph with the example?")) {
                setNodes(template());
                setEdges(initial);
                choose("2");
                setError("");
              }
            }}
          >
            Restore example
          </button>
        </div>
      </section>
      <section>
        <h3>Run history</h3>
        {!flows.length && <p>Run a graph to inspect its progress.</p>}
        {flows.map((f) => {
          const finished = f.nodes.filter((n: Row) =>
            [
              "cancelled",
              "skipped",
              "dead_letter",
              "completed",
              "failed",
              "binding_failed",
            ].includes(n.state),
          ).length;
          return (
            <div className="run" key={f.id}>
              <div className="line">
                <code>{f.id}</code>
                <b className={f.state}>{f.state}</b>
                <progress
                  value={finished}
                  max={f.nodes.length}
                  aria-label="Steps finished"
                />
                {finished} / {f.nodes.length} steps
                {f.state === "running" && (
                  <button onClick={() => cancel(f.id)}>Cancel</button>
                )}
              </div>
              <div className="line">
                {f.nodes.map((n: Row) => (
                  <div className="line" key={n.id}>
                    {n.needs?.length > 0 && (
                      <>
                        <code>{n.needs.join(", ")}</code>
                        <ArrowRight size={14} />
                      </>
                    )}
                    {n.error && <p className="bad">{n.error}</p>}
                    {n.job ? (
                      <button
                        className={"pill " + n.state}
                        onClick={() => inspect(n.job)}
                      >
                        {n.id} · {n.state} ↗
                      </button>
                    ) : (
                      <span className={"pill " + n.state}>
                        {n.id} · {n.state}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </section>
    </>
  );
}
