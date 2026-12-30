// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import { describe, expect, it } from "vitest";
import {
    buildApplication,
    buildCommand,
    help,
    run,
    text_en,
    type Application,
    type CommandContext,
    type HelpSection,
    buildRouteMap,
} from "../../../src";
import { buildFakeContext } from "../../fakes/context";
import { runResultSerializer, type ApplicationRunResult } from "../../snapshot-serializers";

// Register custom snapshot serializers
expect.addSnapshotSerializer(runResultSerializer);

async function runWithInputs(
    app: Application<CommandContext>,
    inputs: readonly string[],
    ...args: Parameters<typeof buildFakeContext>
): Promise<ApplicationRunResult> {
    const context = buildFakeContext(...args);
    await run(app, inputs, context);
    return {
        stdout: context.process.stdout.write.mock.calls.map(([text]) => text).join(""),
        stderr: context.process.stderr.write.mock.calls.map(([text]) => text).join(""),
        exitCode: context.process.exitCode,
    };
}

function buildCommandForFormattingTests() {
    return buildCommand({
        func: async (flags: { camelCase: boolean; alias: boolean; optional?: string }) => {},
        parameters: {
            positional: {
                kind: "tuple",
                parameters: [],
            },
            flags: {
                camelCase: {
                    brief: "camelCase",
                    kind: "boolean",
                },
                alias: {
                    brief: "alias",
                    kind: "boolean",
                },
                optional: {
                    brief: "optional",
                    kind: "parsed",
                    parse: String,
                    optional: true,
                },
            },
            aliases: {
                a: "alias",
            },
        },
        docs: {
            brief: "basic command",
        },
    });
}

