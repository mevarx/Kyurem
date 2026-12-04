import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { apiFetch, ApiError, type QueryParams } from './client';
import type {
  AgentsResponse, CostReport, DecisionPage, Graph, IntegrationsResponse, Overview,
  Policy, Settings, TaskDetail, TaskPage,
} from './types';

type ManagementResponses = {
  agents: AgentsResponse;
  costs: CostReport;
  decisions: DecisionPage;
  graph: Graph;
  integrations: IntegrationsResponse;
  overview: Overview;
  policy: Policy;
  settings: Settings;
  tasks: TaskPage;
} & Record<`tasks/${string}`, TaskDetail>;

export async function read<Path extends keyof ManagementResponses>(
  path: Path, query: QueryParams | undefined, signal: AbortSignal,
): Promise<ManagementResponses[Path]> {
  try {
    return await apiFetch<ManagementResponses[Path]>(`/api/v1/${path}`, { query, signal });
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401 || error.status === 403) {
        throw new ApiError(error.status, 'Enter a valid management token in Settings.', error.code);
      }
      if (error.status === 404 && path.startsWith('tasks/')) {
        throw new ApiError(error.status, 'This task is no longer available in the gateway’s trace store.', error.code);
      }
    }
    throw error;
  }
}

export interface ResourceState<Data> {
  data: Data | undefined;
  error: Error | null;
  pending: boolean;
}

export function useResource<Data>(
  scope: string, key: string, load: (signal: AbortSignal) => Promise<Data>,
): ResourceState<Data> {
  const query = useQuery({
    queryKey: [scope, key],
    queryFn: ({ signal }) => load(signal),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const { data, error, isPending } = query;
  return useMemo(() => ({ data, error, pending: isPending }), [data, error, isPending]);
}
