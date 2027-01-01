import { loadFramework } from "../config/framework-loader.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { runtimePath, skillName } from "../framework/paths.js";
import { renderTextTemplate } from "../rendering/adapter-settings-renderer.js";
import { renderClaudeSkill } from "../rendering/claude-workflow-renderer.js";
import { renderGeminiCommand } from "../rendering/gemini-command-renderer.js";
import { portableSkillPath, renderPortableSkill } from "../rendering/portable-skill-renderer.js";
import { sameText } from "../utils/eol.js";
import { assertNoSymlinkTargets, readBoundedText, resolveManagedPath } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

function installedFile(root: string, relative: string): string {
  const parts = relative.split("/");
  assertNoSymlinkTargets(root, parts.map((_, i) => parts.slice(0, i + 1).join("/")));
  return resolveManagedPath(root, relative);
}

/** Check the actual project launchers before installing or reporting hook readiness. */
export function installationProblem(root: string, agent: string): string | undefined {
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") {
    return discovery.status === "conflict" ? discovery.reason : "Run poimen setup at the project root first.";
  }
  if (!["codex", "claude-code", "gemini-cli"].includes(agent)) {
    return "Choose an Iterate agent from codex, claude-code or gemini-cli.";
  }
  const { ns } = discovery;
  const projectPath = ns.projectDir + "/project.yaml";
  try {
    const project = readBoundedYaml(installedFile(root, projectPath));
    if (project?.ai_agents?.[agent]?.enabled !== true) {
      return `Enable ${agent} with poimen agent add ${agent} before using Iterate.`;
    }
  } catch {
    return `Repair ${projectPath} and run poimen upgrade before using Iterate.`;
  }

  const ctx = loadFramework();
  const contract = ctx.workflowCatalog.iterate!.contract;
  const name = skillName(ns, "iterate");
  const files = new Map([[runtimePath(ns, "workflows/iterate.md"), renderTextTemplate(ctx, ns, contract)]]);
  if (agent === "claude-code") {
    files.set(`.claude/skills/${name}/SKILL.md`, renderClaudeSkill(ctx, ns, contract));
  } else {
    files.set(portableSkillPath(ctx, ns, contract), renderPortableSkill(ctx, ns, contract));
    if (agent === "gemini-cli") {
      files.set(`.gemini/commands/${name}.toml`, renderGeminiCommand(ctx, ns, contract));
    } else {
      files.set(`.agents/skills/${name}/agents/openai.yaml`, renderTextTemplate(ctx, ns, "adapters/codex/templates/skill-policy-openai.yaml"));
    }
  }
  for (const [relative, expected] of files) {
    try {
      const actual = readBoundedText(installedFile(root, relative), 128 * 1024, relative, { noFollow: true });
      if (sameText(actual, expected)) continue;
    } catch {
      return `Missing or unsafe Iterate file ${relative}. Check the path and run poimen upgrade.`;
    }
    return `Iterate file ${relative} differs from the current release. Review the changes and run poimen upgrade.`;
  }
}
