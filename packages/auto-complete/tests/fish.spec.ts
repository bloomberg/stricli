// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import nodePath from "node:path";
import { describe, expect, it } from "vitest";
import type { StricliAutoCompleteContext } from "../src";
// eslint-disable-next-line no-restricted-imports
import { install, uninstall } from "../src/impl";

interface FakeContext extends StricliAutoCompleteContext {
    readonly files: Map<string, string>;
    readonly stdout: string[];
    readonly stderr: string[];
}

function buildFakeContext(env: Record<string, string | undefined>, files: Record<string, string> = {}): FakeContext {
    const fileMap = new Map(Object.entries(files));
    const stdout: string[] = [];
    const stderr: string[] = [];
    return {
        files: fileMap,
        stdout,
        stderr,
        process: {
            env,
            stdout: {
                write: (text: string) => {
                    stdout.push(text);
                    return true;
                },
            } as StricliAutoCompleteContext["process"]["stdout"],
            stderr: {
                write: (text: string) => {
                    stderr.push(text);
                    return true;
                },
            } as StricliAutoCompleteContext["process"]["stderr"],
        },
        os: {
            homedir: () => "/home/user",
        },
        path: nodePath.posix,
        fs: {
            promises: {
                readFile: (async (filePath: string) => {
                    const data = fileMap.get(filePath);
                    if (data === undefined) {
                        throw new Error(`ENOENT: ${filePath}`);
                    }
                    return Buffer.from(data);
                }) as typeof import("fs").promises.readFile,
                writeFile: (async (filePath: string, data: string) => {
                    fileMap.set(filePath, data);
                }) as typeof import("fs").promises.writeFile,
                mkdir: (async () => undefined) as typeof import("fs").promises.mkdir,
                unlink: (async (filePath: string) => {
                    fileMap.delete(filePath);
                }) as typeof import("fs").promises.unlink,
            },
        },
    };
}

const DEFAULT_PATH = "/home/user/.config/fish/completions/my-cli.fish";

describe("fish", () => {
    describe("install", () => {
        it("writes completion file to ~/.config/fish/completions", async () => {
            // GIVEN
            const context = buildFakeContext({ SHELL: "/usr/bin/fish" });

            // WHEN
            await install.call(context, { fish: "__my-cli_complete" }, "my-cli");

            // THEN
            expect(context.stderr).to.deep.equal([]);
            expect(context.files.get(DEFAULT_PATH)).to.equal(
                [
                    "# @stricli/auto-complete START [my-cli]",
                    "function __stricli_complete_my-cli",
                    "    set -l partial (commandline -ct)",
                    `    set -l completions (__my-cli_complete (commandline -opc) "$partial")`,
                    "    if test (count $completions) -eq 0",
                    `        __fish_complete_path "$partial"`,
                    "        return",
                    "    end",
                    "    printf '%s\\n' $completions",
                    "end",
                    "complete -c 'my-cli' -f -a '(__stricli_complete_my-cli)'",
                    "# @stricli/auto-complete END",
                    "",
                ].join("\n"),
            );
            expect(context.stdout.join("")).to.contain(DEFAULT_PATH);
        });

        it("respects XDG_CONFIG_HOME", async () => {
            // GIVEN
            const context = buildFakeContext({ SHELL: "/usr/bin/fish", XDG_CONFIG_HOME: "/xdg" });

            // WHEN
            await install.call(context, { fish: "__my-cli_complete" }, "my-cli");

            // THEN
            expect([...context.files.keys()]).to.deep.equal(["/xdg/fish/completions/my-cli.fish"]);
        });

        it("escapes target command and sanitizes function name", async () => {
            // GIVEN
            const context = buildFakeContext({ SHELL: "/usr/bin/fish" });

            // WHEN
            await install.call(context, { fish: "complete-it" }, "it's.cli");

            // THEN
            const text = context.files.get("/home/user/.config/fish/completions/it's.cli.fish");
            expect(text).to.contain("function __stricli_complete_it_s_cli\n");
            expect(text).to.contain("complete -c 'it\\'s.cli' -f -a '(__stricli_complete_it_s_cli)'\n");
        });

        it("replaces file previously installed by stricli", async () => {
            // GIVEN
            const context = buildFakeContext({ SHELL: "/usr/bin/fish" });
            await install.call(context, { fish: "__old_complete" }, "my-cli");

            // WHEN
            await install.call(context, { fish: "__new_complete" }, "my-cli");

            // THEN
            const text = context.files.get(DEFAULT_PATH);
            expect(text).to.contain("__new_complete");
            expect(text).not.to.contain("__old_complete");
        });

        it("does not overwrite file not created by stricli", async () => {
            // GIVEN
            const context = buildFakeContext({ SHELL: "/usr/bin/fish" }, { [DEFAULT_PATH]: "complete -c my-cli -a x" });

            // WHEN
            await install.call(context, { fish: "__my-cli_complete" }, "my-cli");

            // THEN
            expect(context.files.get(DEFAULT_PATH)).to.equal("complete -c my-cli -a x");
            expect(context.stderr.join("")).to.contain("was not created by @stricli/auto-complete");
        });

        it("skips when fish is not the current shell", async () => {
            // GIVEN
            const context = buildFakeContext({ SHELL: "/bin/zsh" });

            // WHEN
            await install.call(context, { fish: "__my-cli_complete" }, "my-cli");

            // THEN
            expect(context.files.size).to.equal(0);
            expect(context.stderr).to.deep.equal(["Skipping fish as shell was not detected.\n"]);
        });
    });

    describe("uninstall", () => {
        it("removes file installed by stricli", async () => {
            // GIVEN
            const context = buildFakeContext({ SHELL: "/usr/bin/fish" });
            await install.call(context, { fish: "__my-cli_complete" }, "my-cli");

            // WHEN
            await uninstall.call(context, { fish: true }, "my-cli");

            // THEN
            expect(context.files.size).to.equal(0);
            expect(context.stderr).to.deep.equal([]);
        });

        it("does nothing if file does not exist", async () => {
            // GIVEN
            const context = buildFakeContext({ SHELL: "/usr/bin/fish" });

            // WHEN
            await uninstall.call(context, { fish: true }, "my-cli");

            // THEN
            expect(context.files.size).to.equal(0);
            expect(context.stdout).to.deep.equal([]);
            expect(context.stderr).to.deep.equal([]);
        });

        it("does not remove file not created by stricli", async () => {
            // GIVEN
            const context = buildFakeContext({ SHELL: "/usr/bin/fish" }, { [DEFAULT_PATH]: "complete -c my-cli -a x" });

            // WHEN
            await uninstall.call(context, { fish: true }, "my-cli");

            // THEN
            expect(context.files.get(DEFAULT_PATH)).to.equal("complete -c my-cli -a x");
            expect(context.stderr.join("")).to.contain("was not created by @stricli/auto-complete");
        });
    });
});
