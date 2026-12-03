# Optional MCP tool usage metrics

Disabled by default. Set `MCP_TOOL_METRICS_INTERVAL_SECONDS=3600` in the
MCP service environment to emit one aggregate record per nonempty interval.
Valid intervals are 60–86400 seconds; zero disables metrics. Restart the
service to change the interval.

Each record contains only known tool names, call counts and MCP protocol
error counts. Unknown names collapse into a fixed bucket. No arguments,
responses, user identifiers, character identifiers, credentials, or
per-call records are collected. Internal domain calls are not counted.
Counters are held in memory and reset on reporting/restart; this is not
durable accounting. A returned result may still report a domain failure,
so protocol_errors must not be interpreted as a complete success metric.

Use service-local logs to assess which tools are actually used over a
representative play period. Do not publish host logs or conclude that an
infrequently used tool is redundant without reviewing its domain role.
