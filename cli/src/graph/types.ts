export type NodeKind = 'behavior' | 'test' | 'endpoint' | 'function' | 'table'

export type EdgeKind =
  | 'calls'
  | 'tests'
  | 'handles'
  | 'middleware'
  | 'reads'
  | 'writes'
  | 'verifies'
  | 'matches-step'

export type EdgeProvenance =
  | 'static'
  | 'static-http'
  | 'observed-runtime-http'
  | 'gherkin-match'

export type SourceScope = 'application' | 'test' | 'tooling'

export interface FunctionNode {
  id: string
  kind: 'function'
  name: string
  file: string
  line: number
  endLine: number
  exported: boolean
  scope: SourceScope
  signature?: string
}

export interface TestNode {
  id: string
  kind: 'test'
  name: string
  suite: string[]
  file: string
  line: number
  endLine: number
  framework: 'test-block' | 'cucumber-step'
  stepKeyword?: 'Given' | 'When' | 'Then'
  stepPattern?: string
}

export interface EndpointNode {
  id: string
  kind: 'endpoint'
  method: string
  path: string
  file: string
  line: number
  endLine: number
}

export interface TableColumn {
  name: string
  type: string
  optional: boolean
  isId: boolean
  isList: boolean
}

export interface TableForeignKey {
  columns: string[]
  toTable: string
  toColumns: string[]
  onDelete?: string
}

export interface TableNode {
  id: string
  kind: 'table'
  name: string
  file: string
  line: number
  columns: TableColumn[]
  foreignKeys: TableForeignKey[]
}

export interface BehaviorStep {
  keyword: string
  text: string
  line: number
}

export interface BehaviorNode {
  id: string
  kind: 'behavior'
  feature: string
  rule?: string
  scenario: string
  file: string
  line: number
  tags: string[]
  steps: BehaviorStep[]
}

export type GraphNode =
  | FunctionNode
  | TestNode
  | EndpointNode
  | TableNode
  | BehaviorNode

export interface GraphEdge {
  from: string
  to: string
  kind: EdgeKind
  provenance: EdgeProvenance
  file?: string
  line?: number
  detail?: string
  columns?: string[]
  fullRow?: boolean
}

export interface RuntimeEdgeFile {
  version: 1
  generatedAt?: string
  scenarios: {
    feature: string
    scenario: string
    requests: {
      method: string
      path: string
      status?: number
    }[]
  }[]
}

export interface RuntimeEdgesStaleInfo {
  runtimeEdgesMtimeMs: number
  newestFeatureFile: string
  newestFeatureMtimeMs: number
}

export interface GraphStats {
  files: number
  functions: number
  tests: number
  endpoints: number
  tables: number
  behaviors: number
  edges: number
  hasRuntimeEdges: boolean
  runtimeEdgesStale?: RuntimeEdgesStaleInfo
}

export interface SourceSpecGraph {
  version: 1
  appRoot: string
  generatedAt: string
  fingerprint: string
  stats: GraphStats
  nodes: Record<string, GraphNode>
  edges: GraphEdge[]
}
