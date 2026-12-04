import type { AgentInfo, TaskStatus } from './api/types';

export type TimeWindow = '15m' | '1h' | '24h' | '7d';
export type Outcome = '' | TaskStatus;

export interface DashboardContext {
  key: string;
  range: TimeWindow;
  token: string;
  refresh: () => void;
  agents: AgentInfo[];
}
