// Optional local, aggregate tool-use counters. No arguments, responses, actor
// identifiers, account identifiers, credentials, or per-call log entries.
export function createToolUsageMetrics(knownNames) {
  const known = new Set(knownNames);
  const counters = new Map();
  return {
    record(name, protocolError = false) {
      const key = known.has(name) ? name : "__unknown__";
      const current = counters.get(key) || {calls:0,protocol_errors:0};
      current.calls++;
      if (protocolError) current.protocol_errors++;
      counters.set(key,current);
    },
    drain() {
      const result = [...counters.entries()].sort(([a],[b])=>a.localeCompare(b))
        .map(([tool,counts])=>({tool,...counts}));
      counters.clear();
      return result;
    }
  };
}

export function parseMetricsInterval(value) {
  if (value === undefined || value === "" || value === "0") return 0;
  if (!/^\d+$/.test(value) || Number(value)<60 || Number(value)>86400)
    throw new Error("MCP_TOOL_METRICS_INTERVAL_SECONDS must be 0 or an integer from 60 to 86400");
  return Number(value);
}
export function startToolUsageMetrics(knownNames, interval, log=console.info) {
  if (!interval) return null;
  const metrics = createToolUsageMetrics(knownNames);
  const timer = setInterval(()=>{
    const counts = metrics.drain();
    if (counts.length) log("[mcp-tool-usage] "+JSON.stringify({interval_seconds:interval,counts}));
  },interval*1000);
  timer.unref();
  return metrics;
}

// Only the public MCP call boundary counts; nested domain calls are excluded.
export async function observeToolCall(metrics,name,invoke) {
  if (!metrics) return invoke();
  let failed=true;
  try {
    const result=await invoke();
    failed=result?.isError===true;
    return result;
  } finally { metrics.record(name,failed); }
}
