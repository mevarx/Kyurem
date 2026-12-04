import { useEffect, useMemo, useRef } from 'react';
import { Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider, useNodesInitialized, useReactFlow, type Node, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import dagre from 'dagre';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight, Network } from 'lucide-react';
import type { AgentInfo } from './api/types';
import { count } from './format';

const hubId = 'gateway';
const nodeWidth = 242;
const nodeHeight = 58;

type AgentNodeData = { agent: AgentInfo; active: boolean; onSelect: (name: string) => void };
type GatewayNodeData = { total: number; onSelect: (name: string) => void };
type FlowNode = Node<AgentNodeData, 'agent'> | Node<GatewayNodeData, 'gateway'>;

import type { AgentMapProps } from './MobileAgentList';

function AgentNode({ data }: NodeProps<Node<AgentNodeData, 'agent'>>) {
  const { agent, active, onSelect } = data;
  return (
    <>
      <Handle className="map-handle" id="input" type="target" position={Position.Left} isConnectable={false} />
      <motion.button className="flow-agent nodrag nopan" type="button" aria-pressed={active} onClick={() => onSelect(agent.name)}
        whileTap={{ scale: .985 }}>
        <span className="agent-symbol" aria-hidden="true">{agent.name.slice(0, 2).toUpperCase()}</span>
        <span className="flow-agent-label"><strong title={agent.name}>{agent.name}</strong>
          <small>{count(agent.spans)} {agent.spans === 1 ? 'handoff' : 'handoffs'}{agent.errors ? ` · ${count(agent.errors)} ${agent.errors === 1 ? 'error' : 'errors'}` : ''}</small>
        </span>
        <ArrowUpRight size={15} />
      </motion.button>
    </>
  );
}

function GatewayNode({ data }: NodeProps<Node<GatewayNodeData, 'gateway'>>) {
  return (
    <>
      <button className="flow-gateway nodrag nopan" title="Show requests from all agents" onClick={() => data.onSelect('')} type="button">
        <span className="gateway-symbol"><Network size={18} /></span>
        <span><strong>Kyurem gateway</strong><small>{count(data.total)} registered {data.total === 1 ? 'route' : 'routes'}</small></span>
      </button>
      <Handle className="map-handle" id="output" type="source" position={Position.Right} isConnectable={false} />
    </>
  );
}

const nodeTypes = { gateway: GatewayNode, agent: AgentNode };

function graphFor(agents: AgentInfo[]) {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ rankdir: 'LR', nodesep: 11, ranksep: 83, marginx: 12, marginy: 10 });
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setNode(hubId, { width: nodeWidth, height: nodeHeight });
  for (const agent of agents) {
    const id = `agent:${agent.name}`;
    graph.setNode(id, { width: nodeWidth, height: nodeHeight });
    graph.setEdge(hubId, id);
  }
  dagre.layout(graph);
  return graph;
}

function FitOnResize({ nodeCount }: { nodeCount: number }) {
  const { fitView } = useReactFlow();
  const ready = useNodesInitialized();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ready || !root.current?.parentElement) return;
    const fit = () => { void fitView({ padding: .12, maxZoom: 1.08 }); };
    const observer = new ResizeObserver(fit);
    observer.observe(root.current.parentElement);
    fit();
    return () => observer.disconnect();
  }, [ready, fitView, nodeCount]);
  return <div ref={root} className="fit-observer" aria-hidden="true" />;
}

export function AgentFlow({ routes, selected, onSelect, theme }: AgentMapProps & { theme: 'light' | 'dark' }) {
  const reducedMotion = useReducedMotion();
  const graph = useMemo(() => graphFor(routes), [routes]);
  const nodeData: Array<Omit<Node<GatewayNodeData, 'gateway'>, 'position'> | Omit<Node<AgentNodeData, 'agent'>, 'position'>> = [
    { id: hubId, type: 'gateway', data: { total: routes.length, onSelect } },
    ...routes.map(agent => ({ id: `agent:${agent.name}`, type: 'agent' as const, data: { agent, active: agent.name === selected, onSelect } })),
  ];
  const nodes: FlowNode[] = nodeData.map(node => {
    const pos = graph.node(node.id);
    return { ...node, position: { x: pos.x - nodeWidth / 2, y: pos.y - nodeHeight / 2 },
      style: { width: nodeWidth, height: nodeHeight } };
  });
  const edges = routes.map(agent => ({
    id: `route:${agent.name}`, type: 'smoothstep', source: hubId, sourceHandle: 'output',
    target: `agent:${agent.name}`, targetHandle: 'input',
    animated: !reducedMotion && !!agent.spans && selected === agent.name,
    className: `map-edge ${agent.spans ? 'observed' : 'idle'}${selected === agent.name ? ' active' : ''}`,
  }));

  return (
    <div className="flow-canvas" role="group" aria-label="Kyurem gateway routes">
      <ReactFlowProvider>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} colorMode={theme}
          fitView fitViewOptions={{ padding: .12, maxZoom: 1.08 }} minZoom={.15}
          nodesDraggable={false} nodesConnectable={false} elementsSelectable={false}
          nodesFocusable={false} edgesFocusable={false} zoomOnScroll={false} preventScrolling={false}
          proOptions={{ hideAttribution: true }}>
          <Background gap={17} size={1} color="var(--map-grid)" />
          <Controls position="bottom-right" showInteractive={false} fitViewOptions={{ padding: .12, maxZoom: 1.08 }} />
          <FitOnResize nodeCount={nodes.length} />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}
