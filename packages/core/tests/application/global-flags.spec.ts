// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import { describe, expect, it, vi } from "vitest";
import {
    buildApplication,
    buildCommand,
    buildRouteMap,
    complete,
    ExitCode,
    generateHelpTextForAllCommands,
    numberParser,
    proposeCompletions,
    run,
    type Application,
    type ApplicationContext,
    type CommandContext,
    type CommandInfo,
    type GlobalFlagsContext,
    type InputCompletion,
    type StricliDynamicCommandContext,
    type StricliIntegration,
} from "../../src";

type GlobalFlags = {
    readonly profile?: string;
    readonly verbose: boolean;
    readonly region?: "us" | "eu";
};

interface TestContext extends CommandContext {
    readonly globalFlags: GlobalFlags;
}

const deploy = buildCommand({
    func(this: TestContext, flags: { readonly force: boolean }, target: string) {
        this.process.stdout.write(JSON.stringify({ command: "deploy", flags, target, global: this.globalFlags }));
    },
    parameters: {
        flags: {
            force: { kind: "boolean", brief: "Force deployment", default: false },
        },
        aliases: { f: "force" },
        positional: {
            kind: "tuple",
            parameters: [
                {
                    brief: "Deployment target",
                    parse: String,
                    placeholder: "target",
                    proposeCompletions: () => ["staging", "production"],
                },
            ],
        },
    },
    docs: { brief: "Deploy the application" },
});

const configGet = buildCommand({
    func(this: TestContext, _: {}, key: string) {
        this.process.stdout.write(JSON.stringify({ command: "config get", key, global: this.globalFlags }));
    },
    parameters: {
        positional: {
            kind: "tuple",
            parameters: [{ brief: "Config key", parse: String, placeholder: "key" }],
        },
    },
    docs: { brief: "Get a config value" },
});

const root = buildRouteMap({
    routes: {
        deploy,
        config: buildRouteMap({
            routes: { get: configGet },
            docs: { brief: "Manage configuration" },
        }),
    },
    docs: { brief: "Root route map" },
});

const profileParse = vi.fn(function (this: ApplicationContext, input: string) {
    return input.trim();
});

function buildTestApp(): Application<TestContext, GlobalFlags> {
    return buildApplication<TestContext, GlobalFlags>(root, {
        name: "cli",
        globalFlags: {
            flags: {
                profile: {
                    kind: "parsed",
                    parse: profileParse,
                    brief: "Profile override",
                    placeholder: "name",
                    optional: true,
                    proposeCompletions: () => ["default", "prod"],
                },
                verbose: { kind: "boolean", brief: "Verbose output", default: false },
                region: { kind: "enum", values: ["us", "eu"], brief: "Region", optional: true },
            },
            aliases: { p: "profile" },
        },
    });
}

interface TestRunResult {
    readonly stdout: string;
    readonly stderr: string;
    readonly exitCode: number | string | null | undefined;
    readonly forCommand: ReturnType<typeof vi.fn<(info: CommandInfo<TestContext, GlobalFlags>) => TestContext>>;
}

function buildContext({ ansiColor = false }: { readonly ansiColor?: boolean } = {}) {
    const stdout = vi.fn<(text: string) => void>();
    const stderr = vi.fn<(text: string) => void>();
    const getColorDepth = ansiColor ? () => 8 : undefined;
    const process = {
        stdout: { write: stdout, getColorDepth },
        stderr: { write: stderr, getColorDepth },
        exitCode: undefined as number | string | null | undefined,
    };
    const forCommand = vi.fn((info: CommandInfo<TestContext, GlobalFlags>): TestContext => {
        return { process, globalFlags: info.globalFlags };
    });
    return { context: { process, forCommand }, stdout, stderr, forCommand };
}

async function runWithInputs(
    app: Application<TestContext, GlobalFlags>,
    inputs: readonly string[],
    options?: Parameters<typeof buildContext>[0],
): Promise<TestRunResult> {
    const { context, stdout, stderr, forCommand } = buildContext(options);
    await run(app, inputs, context);
    return {
        stdout: stdout.mock.calls.map(([text]) => text).join(""),
        stderr: stderr.mock.calls.map(([text]) => text).join(""),
        exitCode: context.process.exitCode,
        forCommand,
    };
}

