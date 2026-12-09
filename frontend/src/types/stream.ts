export type StreamEvent =
  | { type: 'question'; data: { text: string; cached: boolean } }
  | { type: 'context'; data: { cag_cached: boolean; rag_examples: number; rag_glossary: number } }
  | { type: 'step'; data: { name: string; args: Record<string, unknown> } }
  | {
      type: 'sql_validation';
      data: { status: 'ok' | 'rejected'; raw_sql: string; safe_sql: string | null; error: string | null };
    }
  | { type: 'tool_result'; data: { name: string; rows: number; preview: string } }
  | { type: 'sql'; data: { raw: string | null; executed: string | null } }
  | { type: 'table'; data: { columns: string[]; rows: Record<string, unknown>[]; total_rows: number } }
  | { type: 'chart'; data: { spec: ChartSpec; figure: PlotlyFigure } }
  | { type: 'analysis_delta'; data: string }
  | { type: 'verification'; data: VerificationResult }
  | { type: 'answer'; data: string }
  | { type: 'metrics'; data: Metrics }
  | { type: 'error'; data: { code: string; message: string } }
  | { type: 'done'; data: Record<string, never> };

export interface ChartSpec {
  chart_type: 'bar' | 'line' | 'pie' | 'scatter' | 'none';
  x: string | null;
  y: string | null;
  title: string;
  x_label: string;
  y_label: string;
}

export interface PlotlyFigure {
  data: Record<string, unknown>[];
  layout: Record<string, unknown>;
}

export interface Metrics {
  tokens_input: number;
  tokens_output: number;
  tokens_total: number;
  elapsed_ms: number;
  model: string;
  cached: boolean;
}

export interface VerificationResult {
  verified: boolean;
  checked: number;
  matched: number;
}

export interface ContextInfo {
  cag_cached: boolean;
  rag_examples: number;
  rag_glossary: number;
}

export interface SqlValidationEvent {
  status: 'ok' | 'rejected';
  raw_sql: string;
  safe_sql: string | null;
  error: string | null;
}

export interface AgentStep {
  name: string;
  args: Record<string, unknown>;
  rows?: number;
}

export interface TablePayload {
  columns: string[];
  rows: Record<string, unknown>[];
  total_rows: number;
}

export type RunStatus = 'idle' | 'streaming' | 'done' | 'error';

export type NodeStage = 'idle' | 'active' | 'done' | 'error' | 'skipped';

export interface FlowNodesState {
  frontend: NodeStage;
  context: NodeStage;
  pgvector: NodeStage;
  sqlAgent: NodeStage;
  neonGold: NodeStage;
  charts: NodeStage;
  analyst: NodeStage;
}

export interface QueryRun {
  id: string;
  question: string;
  createdAt: string;
  status: RunStatus;
  cached: boolean;
  context: ContextInfo | null;
  steps: AgentStep[];
  validations: SqlValidationEvent[];
  sql: { raw: string | null; executed: string | null } | null;
  table: TablePayload | null;
  chart: { spec: ChartSpec; figure: PlotlyFigure } | null;
  analysisText: string;
  verification: VerificationResult | null;
  directAnswer: string | null;
  metrics: Metrics | null;
  error: { code: string; message: string } | null;
  flow: FlowNodesState;
}

export const INITIAL_FLOW: FlowNodesState = {
  frontend: 'idle',
  context: 'idle',
  pgvector: 'idle',
  sqlAgent: 'idle',
  neonGold: 'idle',
  charts: 'idle',
  analyst: 'idle',
};

export function createEmptyRun(id: string, question: string): QueryRun {
  return {
    id,
    question,
    createdAt: new Date().toISOString(),
    status: 'streaming',
    cached: false,
    context: null,
    steps: [],
    validations: [],
    sql: null,
    table: null,
    chart: null,
    analysisText: '',
    verification: null,
    directAnswer: null,
    metrics: null,
    error: null,
    flow: {
      ...INITIAL_FLOW,
      frontend: 'active',
    },
  };
}

