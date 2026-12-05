export function matchTriggers(input: { topics: string[]; changedPaths: string[]; topicTriggers: string[]; pathTriggers: string[] }): string[] {
  const reasons = new Set<string>();
  const topics = input.topics.map(normalizeTopic).filter(Boolean);
  for (const trigger of input.topicTriggers.map(normalizeTopic).filter(Boolean)) {
    if (topics.some((topic) => topic === trigger || topic.includes(trigger) || trigger.includes(topic))) reasons.add(`topic:${trigger}`);
  }
  for (const rawPattern of input.pathTriggers) {
    const pattern = normalizePath(rawPattern);
    if (!pattern) continue;
    const matcher = globToRegExp(pattern);
    if (input.changedPaths.map(normalizePath).some((changed) => matcher.test(changed))) reasons.add(`path:${pattern}`);
  }
  return [...reasons].sort();
}

export function globToRegExp(glob: string): RegExp {
  let source = "^";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index]!;
    if (char === "*" && glob[index + 1] === "*") { source += ".*"; index += 1; }
    else if (char === "*") source += "[^/]*";
    else if (char === "?") source += "[^/]";
    else source += char.replace(/[\\^$+?.()|{}\[\]]/g, "\\$&");
  }
  return new RegExp(`${source}$`, "i");
}

function normalizeTopic(value: string): string { return value.trim().toLocaleLowerCase("en-US").replace(/\s+/g, " "); }
function normalizePath(value: string): string { return value.trim().replaceAll("\\", "/").replace(/^\.\//, ""); }
