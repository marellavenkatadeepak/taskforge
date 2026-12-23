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
function node(i: number): Node {
  return {
    id: String(i),
    position: {
      x: 35 + ((i - 1) % 3) * 210,
      y: 45 + Math.floor((i - 1) / 3) * 120,
    },
    data: {
      label: "Step " + i,
      job: { name: "Step " + i, kind: "text", params: { text: "TaskForge" } },
      when: "success",
    },
  };
}
export default function Builder({
  run,
  flows,
  cancel,
}: {
  run: (n: any[]) => void;
  flows: any[];
  cancel: (j: string) => void;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([
    node(1),
    node(2),
  ]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([
    { id: "a", source: "1", target: "2" },
  ]);
  return (
    <section>
      <h3>
        Dependency graph
        <button
          onClick={() =>
            setNodes([
              ...nodes,
              node(Math.max(0, ...nodes.map((n) => Number(n.id))) + 1),
            ])
          }
        >
          Add step
        </button>
      </h3>
      <p>
        Drag a connection between ports. Double-click a step to edit its job and
        condition. Select and press Backspace to remove.
      </p>
      <div style={{ height: 310 }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={(c) => setEdges(addEdge(c, edges))}
          isValidConnection={(c) => {
            let seen = new Set<string>();
            function reaches(id: string): boolean {
              if (id === c.source) return true;
              if (seen.has(id)) return false;
              seen.add(id);
              return edges.some((e) => e.source === id && reaches(e.target));
            }
            return !reaches(c.target);
          }}
          onNodeDoubleClick={(_, n) => {
            let v = prompt(
              "Job and condition (success, failure, always)",
              JSON.stringify(n.data),
            );
            if (v)
              try {
                let d = JSON.parse(v);
                if (typeof d.job.name !== "string") throw Error();
                setNodes(
                  nodes.map((a) =>
                    a.id === n.id
                      ? { ...a, data: { ...d, label: d.job.name } }
                      : a,
                  ),
                );
              } catch {
                alert("Invalid job JSON");
              }
          }}
        >
          <Controls />
          <Background />
        </ReactFlow>
      </div>
      <button
        className="primary"
        onClick={() =>
          run(
            nodes.map((n) => ({
              id: n.id,
              job: n.data.job,
              when: n.data.when,
              needs: edges
                .filter((e) => e.target === n.id)
                .map((e) => e.source),
            })),
          )
        }
      >
        Run workflow
      </button>
      {flows.map((f) => (
        <div key={f.id} className="line">
          <code>{f.id}</code>
          {f.state}
          {f.nodes.map((n: any) => (
            <span key={n.id} className={"pill " + n.state}>
              {n.id} · {n.state}
            </span>
          ))}
          {f.state === "running" && (
            <button onClick={() => cancel(f.id)}>Cancel</button>
          )}
        </div>
      ))}
    </section>
  );
}