describe("global flags", () => {
    describe("run", () => {
        const app = buildTestApp();

        it("uses defaults when no global flags are provided", async () => {
            const result = await runWithInputs(app, ["deploy", "staging"]);
            expect(result.stderr).to.equal("");
            expect(result.exitCode).to.equal(ExitCode.Success);
            expect(JSON.parse(result.stdout)).to.deep.equal({
                command: "deploy",
                flags: { force: false },
                target: "staging",
                global: { verbose: false },
            });
        });

        const expectedGlobalFlags = { profile: "prod", verbose: true, region: "eu" };
        for (const inputs of [
            ["--profile", "prod", "--verbose", "--region", "eu", "deploy", "staging"],
            ["deploy", "staging", "--profile", "prod", "--verbose", "--region", "eu"],
            ["deploy", "--profile", "prod", "staging", "--verbose", "--region=eu"],
            ["-p", "prod", "deploy", "--verbose", "-f", "staging", "--region", "eu"],
            ["--profile=prod", "deploy", "--verbose", "staging", "--region", "eu"],
            ["-p=prod", "--verbose", "--region", "eu", "deploy", "staging"],
        ]) {
            it(`parses global flags from [${inputs.join(" ")}]`, async () => {
                const result = await runWithInputs(app, inputs);
                expect(result.stderr).to.equal("");
                expect(result.exitCode).to.equal(ExitCode.Success);
                const output = JSON.parse(result.stdout) as { global: unknown; target: string };
                expect(output.global).to.deep.equal(expectedGlobalFlags);
                expect(output.target).to.equal("staging");
            });
        }

        it("parses global flags between nested route names", async () => {
            const result = await runWithInputs(app, ["config", "--profile", "prod", "get", "key", "--noVerbose"]);
            expect(result.stderr).to.equal("");
            expect(JSON.parse(result.stdout)).to.deep.equal({
                command: "config get",
                key: "key",
                global: { profile: "prod", verbose: false },
            });
        });

        it("provides global flags to forCommand and removes them from unprocessed inputs", async () => {
            const result = await runWithInputs(app, ["deploy", "-p", "prod", "staging"]);
            expect(result.forCommand).toHaveBeenCalledOnce();
            const info = result.forCommand.mock.calls[0]![0];
            expect(info.globalFlags).to.deep.equal({ profile: "prod", verbose: false, region: undefined });
            expect(info.unprocessedInputs).to.deep.equal(["staging"]);
            expect(info.prefix).to.deep.equal(["cli", "deploy"]);
            expect(info).not.to.have.property("globalFlagScan");
        });

        it("invokes global flag parsers with the application context", async () => {
            profileParse.mockClear();
            const { context } = buildContext();
            await run(app, ["deploy", "staging", "--profile", " prod "], context);
            expect(profileParse).toHaveBeenCalledOnce();
            expect(profileParse.mock.contexts[0]).to.equal(context);
        });

        it("does not treat flag-like inputs as global flag values", async () => {
            const result = await runWithInputs(app, ["deploy", "--profile", "--verbose", "staging"]);
            expect(result.exitCode).to.equal(ExitCode.InvalidArgument);
            expect(result.stderr).to.include("--profile");
            expect(result.forCommand).not.toHaveBeenCalled();
        });

        it("fails when global flag is missing value at end of inputs", async () => {
            const result = await runWithInputs(app, ["deploy", "staging", "--profile"]);
            expect(result.exitCode).to.equal(ExitCode.InvalidArgument);
            expect(result.stderr).toMatchInlineSnapshot(`
              "Expected input for flag --profile
              "
            `);
        });

        it("fails when global flag is missing value at end of inputs, with ansi color", async () => {
            const result = await runWithInputs(app, ["deploy", "staging", "--profile"], { ansiColor: true });
            expect(result.exitCode).to.equal(ExitCode.InvalidArgument);
            expect(result.stderr).to.equal("\x1B[1m\x1B[31mExpected input for flag --profile\x1B[39m\x1B[22m\n");
        });

        it("fails when global enum flag has invalid value", async () => {
            const result = await runWithInputs(app, ["deploy", "staging", "--region", "ap"]);
            expect(result.exitCode).to.equal(ExitCode.InvalidArgument);
            expect(result.stderr).to.include("ap");
            expect(result.forCommand).not.toHaveBeenCalled();
        });

        it("fails when single-valued global flag is provided twice", async () => {
            const result = await runWithInputs(app, ["--profile", "a", "deploy", "staging", "--profile", "b"]);
            expect(result.exitCode).to.equal(ExitCode.InvalidArgument);
            expect(result.forCommand).not.toHaveBeenCalled();
        });

        it("treats inputs after argument escape sequence as arguments", async () => {
            const escapeApp = buildApplication<TestContext, GlobalFlags>(
                buildRouteMap({
                    routes: {
                        echo: buildCommand({
                            func(this: TestContext, _: {}, ...args: string[]) {
                                this.process.stdout.write(JSON.stringify({ args, global: this.globalFlags }));
                            },
                            parameters: {
                                positional: { kind: "array", parameter: { brief: "", parse: String } },
                            },
                            docs: { brief: "" },
                        }),
                    },
                    docs: { brief: "" },
                }),
                {
                    name: "cli",
                    scanner: { allowArgumentEscapeSequence: true },
                    globalFlags: buildTestApp().globalFlags as never,
                },
            );
            const result = await runWithInputs(escapeApp, ["echo", "--verbose", "--", "--profile", "x"]);
            expect(result.stderr).to.equal("");
            expect(JSON.parse(result.stdout)).to.deep.equal({
                args: ["--profile", "x"],
                global: { verbose: true },
            });
        });

        it("does not parse global flags when printing help", async () => {
            const result = await runWithInputs(app, ["--region", "invalid", "deploy", "--help"]);
            expect(result.exitCode).to.equal(ExitCode.Success);
            expect(result.stdout).to.include("GLOBAL FLAGS");
            expect(result.forCommand).not.toHaveBeenCalled();
        });

        it("does not require required global flags when printing help for route map", async () => {
            const requiredApp = buildApplication<TestContext, { readonly profile: string }>(root, {
                name: "cli",
                globalFlags: { flags: { profile: { kind: "parsed", parse: String, brief: "Profile" } } },
            });
            const result = await runWithInputs(requiredApp as never, ["config"]);
            expect(result.exitCode).to.equal(ExitCode.Success);
            expect(result.stdout).to.include("--profile");
        });

        it("fails when required global flag is missing", async () => {
            const requiredApp = buildApplication<TestContext, { readonly profile: string }>(root, {
                name: "cli",
                globalFlags: { flags: { profile: { kind: "parsed", parse: String, brief: "Profile" } } },
            });
            const result = await runWithInputs(requiredApp as never, ["deploy", "staging"]);
            expect(result.exitCode).to.equal(ExitCode.InvalidArgument);
            expect(result.stderr).to.include("--profile");
        });

        it("supports global flags with a single command at root", async () => {
            const singleApp = buildApplication<TestContext, GlobalFlags>(deploy, {
                name: "cli",
                globalFlags: buildTestApp().globalFlags as never,
            });
            const result = await runWithInputs(singleApp, ["-p", "x", "staging", "-f"]);
            expect(result.stderr).to.equal("");
            expect(JSON.parse(result.stdout)).to.deep.equal({
                command: "deploy",
                flags: { force: true },
                target: "staging",
                global: { profile: "x", verbose: false },
            });
        });

        it("provides global flags to command lifecycle hooks", async () => {
            const start = vi.fn();
            const end = vi.fn();
            const hookIntegration: StricliIntegration<TestContext> = {
                hooks: { "command:start": start, "command:end": end },
            };
            const baseApp = buildTestApp();
            const appWithHooks = {
                ...baseApp,
                integrations: { ...baseApp.integrations, hooks: hookIntegration },
            };
            await runWithInputs(appWithHooks, ["deploy", "staging", "--verbose"]);
            const expectedGlobalFlags = { profile: undefined, verbose: true, region: undefined };
            expect(start.mock.calls[0]?.[0]).to.have.deep.property("globalFlags", expectedGlobalFlags);
            expect(end.mock.calls[0]?.[0]).to.have.deep.property("globalFlags", expectedGlobalFlags);
        });

        it("provides empty global flags when none are defined", async () => {
            const plainApp = buildApplication(root, { name: "cli" });
            const { context, forCommand } = buildContext();
            await run(plainApp, ["deploy", "staging"], context as never);
            expect(forCommand.mock.calls[0]?.[0].globalFlags).to.deep.equal({});
        });
    });

    describe("build", () => {
        it("throws when global flag conflicts with command flag", () => {
            expect(() =>
                buildApplication<TestContext, { readonly force: boolean }>(root, {
                    name: "cli",
                    globalFlags: { flags: { force: { kind: "boolean", brief: "" } } },
                }),
            ).to.throw('Global flag --force conflicts with a flag of command "deploy --force"');
        });

        it("throws when negated global flag conflicts with command flag", () => {
            expect(() =>
                buildApplication<TestContext, { readonly orce: boolean }>(
                    buildRouteMap({
                        routes: {
                            cmd: buildCommand({
                                func: (_: { readonly noOrce: boolean }) => {},
                                parameters: { flags: { noOrce: { kind: "boolean", brief: "" } } },
                                docs: { brief: "" },
                            }),
                        },
                        docs: { brief: "" },
                    }),
                    {
                        name: "cli",
                        globalFlags: { flags: { orce: { kind: "boolean", brief: "" } } },
                    },
                ),
            ).to.throw('Global flag --orce conflicts with a flag of command "cmd --noOrce"');
        });

        it("throws when global flag alias conflicts with command alias", () => {
            expect(() =>
                buildApplication<TestContext, { readonly fast: boolean }>(root, {
                    name: "cli",
                    globalFlags: { flags: { fast: { kind: "boolean", brief: "" } }, aliases: { f: "fast" } },
                }),
            ).to.throw('Global flag alias -f conflicts with an alias of command "deploy -f"');
        });

        it("throws when global flag conflicts with integration flag", () => {
            expect(() =>
                buildApplication<TestContext, { readonly help: boolean }>(root, {
                    name: "cli",
                    globalFlags: { flags: { help: { kind: "boolean", brief: "" } } },
                }),
            ).to.throw("Global flag --help conflicts with the flag provided by the 'help' integration");
        });

        it("throws when global flag conflicts with integration flag (allow-kebab-for-camel)", () => {
            expect(() =>
                buildApplication<TestContext, { readonly "help-all": boolean }>(root, {
                    name: "cli",
                    scanner: { caseStyle: "allow-kebab-for-camel" },
                    globalFlags: { flags: { "help-all": { kind: "boolean", brief: "" } } },
                }),
            ).to.throw("Global flag --help-all conflicts with the flag provided by the 'helpAll' integration");
        });

        it("throws when global flag alias conflicts with integration alias", () => {
            expect(() =>
                buildApplication<TestContext, { readonly hostname?: string }>(root, {
                    name: "cli",
                    globalFlags: {
                        flags: { hostname: { kind: "parsed", parse: String, brief: "", optional: true } },
                        aliases: { h: "hostname" },
                    },
                }),
            ).to.throw("Global flag alias -h conflicts with the alias provided by the 'help' integration");
        });

        it("throws when global flag alias refers to unknown flag", () => {
            expect(() =>
                buildApplication<TestContext, { readonly verbose: boolean }>(root, {
                    name: "cli",
                    globalFlags: {
                        flags: { verbose: { kind: "boolean", brief: "" } },
                        aliases: { x: "missing" as "verbose" },
                    },
                }),
            ).to.throw("Global flag alias -x refers to an unknown global flag --missing");
        });

        it("throws when global variadic flag has invalid separator", () => {
            expect(() =>
                buildApplication<TestContext, { readonly tags: readonly string[] }>(root, {
                    name: "cli",
                    globalFlags: {
                        flags: { tags: { kind: "parsed", parse: String, brief: "", variadic: " " } },
                    },
                }),
            ).to.throw("as it contains whitespace");
        });
    });

    describe("help text", () => {
        const app = buildTestApp();

        it("includes global flags section for route map", async () => {
            const result = await runWithInputs(app, ["--help"]);
            expect(result.stdout).toMatchSnapshot();
        });

        it("includes global flags section for command", async () => {
            const result = await runWithInputs(app, ["deploy", "--help"]);
            expect(result.stdout).toMatchSnapshot();
        });

        it("includes global flags section for command, with ansi color", async () => {
            const result = await runWithInputs(app, ["deploy", "--help"], { ansiColor: true });
            expect(result.stdout).to.include("\x1B[4mGLOBAL FLAGS\x1B[24m");
        });

        it("hides hidden global flags unless including hidden", async () => {
            const hiddenApp = buildApplication<TestContext, { readonly secret?: boolean }>(root, {
                name: "cli",
                globalFlags: {
                    flags: { secret: { kind: "boolean", brief: "Secret", hidden: true, optional: true } },
                },
            });
            const help = await runWithInputs(hiddenApp as never, ["deploy", "--help"]);
            expect(help.stdout).not.to.include("GLOBAL FLAGS");
            const helpAll = await runWithInputs(hiddenApp as never, ["deploy", "--helpAll"]);
            expect(helpAll.stdout).to.include("GLOBAL FLAGS");
            expect(helpAll.stdout).to.include("--secret");
        });

        it("includes global flags in generated documentation", () => {
            const docs = generateHelpTextForAllCommands(app as unknown as Application<CommandContext>);
            for (const [, helpText] of docs) {
                expect(helpText).to.include("GLOBAL FLAGS");
                expect(helpText).to.include("-p [--profile]");
            }
        });

        it("uses custom header text", async () => {
            const customApp = buildApplication<TestContext, GlobalFlags>(root, {
                name: "cli",
                globalFlags: buildTestApp().globalFlags as never,
                localization: {
                    loadText: () => ({
                        ...buildTestApp().defaultText,
                        headers: { ...buildTestApp().defaultText.headers, globalFlags: "OPTIONS GLOBALES" },
                    }),
                },
            });
            const result = await runWithInputs(customApp, ["--help"]);
            expect(result.stdout).to.include("OPTIONS GLOBALES");
        });

        it("falls back to default header when localized text omits it", async () => {
            const { globalFlags: _, ...headers } = buildTestApp().defaultText.headers;
            const customApp = buildApplication<TestContext, GlobalFlags>(root, {
                name: "cli",
                globalFlags: buildTestApp().globalFlags as never,
                localization: { text: { ...buildTestApp().defaultText, headers } },
            });
            const result = await runWithInputs(customApp, ["--help"]);
            expect(result.stdout).to.include("GLOBAL FLAGS");
        });
    });

    describe("completions", () => {
        const app = buildTestApp();

        async function completeViaIntegration(inputs: readonly string[]): Promise<readonly string[]> {
            const handleCompletions = vi.fn<(completions: readonly InputCompletion[]) => void>();
            const appWithIntegration = {
                ...app,
                integrations: {
                    ...app.integrations,
                    complete: complete<TestContext>({
                        brief: "",
                        includeAliases: true,
                        includeHiddenRoutes: false,
                        handleCompletions,
                    }),
                },
            };
            const { context, stderr } = buildContext();
            await run(appWithIntegration, ["--complete", "cli", ...inputs], context);
            expect(stderr).not.toHaveBeenCalled();
            expect(handleCompletions).toHaveBeenCalledOnce();
            return handleCompletions.mock.calls[0]![0].map(({ completion }) => completion);
        }

        async function completeViaDeprecatedFunction(inputs: readonly string[]): Promise<readonly string[]> {
            const { context } = buildContext();
            // eslint-disable-next-line @typescript-eslint/no-deprecated
            const completions = await proposeCompletions(app as never, inputs, context as never);
            return completions.map(({ completion }) => completion);
        }

        it("returns no completions when global flags cannot be parsed to load context", async () => {
            const { context, forCommand } = buildContext();
            // eslint-disable-next-line @typescript-eslint/no-deprecated
            const completions = await proposeCompletions(
                app as never,
                ["--region", "ap", "deploy", ""],
                context as never,
            );
            expect(completions).to.deep.equal([]);
            expect(forCommand).not.toHaveBeenCalled();
        });

        it("does not propose command completions when global flags cannot be parsed to load context", async () => {
            const handleCompletions = vi.fn<(completions: readonly InputCompletion[]) => void>();
            const appWithIntegration = {
                ...app,
                integrations: {
                    ...app.integrations,
                    complete: complete<TestContext>({
                        brief: "",
                        includeAliases: true,
                        includeHiddenRoutes: false,
                        handleCompletions,
                    }),
                },
            };
            const { context, forCommand } = buildContext();
            await run(appWithIntegration, ["--complete", "cli", "--region", "ap", "deploy", ""], context);
            expect(forCommand).not.toHaveBeenCalled();
            const completions = handleCompletions.mock.calls[0]![0].map(({ completion }) => completion);
            expect(completions).not.to.include("staging");
            expect(completions).to.include("--profile");
        });

        for (const [name, completeInputs] of [
            ["integration", completeViaIntegration],
            ["proposeCompletions", completeViaDeprecatedFunction],
        ] as const) {
            describe(`via ${name}`, () => {
                it("proposes global flags at route map", async () => {
                    const completions = await completeInputs(["--"]);
                    expect(completions).to.include.members(["--profile", "--verbose", "--region"]);
                });

                it("proposes global flags at command", async () => {
                    const completions = await completeInputs(["deploy", "--"]);
                    expect(completions).to.include.members(["--force", "--profile", "--verbose", "--region"]);
                });

                it("does not propose global flags that are already satisfied", async () => {
                    const completions = await completeInputs(["--profile", "x", "deploy", "--"]);
                    expect(completions).not.to.include("--profile");
                    expect(completions).to.include.members(["--verbose", "--region"]);
                });

                it("routes past global flags", async () => {
                    const completions = await completeInputs(["-p", "x", "config", "--verbose", ""]);
                    expect(completions).to.include("get");
                });

                it("proposes positional values after global flags", async () => {
                    const completions = await completeInputs(["deploy", "--region", "eu", ""]);
                    expect(completions).to.include.members(["staging", "production"]);
                });

                it("proposes enum values for pending global flag", async () => {
                    const completions = await completeInputs(["deploy", "--region", ""]);
                    expect(completions).to.have.members(["us", "eu"]);
                });

                it("does not propose global flags when global flag inputs are invalid", async () => {
                    // Command context cannot be loaded either, so no completions are proposed (same as `forCommand` throwing).
                    const completions = await completeInputs(["--profile", "a", "--profile", "b", "deploy", "--"]);
                    expect(completions).to.deep.equal([]);
                });

                it("proposes values from parser for pending global flag", async () => {
                    const completions = await completeInputs(["deploy", "-p", "pr"]);
                    expect(completions).to.have.members(["prod"]);
                });
            });
        }
    });

    describe("review fixes", () => {
        function buildAppWithAliases(config: { readonly allowArgumentEscapeSequence?: boolean } = {}) {
            return buildApplication<TestContext, GlobalFlags>(root, {
                name: "cli",
                scanner: config,
                completion: { includeAliases: true },
                globalFlags: {
                    flags: buildTestApp().globalFlags!.flags as never,
                    aliases: { p: "profile", v: "verbose" },
                },
            });
        }

        describe("completions", () => {
            it("proposes command aliases when global flags have aliases", async () => {
                const { context } = buildContext();
                // eslint-disable-next-line @typescript-eslint/no-deprecated
                const completions = await proposeCompletions(
                    buildAppWithAliases() as never,
                    ["deploy", "-f"],
                    context as never,
                );
                expect(completions.map(({ completion }) => completion)).to.include("-f");
            });

            it("does not propose pending global flag value after escape sequence", async () => {
                const { context } = buildContext();
                // eslint-disable-next-line @typescript-eslint/no-deprecated
                const completions = await proposeCompletions(
                    buildAppWithAliases({ allowArgumentEscapeSequence: true }) as never,
                    ["deploy", "--profile", "--", ""],
                    { process: context.process } as never,
                );
                // The unsatisfied global flag cannot be parsed for the command context (even if it is static, as the
                // global flags are added to it), so no command completions are proposed either.
                expect(completions).to.deep.equal([]);
            });

            it("proposes positional values after escape sequence with static context", async () => {
                const { context } = buildContext();
                // eslint-disable-next-line @typescript-eslint/no-deprecated
                const completions = await proposeCompletions(
                    buildAppWithAliases({ allowArgumentEscapeSequence: true }) as never,
                    ["deploy", "--profile", "x", "--", ""],
                    { process: context.process } as never,
                );
                expect(completions.map(({ completion }) => completion)).to.have.members(["staging", "production"]);
            });
        });

        describe("alias batches", () => {
            const app = buildAppWithAliases();

            for (const batch of ["-vf", "-fv"]) {
                it(`separates global aliases from command aliases in ${batch}`, async () => {
                    const result = await runWithInputs(app, ["deploy", batch, "staging"]);
                    expect(result.stderr).to.equal("");
                    expect(JSON.parse(result.stdout)).to.deep.equal({
                        command: "deploy",
                        flags: { force: true },
                        target: "staging",
                        global: { verbose: true },
                    });
                    expect(result.forCommand.mock.calls[0]![0].unprocessedInputs).to.deep.equal(["-f", "staging"]);
                });
            }

            it("activates integration flags from the remainder of the batch", async () => {
                const result = await runWithInputs(app, ["deploy", "-vh"]);
                expect(result.stderr).to.equal("");
                expect(result.stdout).to.include("USAGE");
            });

            it("reports global aliases that expect a value in alias batches", async () => {
                const result = await runWithInputs(app, ["deploy", "-pf", "staging"]);
                expect(result.exitCode).to.equal(ExitCode.InvalidArgument);
                expect(result.stderr).to.equal("Expected input for flag --profile\n");
                expect(result.forCommand).not.toHaveBeenCalled();
            });
        });

        describe("build", () => {
            it("throws when global flag conflicts with negation of command flag", () => {
                expect(() =>
                    buildApplication<TestContext, { readonly noForce: boolean }>(root, {
                        name: "cli",
                        globalFlags: { flags: { noForce: { kind: "boolean", brief: "", default: false } } },
                    }),
                ).to.throw('Global flag --noForce conflicts with a flag of command "deploy --noForce"');
            });

            it("throws when global flag conflicts with kebab-case negation of command flag", () => {
                expect(() =>
                    buildApplication<TestContext, { readonly "no-force": boolean }>(root, {
                        name: "cli",
                        scanner: { caseStyle: "allow-kebab-for-camel" },
                        globalFlags: { flags: { "no-force": { kind: "boolean", brief: "", default: false } } },
                    }),
                ).to.throw('Global flag --no-force conflicts with a flag of command "deploy --no-force"');
            });

            it("allows kebab-case negation names that are not supported by the original case style", async () => {
                const app = buildApplication<TestContext, { readonly orce: boolean }>(
                    buildRouteMap({
                        routes: {
                            cmd: buildCommand({
                                func(this: TestContext, flags: { readonly "no-orce": boolean }) {
                                    this.process.stdout.write(JSON.stringify({ flags, global: this.globalFlags }));
                                },
                                parameters: { flags: { "no-orce": { kind: "boolean", brief: "" } } },
                                docs: { brief: "" },
                            }),
                        },
                        docs: { brief: "" },
                    }),
                    {
                        name: "cli",
                        globalFlags: { flags: { orce: { kind: "boolean", brief: "", default: false } } },
                    },
                );
                const { context, stdout } = buildContext();
                await run(app as never, ["cmd", "--no-orce"], context as never);
                expect(JSON.parse(stdout.mock.calls[0]![0])).to.deep.equal({
                    flags: { "no-orce": true },
                    global: { orce: false },
                });
            });

            it("throws when command flag name matches global flag via kebab-case conversion", () => {
                expect(() =>
                    buildApplication<TestContext, { readonly fooBar: boolean }>(
                        buildRouteMap({
                            routes: {
                                cmd: buildCommand({
                                    func: (_: { readonly "foo-Bar": boolean }) => {},
                                    parameters: { flags: { "foo-Bar": { kind: "boolean", brief: "" } } },
                                    docs: { brief: "" },
                                }),
                            },
                            docs: { brief: "" },
                        }),
                        {
                            name: "cli",
                            scanner: { caseStyle: "allow-kebab-for-camel" },
                            globalFlags: { flags: { fooBar: { kind: "boolean", brief: "", default: false } } },
                        },
                    ),
                ).to.throw('Global flag --fooBar conflicts with a flag of command "cmd --foo-Bar"');
            });

            it("throws when global flag alias refers to Object.prototype property", () => {
                expect(() =>
                    buildApplication<TestContext, { readonly verbose: boolean }>(root, {
                        name: "cli",
                        globalFlags: {
                            flags: { verbose: { kind: "boolean", brief: "" } },
                            aliases: { y: "toString" as "verbose" },
                        },
                    }),
                ).to.throw("Global flag alias -y refers to an unknown global flag --toString");
            });
        });

        describe("integrations", () => {
            function buildIntegrationApp(
                callForCommand: (
                    this: StricliDynamicCommandContext<TestContext>,
                    info: CommandInfo<TestContext>,
                ) => Promise<unknown>,
            ) {
                const app = buildTestApp();
                return {
                    ...app,
                    integrations: {
                        ...app.integrations,
                        describe: {
                            flag: {
                                brief: "",
                                defaultForRouteMap: false,
                                global: true,
                                complete: false,
                                async run(this, _app, { result }) {
                                    // All of these tests target the `deploy` command.
                                    const target = result.target as CommandInfo<TestContext>["target"];
                                    await callForCommand.call(this, { ...result, target });
                                },
                            },
                        } satisfies StricliIntegration<TestContext>,
                    },
                };
            }

            it("provides parsed global flags to forCommand when integration omits them", async () => {
                profileParse.mockClear();
                const app = buildIntegrationApp(async function (info) {
                    if (!("forCommand" in this)) {
                        throw new Error("expected forCommand");
                    }
                    expect(Object.keys(this)).to.include.members(["process", "forCommand"]);
                    this.process.stdout.write("ok");
                    await this.forCommand(info);
                    await this.forCommand(info);
                });
                const result = await runWithInputs(app, ["-p", "prod", "deploy", "--describe"]);
                expect(result.stderr).to.equal("");
                expect(result.stdout).to.equal("ok");
                expect(result.forCommand).toHaveBeenCalledTimes(2);
                expect(result.forCommand.mock.calls[0]![0].globalFlags).to.deep.equal({
                    profile: "prod",
                    verbose: false,
                    region: undefined,
                });
                expect(profileParse).toHaveBeenCalledOnce();
            });

            it("passes through global flags provided by integration", async () => {
                const app = buildIntegrationApp(async function (info) {
                    if ("forCommand" in this) {
                        await this.forCommand({ ...info, globalFlags: { verbose: true } });
                    }
                });
                const result = await runWithInputs(app, ["-p", "prod", "deploy", "--describe"]);
                expect(result.forCommand.mock.calls[0]![0].globalFlags).to.deep.equal({ verbose: true });
            });

            it("throws from forCommand when global flags are invalid", async () => {
                const app = buildIntegrationApp(async function (info) {
                    if ("forCommand" in this) {
                        await this.forCommand(info);
                    }
                });
                const result = await runWithInputs(app, ["--region", "ap", "deploy", "--describe"]);
                expect(result.exitCode).to.equal(ExitCode.IntegrationError);
                expect(result.forCommand).not.toHaveBeenCalled();
                expect(result.stderr).to.include("ap");
            });

            it("provides context unchanged when it does not have forCommand", async () => {
                const receivedContexts: unknown[] = [];
                const app = buildIntegrationApp(async function () {
                    receivedContexts.push(this);
                });
                const { context } = buildContext();
                const staticContext = { process: context.process, globalFlags: { verbose: false } };
                await run(app, ["deploy", "--describe"], staticContext);
                expect(receivedContexts).to.deep.equal([staticContext]);
                expect(receivedContexts[0]).to.equal(staticContext);
            });
        });

        it("runs manually constructed applications without global flags", async () => {
            const { globalFlags: _, ...manualApp } = buildApplication(root, { name: "cli" });
            const { context, forCommand } = buildContext();
            await run(manualApp as Application<TestContext>, ["deploy", "staging"], context as never);
            expect(forCommand.mock.calls[0]?.[0].globalFlags).to.deep.equal({});
        });
    });
    describe("command flags that expect a value", () => {
        const tag = buildCommand({
            func(this: TestContext, flags: { readonly name?: string }, ...args: readonly string[]) {
                this.process.stdout.write(JSON.stringify({ flags, args, global: this.globalFlags }));
            },
            parameters: {
                flags: { name: { kind: "parsed", parse: String, brief: "Tag name", optional: true } },
                positional: { kind: "array", parameter: { brief: "Args", parse: String } },
            },
            docs: { brief: "Tag" },
        });
        const app = buildApplication<TestContext, GlobalFlags>(
            buildRouteMap({ routes: { tag }, docs: { brief: "" } }),
            {
                name: "cli",
                globalFlags: buildTestApp().globalFlags as never,
            },
        );

        it("fails when a global flag is between a command flag and its value", async () => {
            const result = await runWithInputs(app, ["tag", "--name", "--verbose", "x"]);
            expect(result.exitCode).to.equal(ExitCode.InvalidArgument);
            expect(result.stderr).to.equal("Expected input for flag --name but encountered --verbose instead\n");
            expect(result.stdout).to.equal("");
            expect(result.forCommand).not.toHaveBeenCalled();
        });

        it("parses a global flag after the value of a command flag", async () => {
            const result = await runWithInputs(app, ["tag", "--name", "x", "--verbose", "y"]);
            expect(result.stderr).to.equal("");
            expect(JSON.parse(result.stdout)).to.deep.equal({
                flags: { name: "x" },
                args: ["y"],
                global: { verbose: true },
            });
        });

        it("does not report the error when printing help", async () => {
            const result = await runWithInputs(app, ["tag", "--name", "--verbose", "--help"]);
            expect(result.stderr).to.equal("");
            expect(result.stdout).to.include("USAGE");
        });
    });

    describe("integration context", () => {
        class ClassContext {
            readonly #secret = "secret";
            readonly process: ReturnType<typeof buildContext>["context"]["process"];
            constructor(process: ReturnType<typeof buildContext>["context"]["process"]) {
                this.process = process;
            }
            getSecret(): string {
                return this.#secret;
            }
            async forCommand(info: CommandInfo<TestContext, GlobalFlags>): Promise<TestContext> {
                return { process: this.process, globalFlags: info.globalFlags };
            }
        }

        it("binds context methods so that they can access private class fields", async () => {
            const app = buildTestApp();
            const appWithIntegration = {
                ...app,
                integrations: {
                    ...app.integrations,
                    secret: {
                        flag: {
                            brief: "",
                            async run(this) {
                                const self = this as unknown as ClassContext;
                                // Methods are intentionally detached to verify that they are bound (with stable identity).
                                // eslint-disable-next-line @typescript-eslint/unbound-method
                                const { getSecret } = self;
                                // eslint-disable-next-line @typescript-eslint/unbound-method
                                expect(getSecret).to.equal(self.getSecret);
                                self.process.stdout.write(getSecret());
                            },
                        },
                    } satisfies StricliIntegration<TestContext>,
                },
            };
            const { context, stdout, stderr } = buildContext();
            await run(appWithIntegration, ["--secret"], new ClassContext(context.process));
            expect(stderr).not.toHaveBeenCalled();
            expect(stdout).toHaveBeenCalledWith("secret");
        });
    });

    describe("validation without global flags", () => {
        it("allows integration flags without aliases", () => {
            expect(() =>
                buildApplication<TestContext, GlobalFlags>(
                    root,
                    { name: "cli", globalFlags: buildTestApp().globalFlags as never },
                    { custom: { flag: { brief: "", run: () => {} } } },
                ),
            ).not.to.throw();
        });

        it("throws when global flag aliases are provided without any global flags", () => {
            expect(() =>
                buildApplication(root, {
                    name: "cli",
                    globalFlags: { aliases: { x: "missing" } } as never,
                }),
            ).to.throw("Global flag alias -x refers to an unknown global flag --missing");
        });
    });

    describe("completion edge cases", () => {
        const app = buildApplication<TestContext, GlobalFlags>(root, {
            name: "cli",
            completion: { includeAliases: true },
            globalFlags: {
                flags: buildTestApp().globalFlags!.flags as never,
                aliases: { p: "profile", v: "verbose" },
            },
        });

        async function completeViaIntegration(inputs: readonly string[]): Promise<readonly string[]> {
            const handleCompletions = vi.fn<(completions: readonly InputCompletion[]) => void>();
            const appWithIntegration = {
                ...app,
                integrations: {
                    ...app.integrations,
                    complete: complete<TestContext>({
                        brief: "",
                        includeAliases: true,
                        includeHiddenRoutes: false,
                        handleCompletions,
                    }),
                },
            };
            const { context } = buildContext();
            await run(appWithIntegration, ["--complete", "cli", ...inputs], context);
            return handleCompletions.mock.calls[0]![0].map(({ completion }) => completion);
        }

        async function completeViaDeprecatedFunction(inputs: readonly string[]): Promise<readonly string[]> {
            const { context } = buildContext();
            // eslint-disable-next-line @typescript-eslint/no-deprecated
            const completions = await proposeCompletions(app as never, inputs, context as never);
            return completions.map(({ completion }) => completion);
        }

        for (const [name, completeInputs] of [
            ["integration", completeViaIntegration],
            ["proposeCompletions", completeViaDeprecatedFunction],
        ] as const) {
            describe(`via ${name}`, () => {
                it("does not propose global flags at route map for empty partial input", async () => {
                    const completions = await completeInputs([""]);
                    expect(completions).to.have.members(["deploy", "config"]);
                });

                it("proposes global flags at route map for flag-like partial input", async () => {
                    const completions = await completeInputs(["-"]);
                    expect(completions).to.include.members(["--profile", "-p", "-v"]);
                });

                it("proposes values for pending global flag at route map", async () => {
                    const completions = await completeInputs(["--region", ""]);
                    expect(completions).to.have.members(["us", "eu"]);
                });

                it("proposes batch with command alias last", async () => {
                    const completions = await completeInputs(["deploy", "-vf"]);
                    expect(completions).to.deep.equal(["-vf", "-vfp"]);
                });

                it("proposes batch with global alias last", async () => {
                    const completions = await completeInputs(["deploy", "-fv"]);
                    expect(completions).to.deep.equal(["-fv", "-fvp"]);
                });

                it("extends command alias with global aliases", async () => {
                    const completions = await completeInputs(["deploy", "-f"]);
                    expect(completions).to.deep.equal(["-f", "-fp", "-fv"]);
                });

                it("extends global alias with command aliases", async () => {
                    const completions = await completeInputs(["deploy", "-v"]);
                    expect(completions).to.deep.equal(["-v", "-vp", "-vf"]);
                });

                it("does not propose batch with unknown alias", async () => {
                    const completions = await completeInputs(["deploy", "-vx"]);
                    expect(completions).to.deep.equal([]);
                });

                it("does not propose batch with unknown global alias", async () => {
                    const completions = await completeInputs(["deploy", "-fx"]);
                    expect(completions).to.deep.equal([]);
                });

                it("does not propose batch with global alias that expects a value", async () => {
                    const completions = await completeInputs(["deploy", "-fp"]);
                    expect(completions).to.deep.equal([]);
                });

                it("proposes global alias that expects a value", async () => {
                    const completions = await completeInputs(["deploy", "-p"]);
                    expect(completions).to.include("-p");
                });

                it("does not extend batch with positional values", async () => {
                    const echo = buildCommand({
                        func(this: TestContext, _: { readonly force: boolean }, value: string) {},
                        parameters: {
                            flags: { force: { kind: "boolean", brief: "Force", default: false } },
                            aliases: { f: "force" },
                            positional: {
                                kind: "tuple",
                                parameters: [{ brief: "", parse: String, proposeCompletions: () => ["-fz"] }],
                            },
                        },
                        docs: { brief: "" },
                    });
                    const echoApp = buildApplication<TestContext, GlobalFlags>(echo, {
                        name: "cli",
                        completion: { includeAliases: true },
                        globalFlags: app.globalFlags as never,
                    });
                    const { context } = buildContext();
                    // eslint-disable-next-line @typescript-eslint/no-deprecated
                    const completions = await proposeCompletions(echoApp as never, ["-f"], context as never);
                    expect(completions.map(({ completion }) => completion)).to.deep.equal(["-f", "-fp", "-fv"]);
                });

                it("does not propose command completions when scan found errors", async () => {
                    const completions = await completeInputs(["deploy", "-fp", ""]);
                    expect(completions).not.to.include("staging");
                });
            });
        }
    });

    describe("command context", () => {
        type ContextWithGlobalFlags = CommandContext & GlobalFlagsContext<GlobalFlags>;

        const seenContexts: ContextWithGlobalFlags[] = [];
        const show = buildCommand({
            func(this: ContextWithGlobalFlags, _: {}, value: string) {
                seenContexts.push(this);
                this.process.stdout.write(JSON.stringify({ value, global: this.globalFlags }));
            },
            parameters: {
                positional: {
                    kind: "tuple",
                    parameters: [
                        {
                            brief: "",
                            parse: String,
                            placeholder: "value",
                            proposeCompletions(this: ContextWithGlobalFlags) {
                                return [`profile-${this.globalFlags.profile ?? "none"}`];
                            },
                        },
                    ],
                },
            },
            docs: { brief: "" },
        });

        function buildContextApp(integrations?: Record<string, StricliIntegration<CommandContext>>) {
            return buildApplication<CommandContext, GlobalFlags>(
                buildRouteMap({ routes: { show }, docs: { brief: "" } }),
                { name: "cli", globalFlags: buildTestApp().globalFlags as never },
                integrations,
            );
        }

        it("adds global flags to static context without modifying it", async () => {
            seenContexts.length = 0;
            const { context, stdout, stderr } = buildContext();
            const staticContext = { process: context.process };
            await run(buildContextApp(), ["-p", "prod", "show", "x"], staticContext);
            expect(stderr).not.toHaveBeenCalled();
            expect(JSON.parse(stdout.mock.calls[0]![0])).to.deep.equal({
                value: "x",
                global: { profile: "prod", verbose: false },
            });
            expect(staticContext).not.to.have.property("globalFlags");
            expect("globalFlags" in seenContexts[0]!).to.equal(true);
            expect("process" in seenContexts[0]!).to.equal(true);
        });

        it("adds global flags to context from forCommand, overriding existing property", async () => {
            const { context, stdout } = buildContext();
            await run(buildContextApp(), ["show", "x", "--verbose"], {
                process: context.process,
                forCommand: () => ({ process: context.process, globalFlags: "overridden" }),
            });
            expect(JSON.parse(stdout.mock.calls[0]![0])).to.deep.equal({ value: "x", global: { verbose: true } });
        });

        it("preserves class instances, getters, and private fields", async () => {
            seenContexts.length = 0;
            class ClassContext {
                readonly #secret = "secret";
                readonly process: CommandContext["process"];
                constructor(process: CommandContext["process"]) {
                    this.process = process;
                }
                get secret(): string {
                    return this.#secret;
                }
                getSecret(): string {
                    return this.#secret;
                }
            }
            const { context, stderr } = buildContext();
            await run(buildContextApp(), ["show", "x"], new ClassContext(context.process));
            expect(stderr).not.toHaveBeenCalled();
            const seen = seenContexts[0] as unknown as ClassContext & ContextWithGlobalFlags;
            expect(seen).to.be.instanceOf(ClassContext);
            expect(seen.secret).to.equal("secret");
            expect(seen.getSecret()).to.equal("secret");
            expect(seen.globalFlags).to.deep.equal({ profile: undefined, verbose: false, region: undefined });
        });

        it("provides global flags to lifecycle hooks via context", async () => {
            const hookContexts: unknown[] = [];
            const app = buildContextApp({
                hooks: {
                    hooks: {
                        "command:start"() {
                            hookContexts.push((this as ContextWithGlobalFlags).globalFlags);
                        },
                    },
                },
            });
            const { context } = buildContext();
            await run(app, ["--verbose", "show", "x"], { process: context.process });
            expect(hookContexts).to.deep.equal([{ profile: undefined, verbose: true, region: undefined }]);
        });

        it("adds global flags to context returned by forCommand for integrations", async () => {
            const integrationContexts: unknown[] = [];
            const app = buildContextApp({
                describe: {
                    flag: {
                        brief: "",
                        global: true,
                        async run(this, _app, { result }) {
                            if ("forCommand" in this) {
                                const target = result.target as CommandInfo["target"];
                                const commandContext = await this.forCommand({ ...result, target });
                                integrationContexts.push((commandContext as ContextWithGlobalFlags).globalFlags);
                            }
                        },
                    },
                },
            });
            const { context } = buildContext();
            await run(app, ["-p", "prod", "show", "--describe"], {
                process: context.process,
                forCommand: () => ({ process: context.process }),
            });
            expect(integrationContexts).to.deep.equal([{ profile: "prod", verbose: false, region: undefined }]);
        });

        it("does not wrap context when application has no global flags", async () => {
            const seen: unknown[] = [];
            const noGlobals = buildApplication(
                buildCommand({
                    func(this: CommandContext) {
                        seen.push(this);
                    },
                    parameters: {},
                    docs: { brief: "" },
                }),
                { name: "cli" },
            );
            const { context } = buildContext();
            const staticContext = { process: context.process };
            await run(noGlobals, [], staticContext);
            expect(seen[0]).to.equal(staticContext);
        });

        describe("completions", () => {
            async function completeViaIntegration(
                inputs: readonly string[],
                context: StricliDynamicCommandContext<CommandContext>,
            ): Promise<readonly string[]> {
                const handleCompletions = vi.fn<(completions: readonly InputCompletion[]) => void>();
                const app = buildContextApp({
                    complete: complete<CommandContext>({
                        brief: "",
                        includeAliases: true,
                        includeHiddenRoutes: false,
                        handleCompletions,
                    }),
                });
                await run(app, ["--complete", "cli", ...inputs], context);
                return handleCompletions.mock.calls[0]![0].map(({ completion }) => completion);
            }

            async function completeViaDeprecatedFunction(
                inputs: readonly string[],
                context: StricliDynamicCommandContext<CommandContext>,
            ): Promise<readonly string[]> {
                // eslint-disable-next-line @typescript-eslint/no-deprecated
                const completions = await proposeCompletions(buildContextApp() as never, inputs, context as never);
                return completions.map(({ completion }) => completion);
            }

            for (const [name, completeInputs] of [
                ["integration", completeViaIntegration],
                ["proposeCompletions", completeViaDeprecatedFunction],
            ] as const) {
                describe(`via ${name}`, () => {
                    it("provides global flags to parsers with static context", async () => {
                        const { context } = buildContext();
                        const completions = await completeInputs(["-p", "prod", "show", ""], {
                            process: context.process,
                        });
                        expect(completions).to.include("profile-prod");
                    });

                    it("provides global flags to parsers with context from forCommand", async () => {
                        const { context } = buildContext();
                        const completions = await completeInputs(["show", "-p", "dev", ""], {
                            process: context.process,
                            forCommand: () => ({ process: context.process }),
                        });
                        expect(completions).to.include("profile-dev");
                    });
                });
            }
        });
    });
});
