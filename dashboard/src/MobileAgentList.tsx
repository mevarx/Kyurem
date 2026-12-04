import { ArrowUpRight, Network } from 'lucide-react';
import type { AgentInfo } from './api/types';
import { count } from './format';

export interface AgentMapProps {
  routes: AgentInfo[];
  selected: string;
  onSelect: (name: string) => void;
}

export function MobileAgentList({ routes, selected, onSelect }: AgentMapProps) {
  return (
    <div className="mobile-agent-map">
      <GatewayNodeSummary routes={routes} selected={selected} onSelect={onSelect} />
      <ul aria-label="Agent routes">{routes.map(agent => (
        <li key={agent.name}>
          <button className="flow-agent" type="button" aria-pressed={selected === agent.name} onClick={() => onSelect(agent.name)}>
            <span className="agent-symbol" aria-hidden="true">{agent.name.slice(0, 2).toUpperCase()}</span>
            <span className="flow-agent-label"><strong>{agent.name}</strong>
              <small>{count(agent.spans)} {agent.spans === 1 ? 'handoff' : 'handoffs'}{agent.errors ? ` · ${count(agent.errors)} ${agent.errors === 1 ? 'error' : 'errors'}` : ''}</small></span>
            <ArrowUpRight size={15} />
          </button>
        </li>
      ))}</ul>
    </div>
  );
}

function GatewayNodeSummary({ routes, selected, onSelect }: AgentMapProps) {
  return (
    <button className="flow-gateway" type="button" title="Show requests from all agents" aria-pressed={!selected} onClick={() => onSelect('')}>
      <span className="gateway-symbol"><Network size={18} /></span>
      <span><strong>Kyurem gateway</strong><small>{count(routes.length)} registered {routes.length === 1 ? 'route' : 'routes'}</small></span>
    </button>
  );
}