describe("help integration", () => {
    describe("via config (default integration)", () => {
        const command = buildCommandForFormattingTests();

        describe("default config", () => {
            // GIVEN
            const app = buildApplication(command, {
                name: "cli",
            });

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });

            it("alias, with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["-h"]);
                expect(result).toMatchSnapshot();
            });

            it("alias, no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["-h"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });

        describe("useAliasInUsageLine is true", () => {
            // GIVEN
            const app = buildApplication(command, {
                name: "cli",
                documentation: {
                    useAliasInUsageLine: true,
                },
            });

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });

        describe("onlyRequiredInUsageLine is true", () => {
            // GIVEN
            const app = buildApplication(command, {
                name: "cli",
                documentation: {
                    onlyRequiredInUsageLine: true,
                },
            });

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });

        describe("caseStyle converts to kebab when allowed for scan", () => {
            // GIVEN
            const app = buildApplication(command, {
                name: "cli",
                scanner: {
                    caseStyle: "allow-kebab-for-camel",
                },
                documentation: {
                    caseStyle: "convert-camel-to-kebab",
                },
            });

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });

        it("fails when caseStyle converts to kebab but scan is original", () => {
            expect(() =>
                buildApplication(command, {
                    name: "cli",
                    scanner: {
                        caseStyle: "original",
                    },
                    documentation: {
                        caseStyle: "convert-camel-to-kebab",
                    },
                }),
            ).to.throw("Cannot convert route and flag names on display (convert-camel-to-kebab) but scan as original");
        });
    });

    describe("via integration args", () => {
        const command = buildCommandForFormattingTests();

        describe("default config", () => {
            // GIVEN
            const app = buildApplication(
                command,
                {
                    name: "cli",
                },
                {
                    help: help({
                        brief: text_en.briefs.help,
                        formatting: {
                            caseStyle: "original",
                            onlyRequiredInUsageLine: false,
                            useAliasInUsageLine: false,
                        },
                    }),
                },
            );

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });

        describe("useAliasInUsageLine is true", () => {
            // GIVEN
            const app = buildApplication(
                command,
                {
                    name: "cli",
                },
                {
                    help: help({
                        brief: text_en.briefs.help,
                        formatting: {
                            caseStyle: "original",
                            onlyRequiredInUsageLine: false,
                            useAliasInUsageLine: true,
                        },
                    }),
                },
            );

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });

        describe("onlyRequiredInUsageLine is true", () => {
            // GIVEN
            const app = buildApplication(
                command,
                {
                    name: "cli",
                },
                {
                    help: help({
                        brief: text_en.briefs.help,
                        formatting: {
                            caseStyle: "original",
                            onlyRequiredInUsageLine: true,
                            useAliasInUsageLine: false,
                        },
                    }),
                },
            );

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });

        describe("caseStyle converts to kebab when allowed for scan", () => {
            // GIVEN
            const app = buildApplication(
                command,
                {
                    name: "cli",
                    scanner: {
                        caseStyle: "allow-kebab-for-camel",
                    },
                },
                {
                    help: help({
                        brief: text_en.briefs.help,
                        formatting: {
                            caseStyle: "convert-camel-to-kebab",
                            onlyRequiredInUsageLine: false,
                            useAliasInUsageLine: false,
                        },
                    }),
                },
            );

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });

        it("fails when caseStyle converts to kebab but scan is original", () => {
            expect(() =>
                buildApplication(
                    command,
                    {
                        name: "cli",
                        scanner: {
                            caseStyle: "original",
                        },
                    },
                    {
                        help: help({
                            brief: text_en.briefs.help,
                            formatting: {
                                caseStyle: "convert-camel-to-kebab",
                                onlyRequiredInUsageLine: false,
                                useAliasInUsageLine: false,
                            },
                        }),
                    },
                ),
            ).to.throw("Cannot convert route and flag names on display (convert-camel-to-kebab) but scan as original");
        });

        describe("no alias", () => {
            // GIVEN
            const app = buildApplication(
                command,
                {
                    name: "cli",
                },
                {
                    help: help({
                        brief: text_en.briefs.help,
                        alias: false,
                        formatting: {
                            caseStyle: "original",
                            onlyRequiredInUsageLine: false,
                            useAliasInUsageLine: false,
                        },
                    }),
                },
            );

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });

            it("alias, with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["-h"]);
                expect(result).toMatchSnapshot();
            });

            it("alias, no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["-h"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });

        describe("non-standard alias", () => {
            // GIVEN
            const app = buildApplication(
                command,
                {
                    name: "cli",
                },
                {
                    help: help({
                        brief: text_en.briefs.help,
                        alias: "H",
                        formatting: {
                            caseStyle: "original",
                            onlyRequiredInUsageLine: false,
                            useAliasInUsageLine: false,
                        },
                    }),
                },
            );

            it("with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"]);
                expect(result).toMatchSnapshot();
            });

            it("no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });

            it("alias, with ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["-H"]);
                expect(result).toMatchSnapshot();
            });

            it("alias, no ansi color", async () => {
                // WHEN
                const result = await runWithInputs(app, ["-H"], { colorDepth: 0 });
                expect(result).toMatchSnapshot();
            });
        });
    });
    it("supports custom help section ordering", async () => {
        // GIVEN
        const command = buildCommandForFormattingTests();

        const config = {
            name: "cli",
            helpSectionOrder: ["description", "usage", "aliases", "flags", "arguments", "commands"],
        } as const;

        const app = buildApplication(command, config);

        // WHEN
        const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });

        // THEN
        expect(result.stdout).toMatch(/^basic command\n\nUSAGE\n/);
    });
    it("supports custom help section ordering for route maps", async () => {
        // GIVEN
        const command = buildCommandForFormattingTests();

        const routeMap = buildRouteMap({
            routes: {
                sub: command,
            },
            docs: {
                brief: "root route map",
            },
        });

        const app = buildApplication(routeMap, {
            name: "cli",
            helpSectionOrder: ["description", "commands", "usage", "aliases", "flags", "arguments"],
        });

        // WHEN
        const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });

        // THEN
        expect(result.stdout).toMatch(/^root route map\n\nCOMMANDS\n/);

        expect(result.stdout).toContain("\n\nUSAGE\n");
    });
    describe("help section ordering", () => {
        const command = buildCommandForFormattingTests();

        const defaultOrder: readonly HelpSection[] = [
            "usage",
            "description",
            "aliases",
            "flags",
            "arguments",
            "commands",
        ];

        const customOrder: readonly HelpSection[] = [
            "description",
            "aliases",
            "arguments",
            "commands",
            "usage",
            "flags",
        ];
        const invalidOrders: {
            label: string;
            order: unknown;
        }[] = [
            {
                label: "a missing section",
                order: defaultOrder.slice(0, -1),
            },
            {
                label: "a duplicate section",
                order: [...defaultOrder.slice(0, -1), "usage"],
            },
            {
                label: "an unknown section",
                order: [...defaultOrder.slice(0, -1), "unknown"],
            },
            {
                label: "an extra section",
                order: [...defaultOrder, "usage"],
            },
            {
                label: "an empty array",
                order: [],
            },
            {
                label: "a non-array value",
                order: "usage",
            },
        ];

        it.each(invalidOrders)("rejects $label", ({ order }) => {
            expect(() =>
                buildApplication(command, {
                    name: "cli",
                    helpSectionOrder: order as readonly HelpSection[],
                }),
            ).toThrow("helpSectionOrder must include each help section exactly once");
        });
        it("preserves the default help output", async () => {
            // GIVEN
            const defaultApp = buildApplication(command, {
                name: "cli",
            });

            const configuredApp = buildApplication(command, {
                name: "cli",
                helpSectionOrder: defaultOrder,
            });

            // WHEN
            const defaultResult = await runWithInputs(defaultApp, ["--help"], { colorDepth: 0 });

            const configuredResult = await runWithInputs(configuredApp, ["--help"], { colorDepth: 0 });

            // THEN
            expect(configuredResult).toEqual(defaultResult);
        });
        it("omits inapplicable sections without extra separators", async () => {
            const app = buildApplication(command, {
                name: "cli",
                helpSectionOrder: customOrder,
            });

            const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });

            expect(result.stdout).toMatch(/^basic command\n\nUSAGE\n/);

            expect(result.stdout).not.toContain("\nALIASES\n");
            expect(result.stdout).not.toContain("\nARGUMENTS\n");
            expect(result.stdout).not.toContain("\nCOMMANDS\n");
            expect(result.stdout).not.toContain("\n\n\n");
        });
        it("reorders aliases and positional arguments", async () => {
            const commandWithArgument = buildCommand({
                func: (flags: Record<string, never>, filename: string) => {},
                parameters: {
                    flags: {},
                    positional: {
                        kind: "tuple",
                        parameters: [
                            {
                                brief: "Filename",
                                parse: String,
                            },
                        ],
                    },
                },
                docs: {
                    brief: "command with argument",
                },
            });

            const routeMap = buildRouteMap({
                routes: {
                    sub: commandWithArgument,
                },
                aliases: {
                    s: "sub",
                },
                docs: {
                    brief: "root route map",
                },
            });

            const app = buildApplication(routeMap, {
                name: "cli",
                helpSectionOrder: customOrder,
            });

            const result = await runWithInputs(app, ["sub", "--help"], { colorDepth: 0 });

            const sectionHeadings = result.stdout.split("\n\n").map((section) => section.split("\n")[0]);

            expect(sectionHeadings).toEqual(["command with argument", "ALIASES", "ARGUMENTS", "USAGE", "FLAGS"]);
        });
        it("preserves the validated order when the input array is mutated", async () => {
            // GIVEN
            const order: HelpSection[] = [...customOrder];

            const app = buildApplication(command, {
                name: "cli",
                helpSectionOrder: order,
            });

            // WHEN
            order.reverse();

            const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });

            // THEN
            expect(result.stdout).toMatch(/^basic command\n\nUSAGE\n/);
        });
        it("supports ordering with an explicit help integration", async () => {
            const app = buildApplication(
                command,
                {
                    name: "cli",
                    helpSectionOrder: customOrder,
                },
                {
                    help: help({
                        brief: text_en.briefs.help,
                        formatting: {
                            caseStyle: "original",
                            onlyRequiredInUsageLine: false,
                            useAliasInUsageLine: false,
                        },
                    }),
                },
            );

            const result = await runWithInputs(app, ["--help"], { colorDepth: 0 });

            expect(result.stdout).toMatch(/^basic command\n\nUSAGE\n/);
        });
    });
});
