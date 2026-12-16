const TABLE: [string, RegExp][] = [
  ["private-key", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
  ["anthropic-key", /\bsk-ant-[A-Za-z0-9_-]{16,}/g],
  ["openai-key", /\bsk-(?!ant-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{16,}/g],
  ["github-token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ["aws-key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ["slack-token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ["google-key", /\bAIza[0-9A-Za-z_-]{30,}/g],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
  ["url-credentials", /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]*:[^\s/@]+@/gi],
  ["bearer", /\b(bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi],
  [
    "password",
    /\b((?:password|passwd|secret|api[_-]?key|token)[A-Za-z0-9_]*\s*[=:]\s*)(["']?)[^\s"']{6,}\2/gi,
  ],
];

/** Mask secrets with a typed marker such as [REDACTED:github-token]. */
export function redact(text: string): string {
  let out = text;
  for (const [type, pattern] of TABLE) {
    out = out.replace(pattern, (...m: string[]) => {
      const lead = type === "url-credentials" || type === "bearer" || type === "password" ? (m[1] ?? "") : "";
      const tail = type === "url-credentials" ? "@" : "";
      return `${lead}[REDACTED:${type}]${tail}`;
    });
  }
  return out;
}
