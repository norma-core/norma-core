/**
 * Who has called the agent link lately, as the main process tells the page:
 * for the tray's Agents section. A caller is a name, not a connection: the
 * link keeps none, so a caller is "seen" for a while after its last call, and
 * "calling" while one of its calls is being answered.
 */

/** How long a caller stays seen after its last call. */
export const CALLERS_RECENT_MS = 5 * 60_000;

export interface AgentCaller {
  /** What the caller calls itself: an MCP client's `clientInfo.name`, `X-Cockpit-Caller` on `/rpc`, or its user agent. */
  name: string;
  /** When it was last seen, a call begun or ended, on the machine's clock (ms since the epoch). */
  lastMs: number;
  /** What it is calling now, oldest first, in its own words: a tool's name over MCP, a method's on `/rpc`. */
  calling: string[];
}
