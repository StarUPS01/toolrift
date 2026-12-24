export type SourceFormat =
  | "mcp"
  | "openai-chat"
  | "openai-responses"
  | "anthropic"
  | "gemini"
  | "auto";

export type ConcreteSourceFormat = Exclude<SourceFormat, "auto">;

export type ProviderTarget =
  | "openai-strict"
  | "openai"
  | "anthropic"
  | "gemini"
  | "mcp"
  | "all";

export type Severity = "error" | "warn" | "info";
export type RuleSetting = Severity | "off";
export type FailOnThreshold = "error" | "warn" | "none";
export type DiffFailOnThreshold = "breaking" | "error" | "warn" | "none";

export interface JsonSchema {
  $schema?: string;
  $id?: string;
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  definitions?: Record<string, JsonSchema>;
  title?: string;
  description?: string;
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  items?: JsonSchema | JsonSchema[];
  enum?: unknown[];
  const?: unknown;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
  not?: JsonSchema;
  default?: unknown;
  format?: string;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number | boolean;
  exclusiveMaximum?: number | boolean;
  multipleOf?: number;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  propertyNames?: JsonSchema;
  patternProperties?: Record<string, JsonSchema>;
  nullable?: boolean;
  [key: string]: unknown;
}

export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface NormalizedTool {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  annotations?: ToolAnnotations;
  strict?: boolean;
  sourceFormat: ConcreteSourceFormat;
  estimatedTokens: number;
}

export interface ServerInfo {
  name?: string;
  version?: string;
  protocolVersion?: string;
}

export interface ToolCatalog {
  schemaVersion: "1.0";
  source: string;
  sourceFormat: ConcreteSourceFormat;
  serverInfo?: ServerInfo;
  generatedAt: string;
  totalTokens: number;
  tools: NormalizedTool[];
}

export interface LintFinding {
  ruleId: string;
  severity: Severity;
  toolName: string;
  path: string;
  message: string;
  suggestion?: string;
  provider?: ProviderTarget;
}

export interface RuleMeta {
  id: string;
  defaultSeverity: Severity;
  category: "provider" | "schema" | "mcp-safety" | "security" | "budget" | "routing";
  description: string;
}

export interface CheckConfig {
  providers: ProviderTarget[];
  maxToolTokens: number;
  maxTotalTokens: number;
  minDescriptionLength: number;
  similarityThreshold: number;
  failOn: FailOnThreshold;
  requireAnnotations: boolean;
  rules: Record<string, RuleSetting>;
}

export interface CheckSummary {
  errors: number;
  warnings: number;
  infos: number;
  toolCount: number;
  totalTokens: number;
  passed: boolean;
}

export interface CheckReport {
  catalog: ToolCatalog;
  config: CheckConfig;
  findings: LintFinding[];
  summary: CheckSummary;
}

export type DiffChangeKind =
  | "tool-removed"
  | "tool-added"
  | "param-removed"
  | "param-added-required"
  | "param-added-optional"
  | "param-became-required"
  | "param-became-optional"
  | "param-type-changed"
  | "enum-values-removed"
  | "enum-values-added"
  | "additional-properties-changed"
  | "annotation-weakened"
  | "annotation-strengthened"
  | "description-changed";

export type DiffImpact = "breaking" | "warn" | "non-breaking";

export interface DiffItem {
  kind: DiffChangeKind;
  impact: DiffImpact;
  toolName: string;
  path: string;
  message: string;
  before?: unknown;
  after?: unknown;
}

export interface DiffSummary {
  breaking: number;
  warnings: number;
  nonBreaking: number;
  newErrors: number;
  newWarnings: number;
  passed: boolean;
}

export interface DiffReport {
  baseSource: string;
  headSource: string;
  baseTokens: number;
  headTokens: number;
  tokenDelta: number;
  tokenDeltaPercent: number;
  baseToolCount: number;
  headToolCount: number;
  toolCountDelta: number;
  items: DiffItem[];
  newFindings: LintFinding[];
  resolvedFindingsCount: number;
  summary: DiffSummary;
}
