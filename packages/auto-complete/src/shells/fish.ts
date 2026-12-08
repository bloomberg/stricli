// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import type { StricliAutoCompleteContext } from "../context";
import type { ShellManager } from "../impl";
import nodeOs from "node:os";
import nodeFs from "node:fs";
import nodePath from "node:path";

function getBlockStartLine(targetCommand: string): string {
    return `# @stricli/auto-complete START [${targetCommand}]`;
}

const BLOCK_END_LINE = "# @stricli/auto-complete END";

function quoteForFish(text: string): string {
    return `'${text.replace(/[\\']/g, "\\$&")}'`;
}

function getFunctionName(targetCommand: string): string {
    return `__stricli_complete_${targetCommand.replace(/[^\w-]/g, "_")}`;
}

/**
 * Fish autoloads completions for a command from `<config dir>/completions/<command>.fish`,
 * so each target command gets its own file instead of a block appended to a shared rc file.
 */
function getCompletionsDirectory(context: StricliAutoCompleteContext): string {
    const { os = nodeOs, path = nodePath } = context;
    const configHome = context.process.env["XDG_CONFIG_HOME"] || path.join(os.homedir(), ".config");
    return path.join(configHome, "fish", "completions");
}

/**
 * Builds the contents of the fish completion file for the target command.
 *
 * The completion command is invoked as `<autocompleteCommand> <targetCommand> ...inputs <partial>`, matching the
 * arguments the bash integration passes. Unlike bash, the partial input is always passed explicitly (as an empty
 * string when the cursor is after a space), so `COMP_LINE` is not needed to detect the start of a new input.
 * If no completions are proposed, fish falls back to file path completions (like bash's `-o default`).
 */
function buildCompletionScript(targetCommand: string, autocompleteCommand: string): string {
    const functionName = getFunctionName(targetCommand);
    return [
        getBlockStartLine(targetCommand),
        `function ${functionName}`,
        `    set -l partial (commandline -ct)`,
        `    set -l completions (${autocompleteCommand} (commandline -opc) "$partial")`,
        `    if test (count $completions) -eq 0`,
        `        __fish_complete_path "$partial"`,
        `        return`,
        `    end`,
        `    printf '%s\\n' $completions`,
        `end`,
        `complete -c ${quoteForFish(targetCommand)} -f -a '(${functionName})'`,
        BLOCK_END_LINE,
        "",
    ].join("\n");
}

export async function forFish(context: StricliAutoCompleteContext): Promise<ShellManager | undefined> {
    const { fs = nodeFs, path = nodePath } = context;
    if (!context.process.env["SHELL"]?.includes("fish")) {
        context.process.stderr.write(`Skipping fish as shell was not detected.\n`);
        return;
    }
    const completionsDir = getCompletionsDirectory(context);

    async function readExistingFile(filePath: string): Promise<string | undefined> {
        try {
            const data = await fs.promises.readFile(filePath);
            return data.toString();
        } catch {
            return;
        }
    }

    return {
        install: async (targetCommand, autocompleteCommand) => {
            const filePath = path.join(completionsDir, `${targetCommand}.fish`);
            const existing = await readExistingFile(filePath);
            if (existing !== undefined && !existing.startsWith(getBlockStartLine(targetCommand))) {
                context.process.stderr.write(
                    `Skipping fish as ${filePath} already exists and was not created by @stricli/auto-complete.\n`,
                );
                return;
            }
            await fs.promises.mkdir(completionsDir, { recursive: true });
            await fs.promises.writeFile(filePath, buildCompletionScript(targetCommand, autocompleteCommand));
            context.process.stdout.write(
                `Installed fish completions to ${filePath}, restart fish shell to load changes.\n`,
            );
        },
        uninstall: async (targetCommand) => {
            const filePath = path.join(completionsDir, `${targetCommand}.fish`);
            const existing = await readExistingFile(filePath);
            if (existing === undefined) {
                return;
            }
            if (!existing.startsWith(getBlockStartLine(targetCommand))) {
                context.process.stderr.write(
                    `Skipping fish as ${filePath} was not created by @stricli/auto-complete.\n`,
                );
                return;
            }
            await fs.promises.unlink(filePath);
            context.process.stdout.write(
                `Removed fish completions from ${filePath}, restart fish shell to load changes.\n`,
            );
        },
    };
}
