import { parseArgs } from "node:util";
import { CliError } from "./types/index.js";

type OptionValue = string | boolean | string[] | undefined;
type ParsedOptions = Record<string, OptionValue>;
type Action = (...args: any[]) => unknown | Promise<unknown>;

interface OptionDefinition {
  name: string;
  property: string;
  type: "boolean" | "string";
  description: string;
  valueLabel?: string;
  multiple: boolean;
  required: boolean;
  defaultValue?: boolean | string[];
}

interface ArgumentDefinition {
  name: string;
  required: boolean;
}

function camelCase(value: string): string {
  return value.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function parseOptionSyntax(flags: string): Pick<OptionDefinition, "name" | "property" | "type" | "valueLabel"> {
  const match = /^--([a-z][a-z0-9-]*)(?:\s+<([^>]+)>)?$/.exec(flags);
  if (!match?.[1]) throw new Error(`Unsupported Poimen option declaration: ${flags}`);
  return {
    name: match[1],
    property: camelCase(match[1]),
    type: match[2] ? "string" : "boolean",
    valueLabel: match[2],
  };
}

/**
 * Poimen's intentionally small command tree. It supports only the grammar used by
 * this CLI: two command levels, long options, positional arguments, and help/version.
 */
export class PoimenCommand {
  private commandName = "";
  private summary = "";
  private versionValue?: string;
  private helpAfter = "";
  private readonly children = new Map<string, PoimenCommand>();
  private readonly options: OptionDefinition[] = [];
  private readonly arguments: ArgumentDefinition[] = [];
  private handler?: Action;
  private parent?: PoimenCommand;
  private isHidden = false;

  name(value: string): this {
    this.commandName = value;
    return this;
  }

  description(value: string): this {
    this.summary = value;
    return this;
  }

  version(value: string): this {
    this.versionValue = value;
    return this;
  }

  showHelpAfterError(): this {
    return this;
  }

  addHelpText(position: "after", text: string): this {
    if (position === "after") this.helpAfter += text;
    return this;
  }

  command(name: string): PoimenCommand {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`Unsupported Poimen command name: ${name}`);
    const child = new PoimenCommand().name(name);
    child.parent = this;
    this.children.set(name, child);
    return child;
  }

  /** Runs normally but is left out of its parent's help: for commands agents call, not people. */
  hide(): this {
    this.isHidden = true;
    return this;
  }

  argument(syntax: string): this {
    const match = /^([<[])([^>\]]+)[>\]]$/.exec(syntax);
    if (!match?.[2]) throw new Error(`Unsupported Poimen argument declaration: ${syntax}`);
    this.arguments.push({ name: match[2], required: match[1] === "<" });
    return this;
  }

  option(
    flags: string,
    description: string,
    parserOrDefault?: ((value: string, previous: string[]) => string[]) | boolean,
    defaultValue?: string[],
  ): this {
    return this.addOption(flags, description, false, parserOrDefault, defaultValue);
  }

  requiredOption(flags: string, description: string): this {
    return this.addOption(flags, description, true);
  }

  private addOption(
    flags: string,
    description: string,
    required: boolean,
    parserOrDefault?: ((value: string, previous: string[]) => string[]) | boolean,
    defaultValue?: string[],
  ): this {
    const parsed = parseOptionSyntax(flags);
    const multiple = typeof parserOrDefault === "function";
    this.options.push({
      ...parsed,
      description,
      multiple,
      required,
      defaultValue: multiple ? (defaultValue ?? []) : parsed.type === "boolean" ? (parserOrDefault ?? false) as boolean : undefined,
    });
    return this;
  }

  action(handler: Action): this {
    this.handler = handler;
    return this;
  }

  outputHelp(): void {
    process.stdout.write(this.helpText());
  }

  pathNames(): string[] {
    const names: string[] = [];
    let cursor: PoimenCommand | undefined = this;
    while (cursor) {
      if (cursor.commandName) names.unshift(cursor.commandName);
      cursor = cursor.parent;
    }
    return names;
  }

  private helpText(): string {
    const path = this.pathNames().join(" ");
    const positional = this.arguments.map((arg) => arg.required ? `<${arg.name}>` : `[${arg.name}]`).join(" ");
    const usageTail = this.children.size ? " <command>" : positional ? ` ${positional}` : "";
    const lines = [`Usage: ${path}${usageTail} [options]`, ""];
    if (this.summary) lines.push(this.summary, "");
    if (this.children.size) {
      lines.push("Commands:");
      const shown = [...this.children.values()].filter((child) => !child.isHidden);
      const width = Math.max(...shown.map((child) => child.commandName.length));
      for (const child of shown) lines.push(`  ${child.commandName.padEnd(width)}  ${child.summary}`);
      lines.push("");
    }
    lines.push("Options:");
    const rows: Array<[string, string]> = [];
    if (!this.parent && this.versionValue) rows.push(["-V, --version", "output the version number"]);
    for (const option of this.options) {
      rows.push([`--${option.name}${option.valueLabel ? ` <${option.valueLabel}>` : ""}`, option.description]);
    }
    rows.push(["-h, --help", "display help for command"]);
    const optionWidth = Math.max(...rows.map(([label]) => label.length));
    for (const [label, description] of rows) lines.push(`  ${label.padEnd(optionWidth)}  ${description}`);
    if (this.helpAfter) lines.push(this.helpAfter.trimEnd());
    return `${lines.join("\n")}\n`;
  }

  async parseAsync(argv: string[]): Promise<void> {
    const args = argv.slice(2);
    if (args.length === 1 && (args[0] === "--version" || args[0] === "-V") && this.versionValue) {
      process.stdout.write(`${this.versionValue}\n`);
      return;
    }

    let command: PoimenCommand = this;
    let consumed = 0;
    while (consumed < args.length && !args[consumed]!.startsWith("-")) {
      const child = command.children.get(args[consumed]!);
      if (!child) break;
      command = child;
      consumed += 1;
    }

    const commandArgs = args.slice(consumed);
    // An unknown subcommand must not silently render the nearest valid help, even with --help.
    const stray = args[consumed];
    if (command.children.size && stray !== undefined && !stray.startsWith("-")) {
      throw usageError(command, `Unknown command '${stray}'`);
    }
    if (commandArgs.includes("--help") || commandArgs.includes("-h")) {
      // Help must not hide a mistyped option: validate option names first.
      try {
        parseArgs({
          args: commandArgs.filter((arg) => arg !== "--help" && arg !== "-h"),
          options: Object.fromEntries(command.options.map((option) => [option.name, { type: option.type, multiple: option.multiple }])),
          allowPositionals: true,
          strict: true,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if ((error as { code?: string }).code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
          throw usageError(command, message.replace(/^(Unknown option '[^']*')\..*$/s, "$1"));
        }
      }
      command.outputHelp();
      return;
    }

    const definitions = Object.fromEntries(command.options.map((option) => [
      option.name,
      { type: option.type, multiple: option.multiple },
    ]));

    let values: Record<string, string | boolean | string[] | undefined>;
    let positionals: string[];
    try {
      const parsed = parseArgs({ args: commandArgs, options: definitions, allowPositionals: true, strict: true });
      values = parsed.values as Record<string, string | boolean | string[] | undefined>;
      positionals = parsed.positionals;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Keep node:util's first sentence; its "positional argument" advice confuses CLI users.
      const first = message.replace(/^option/, "Option").replace(/^(Unknown option '[^']*')\..*$/s, "$1");
      throw usageError(command, first);
    }

    if (command.children.size && positionals.length) throw usageError(command, `Unknown command '${positionals[0]}'`);
    if (!command.handler) {
      command.outputHelp();
      if (command !== this) process.exitCode = 1;
      return;
    }

    const parsedOptions: ParsedOptions = {};
    for (const option of command.options) {
      const value = values[option.name] ?? option.defaultValue;
      if (option.required && value === undefined) throw usageError(command, `Required option '--${option.name} <${option.valueLabel}>' not specified`);
      parsedOptions[option.property] = value;
    }

    const positionalValues: Array<string | undefined> = [];
    for (const [index, argument] of command.arguments.entries()) {
      const value = positionals[index];
      if (argument.required && value === undefined) throw usageError(command, `Missing required argument '${argument.name}'`);
      positionalValues.push(value);
    }
    if (positionals.length > command.arguments.length) throw usageError(command, `Too many arguments: ${positionals.slice(command.arguments.length).join(" ")}`);
    await command.handler(...positionalValues, parsedOptions);
  }
}

/** Usage mistakes render as one clean error with the exact help command to run. */
function usageError(command: PoimenCommand, message: string): CliError {
  return new CliError(`${message.replace(/\.+$/, "")}. Run: ${command.pathNames().join(" ")} --help`);
}
