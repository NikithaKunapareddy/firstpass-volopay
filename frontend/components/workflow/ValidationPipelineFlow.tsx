"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow, useNodesInitialized, useNodesState, useReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useReducedMotion } from "framer-motion";
import { Calculator, ClipboardList, FileCheck2, FileInput, Fingerprint, ShieldCheck } from "lucide-react";
import { formatStatusLabel } from "@/lib/format";
import type { ValidationFinding, ValidationRun } from "@/types";
import "./validation-flow.css";

const stages = [
  { id: "start", title: "Invoice received", icon: FileInput, at: [184, 0], checks: [], groups: [] },
  { id: "fields", title: "Identity and dates", icon: Fingerprint, at: [184, 91], checks: ["required_fields", "duplicate_detection", "date_validation", "gstin_check"], groups: ["REQUIRED_FIELDS", "DUPLICATE_CHECK", "DATE_CHECK", "GSTIN_CHECK"] },
  { id: "po", title: "Purchase order matching", icon: ClipboardList, at: [75, 196], checks: ["purchase_order_existence", "po_line_matching", "quantity_comparison", "price_comparison", "goods_receipt_comparison"], groups: ["PURCHASE_ORDER", "PO_MATCHING", "QUANTITY_CHECK", "PRICE_CHECK", "GOODS_RECEIPT"] },
  { id: "math", title: "Financial arithmetic", icon: Calculator, at: [293, 196], checks: ["invoice_arithmetic"], groups: ["ARITHMETIC"] },
  { id: "documents", title: "Document verification", icon: FileCheck2, at: [184, 300], checks: ["buyer_documents"], groups: ["BUYER_REQUIREMENTS"] },
  { id: "decision", title: "Readiness decision", icon: ShieldCheck, at: [184, 405], checks: [], groups: [] },
];
const connections = [["start", "fields"], ["fields", "po"], ["fields", "math"], ["po", "documents"], ["math", "documents"], ["documents", "decision"]];
type StageNode = Node<{ stage: (typeof stages)[number]; status: string }, "validation">;

function Step({ data, selected }: NodeProps<StageNode>) {
  const { stage, status } = data;
  const Icon = stage.icon;
  return <div className="flow-step" data-status={status} data-selected={selected}>
    {stage.id !== "start" && <Handle type="target" position={Position.Top} />}
    <span className="flow-node-icon"><Icon size={19} /></span><span><strong>{stage.title}</strong><small>{formatStatusLabel(status)}</small></span>
    {stage.id !== "decision" && <Handle type="source" position={Position.Bottom} />}
  </div>;
}
const types = { validation: Step };

function FitWorkflow({ container }: { container: React.RefObject<HTMLDivElement | null> }) {
  const initialized = useNodesInitialized();
  const { fitView } = useReactFlow();
  useEffect(() => {
    if (!initialized || !container.current) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { void fitView({ padding: .14, maxZoom: 1 }); });
    });
    observer.observe(container.current);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [initialized, fitView, container]);
  return null;
}

export function ValidationPipelineFlow({ invoiceNumber, latestRun, findings }: {
  invoiceNumber: string; latestRun: ValidationRun | null; findings: ValidationFinding[];
}) {
  const reduced = useReducedMotion();
  const canvas = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState("decision");
  const built = useMemo<StageNode[]>(() => stages.map((stage) => {
    const outcomes = stage.checks.map((check) => latestRun?.check_results?.[check]).filter(Boolean);
    const related = findings.filter((finding) => stage.groups.includes(finding.category));
    let status = "PENDING";
    if (stage.id === "start") status = "RECEIVED";
    else if (stage.id === "decision") status = latestRun?.overall_status || "PENDING";
    else if (outcomes.includes("FAILED") || related.some((item) => item.severity === "ERROR")) status = "FAILED";
    else if (outcomes.includes("WARNING") || related.some((item) => item.severity === "WARNING")) status = "WARNING";
    else if (outcomes.length && outcomes.every((value) => value === "PASSED")) status = "PASSED";
    else if (latestRun) status = "UNRECORDED";
    return { id: stage.id, type: "validation", position: { x: stage.at[0], y: stage.at[1] }, data: { stage, status } };
  }), [latestRun, findings]);
  const [nodes, setNodes, onNodesChange] = useNodesState(built);
  useEffect(() => setNodes(built), [built, setNodes]);
  const edges: Edge[] = useMemo(() => connections.map(([source, target]) => ({
    id: `${source}-${target}`, source, target, type: "smoothstep",
    animated: Boolean(latestRun && !reduced), style: { stroke: "#6089d0", strokeWidth: 1.6 },
    markerEnd: { type: MarkerType.ArrowClosed, color: "#6089d0" },
  })), [latestRun, reduced]);
  const selected = built.find((node) => node.id === active)?.data;
  const related = findings.filter((finding) => selected?.stage.groups.includes(finding.category));

  return <div className="validation-flow">
    <div className="flow-canvas" ref={canvas} aria-label="Interactive invoice validation workflow">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={types} onNodesChange={onNodesChange} minZoom={.18} fitView fitViewOptions={{ padding: .15, maxZoom: 1 }}
        onNodeClick={(_, node) => setActive(node.id)} onNodeDragStart={(_, node) => setActive(node.id)} nodesConnectable={false} deleteKeyCode={null}
        onSelectionChange={({ nodes: selection }) => { if (selection[0]) setActive(selection[0].id); }}>
        <FitWorkflow container={canvas} />
        <Background variant={BackgroundVariant.Dots} gap={17} size={1.2} color="var(--fp-line)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
    <div className="flow-detail">
      <h3>{selected?.stage.title} <span>{formatStatusLabel(selected?.status)}</span></h3>
      {selected?.stage.checks.length ? <ul>
        {selected.stage.checks.map((check) => <li key={check}>{formatStatusLabel(check)} <b>{formatStatusLabel(latestRun?.check_results?.[check] || (latestRun ? "UNRECORDED" : "PENDING"))}</b></li>)}
      </ul> : <p>{active === "start" ? invoiceNumber : latestRun ? `${latestRun.passed_checks} of ${latestRun.total_checks} checks passed in run ${latestRun.run_number}.` : "Awaiting the first validation run."}</p>}
      {related.map((finding) => <p className="flow-finding" key={finding.id}>{finding.title}</p>)}
    </div>
  </div>;
}