export function reduceRunEvent(run: QueryRun, event: StreamEvent): QueryRun {
  switch (event.type) {
    case 'question':
      return {
        ...run,
        question: event.data.text || run.question,
        cached: event.data.cached,
        flow: {
          ...run.flow,
          frontend: 'done',
          context: 'active',
        },
      };

    case 'context': {
      const usedRag = event.data.rag_examples > 0 || event.data.rag_glossary > 0;
      return {
        ...run,
        context: event.data,
        flow: {
          ...run.flow,
          frontend: 'done',
          context: 'done',
          pgvector: usedRag ? 'done' : 'skipped',
          sqlAgent: 'active',
        },
      };
    }

    case 'step':
      return {
        ...run,
        steps: [...run.steps, { name: event.data.name, args: event.data.args }],
        flow: {
          ...run.flow,
          sqlAgent: 'active',
        },
      };

    case 'sql_validation': {
      const ok = event.data.status === 'ok';
      return {
        ...run,
        validations: [...run.validations, event.data],
        flow: {
          ...run.flow,
          sqlAgent: ok ? 'done' : 'error',
          neonGold: ok ? 'active' : 'error',
        },
      };
    }

    case 'tool_result': {
      const nextSteps = [...run.steps];
      if (nextSteps.length > 0) {
        nextSteps[nextSteps.length - 1] = {
          ...nextSteps[nextSteps.length - 1],
          rows: event.data.rows,
        };
      }
      return {
        ...run,
        steps: nextSteps,
        flow: {
          ...run.flow,
          sqlAgent: 'done',
          neonGold: 'done',
          charts: event.data.rows > 0 ? 'active' : 'skipped',
        },
      };
    }

    case 'sql':
      return {
        ...run,
        sql: event.data,
      };

    case 'table':
      return {
        ...run,
        table: event.data,
        flow: {
          ...run.flow,
          neonGold: 'done',
          charts: event.data.total_rows > 1 ? 'active' : 'skipped',
          analyst: event.data.total_rows > 0 ? 'active' : run.flow.analyst,
        },
      };

    case 'chart':
      return {
        ...run,
        chart: event.data,
        flow: {
          ...run.flow,
          charts: 'done',
          analyst: 'active',
        },
      };

    case 'analysis_delta':
      return {
        ...run,
        analysisText: run.analysisText + event.data,
        flow: {
          ...run.flow,
          charts: run.chart ? 'done' : run.flow.charts === 'active' ? 'skipped' : run.flow.charts,
          analyst: 'active',
        },
      };

    case 'verification':
      return {
        ...run,
        verification: event.data,
      };

    case 'answer':
      return {
        ...run,
        directAnswer: event.data,
        flow: {
          ...run.flow,
          sqlAgent: run.flow.sqlAgent === 'active' ? 'done' : run.flow.sqlAgent,
          charts: run.chart ? 'done' : 'skipped',
          analyst: 'done',
        },
      };

    case 'metrics':
      return {
        ...run,
        cached: event.data.cached || run.cached,
        metrics: event.data,
      };

    case 'error':
      return {
        ...run,
        status: 'error',
        error: event.data,
        flow: {
          ...run.flow,
          sqlAgent: run.flow.sqlAgent === 'active' ? 'error' : run.flow.sqlAgent,
          neonGold: run.flow.neonGold === 'active' ? 'error' : run.flow.neonGold,
          analyst: run.flow.analyst === 'active' ? 'error' : run.flow.analyst,
        },
      };

    case 'done':
      return {
        ...run,
        status: run.error ? 'error' : 'done',
        flow: {
          frontend: run.flow.frontend === 'active' ? 'done' : run.flow.frontend,
          context: run.flow.context === 'active' ? 'done' : run.flow.context,
          pgvector: run.flow.pgvector === 'active' ? 'done' : run.flow.pgvector,
          sqlAgent: run.flow.sqlAgent === 'active' ? 'done' : run.flow.sqlAgent,
          neonGold: run.flow.neonGold === 'active' ? 'done' : run.flow.neonGold,
          charts: run.chart ? 'done' : run.flow.charts === 'active' ? 'skipped' : run.flow.charts,
          analyst:
            run.error && run.flow.analyst === 'active'
              ? 'error'
              : run.analysisText || run.directAnswer
                ? 'done'
                : run.flow.analyst === 'active'
                  ? 'done'
                  : run.flow.analyst,
        },
      };
  }
}
