import { useState } from "react";
import { Check, Copy, Eye, EyeOff, Terminal } from "lucide-react";
import { API_BASE } from "../lib/api.ts";

export function ConnectMcpView({ token }: { token: string }) {
  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin = API_BASE || window.location.origin;
  const mcpUrl = `${origin}/mcp`;

  const clientConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          type: "http",
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="bg-white rounded-2xl border border-orange-100 p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="w-5 h-5 text-orange-500 shrink-0" />
          <h3 className="text-base font-bold text-slate-900">
            Connect Remote MCP Server
          </h3>
        </div>
        <p className="text-sm text-slate-600">
          Use your personal Streamable HTTP MCP endpoint in Claude Desktop,
          Cursor, or MCP Inspector. All 8 tools enforce your diet, allergen,
          budget, and confirmation rules on the server.
        </p>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700">
            Remote Streamable HTTP URL
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={mcpUrl}
              className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
            />
            <button
              type="button"
              onClick={() => void copyText("url", mcpUrl)}
              className="px-3 py-2 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            >
              {copiedKey === "url" ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === "url" ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700">
            Bearer Token
          </label>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <input
              type={showToken ? "text" : "password"}
              readOnly
              value={token}
              className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
            />
            <button
              type="button"
              onClick={() => setShowToken((v) => !v)}
              className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
              title="Toggle visibility"
            >
              {showToken ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void copyText("token", token)}
              className="px-2.5 sm:px-3 py-2 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            >
              {copiedKey === "token" ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === "token" ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-semibold text-slate-700">
              Claude Desktop / Cursor Client Config
            </label>
            <button
              type="button"
              onClick={() => void copyText("config", clientConfig)}
              className="text-xs font-semibold text-orange-600 hover:underline flex items-center gap-1 cursor-pointer shrink-0"
            >
              {copiedKey === "config" ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === "config" ? "Copied JSON" : "Copy Config"}
            </button>
          </div>
          <pre className="rounded-xl bg-slate-900 text-slate-100 p-3 sm:p-4 text-[11px] sm:text-xs font-mono overflow-x-auto max-w-full">
            {clientConfig}
          </pre>
        </div>
      </div>
    </div>
  );
}
