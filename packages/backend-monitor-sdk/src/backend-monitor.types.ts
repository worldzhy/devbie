/**
 * Public configuration for the built-in backend monitor probe.
 *
 * This is business configuration (which monitor instance, which agent
 * token), therefore it is supplied by the project — through
 * BackendMonitorModule.forRoot() in Nest hosts, or directly to the
 * MonitorEventReporter constructor in framework-less ones.
 */
export interface BackendMonitorOptions {
  /** Full ingest report URL (e.g. https://monitor.example.com/backend-monitor/ingest).
   * The probe is installed only when both `endpoint` and `token` are set;
   * leave them empty to run with zero instrumentation. */
  endpoint: string;
  /**
   * MonitorInstallation report token (module-hub design §9.2), returned once
   * at installation enrollment; sent as X-Backend-Monitor-Token.
   */
  token: string;
  /** Deployment environment label (e.g. production / staging). Defaults to process.env.ENVIRONMENT. */
  env?: string;
  /** Application version label. */
  appVersion?: string;
  /** Reporting instance id. Defaults to os.hostname(). */
  instanceId?: string;
  /** Reporter family label (e.g. "newbie"); omitted from the payload when empty. */
  runtime?: string;
  /** Flush interval in milliseconds. Defaults to 5000. */
  flushIntervalMs?: number;
  /** Events of each kind sent in one ingest call. Defaults to 500. */
  maxBatchSize?: number;
  /**
   * Hard cap on the in-memory queue; when exceeded, NEW events are dropped.
   * Defaults to 2000. Bounded memory is more important than delivering every
   * event when the platform is unreachable.
   */
  maxQueueSize?: number;
}

/**
 * Maximum string lengths accepted by the backend-monitor ingest DTO
 * (mirrors @devbie/newbie backend-monitor.dto.ts). Values are truncated
 * client-side before enqueueing: one over-long field otherwise makes the
 * server reject the whole batch, losing every event shipped with it.
 */
export const MONITOR_FIELD_LIMITS = {
  requestId: 128,
  type: 200,
  message: 4096,
  cause: 4096,
  stack: 16000,
  route: 512,
  path: 2048,
  method: 10,
  ip: 64,
  userAgent: 512,
} as const;

/** A single HTTP request metric captured by the probe. */
export interface MonitoredRequestEvent {
  requestId: string;
  route: string;
  path: string;
  method: string;
  statusCode: number;
  requestAt: string;
  responseAt: string;
  ip?: string;
  userAgent?: string;
}

/** A single error captured by the probe. */
export interface MonitoredErrorEvent {
  requestId?: string;
  type: string;
  message: string;
  /** Serialized `Error.cause` chain (`Type: message <- ...`), when present. */
  cause?: string;
  stack?: string;
  route: string;
  path: string;
  method: string;
  statusCode: number;
  ip?: string;
  userAgent?: string;
  occurredAt: string;
}

/** Wire payload of the POST /backend-monitor/ingest call. */
export interface IngestPayload {
  env: string;
  instanceId: string;
  appVersion: string;
  runtime: string;
  /** Collector self-observability: events dropped by the bounded queue since start. */
  droppedEvents: number;
  /** Collector self-observability: batches abandoned after transport failures since start. */
  failedBatches: number;
  requests: MonitoredRequestEvent[];
  errors: MonitoredErrorEvent[];
}

/** Fully resolved options with defaults applied. */
export interface ResolvedBackendMonitorOptions {
  endpoint: string;
  token: string;
  env: string;
  appVersion: string;
  instanceId: string;
  runtime: string;
  flushIntervalMs: number;
  maxBatchSize: number;
  maxQueueSize: number;
}
