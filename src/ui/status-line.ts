import type { Deps } from "../types/index.js";

export interface StatusLineOptions {
  isTty?: boolean;
}

export class StatusLine {
  private readonly isTty: boolean;
  private hasActiveLine = false;

  constructor(
    private readonly deps: Pick<Deps, "out"> & { replaceLine?: (line: string) => void, clearLine?: () => void },
    options: StatusLineOptions = {}
  ) {
    this.isTty = options.isTty ?? Boolean(process.stdout.isTTY);
  }

  update(line: string): void {
    if (this.isTty && this.deps.replaceLine) {
      this.deps.replaceLine(line);
      this.hasActiveLine = true;
    } else {
      this.deps.out(line);
    }
  }

  commit(line: string): void {
    if (this.isTty && this.deps.replaceLine && this.hasActiveLine) {
      this.deps.replaceLine(line + "\n");
      this.hasActiveLine = false;
    } else {
      this.deps.out(line);
    }
  }

  clear(): void {
    if (this.isTty && this.deps.clearLine && this.hasActiveLine) {
      this.deps.clearLine();
      this.hasActiveLine = false;
    }
  }
}
