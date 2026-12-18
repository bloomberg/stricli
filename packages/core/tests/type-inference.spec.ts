// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.

// The following tests exist to validate the type inference and type checking of the framework.
// They do not test any runtime behavior and do not need to be executed as part of the test suite.

import { it } from "vitest";
import {
    buildApplication,
    buildCommand,
    buildRouteMap,
    numberParser,
    run,
    type Application,
    type CommandContext,
    type CommandInfo,
    type GlobalFlagsContext,
    type TypedFlagParameter,
} from "../src";

it("", () => {
    type Flags = { foo: boolean };
    const command = buildCommand({
        docs: {
            brief: "",
        },
        func({ foo }: Flags) {
            this.process.stdout.write(`foo=${foo}`);
        },
        parameters: {
            flags: {
                foo: {
                    brief: "",
                    kind: "boolean",
                },
            },
        },
    });
});

it("", () => {
    type Flags = { foo: boolean };
    const foo: TypedFlagParameter<boolean> = {
        brief: "",
        kind: "boolean",
    };
    const command = buildCommand({
        docs: {
            brief: "",
        },
        func({ foo }: Flags) {
            this.process.stdout.write(`foo=${foo}`);
        },
        parameters: {
            flags: {
                foo,
            },
        },
    });
});

it("", () => {
    type Flags = { foo: boolean };
    const command = buildCommand({
        docs: {
            brief: "",
        },
        func(this: CommandContext, { foo }: Flags) {
            this.process.stdout.write(`foo=${foo}`);
        },
        parameters: {
            flags: {
                foo: {
                    brief: "",
                    kind: "boolean",
                },
            },
        },
    });
});

it("", () => {
    type Flags = { foo: boolean };
    const command = buildCommand({
        docs: {
            brief: "",
        },
        func: function ({ foo }: Flags) {
            this.process.stdout.write(`foo=${foo}`);
        },
        parameters: {
            flags: {
                foo: {
                    brief: "",
                    kind: "boolean",
                },
            },
        },
    });
});

it("", () => {
    type Flags = { foo: boolean };
    const foo: TypedFlagParameter<boolean> = {
        brief: "",
        kind: "boolean",
    };
    const command = buildCommand({
        docs: {
            brief: "",
        },
        func: function ({ foo }: Flags) {
            this.process.stdout.write(`foo=${foo}`);
        },
        parameters: {
            flags: {
                foo,
            },
        },
    });
});

it("", () => {
    type Flags = { foo: boolean };
    const command = buildCommand({
        docs: {
            brief: "",
        },
        func: function (this: CommandContext, { foo }: Flags) {
            this.process.stdout.write(`foo=${foo}`);
        },
        parameters: {
            flags: {
                foo: {
                    brief: "",
                    kind: "boolean",
                },
            },
        },
    });
});

it("", () => {
    type Flags = { foo: boolean };
    const func = function (this: CommandContext, { foo }: Flags) {
        this.process.stdout.write(`foo=${foo}`);
    };
    const command = buildCommand({
        docs: {
            brief: "",
        },
        func,
        parameters: {
            flags: {
                foo: {
                    brief: "",
                    kind: "boolean",
                },
            },
        },
    });
});

it("", () => {
    interface CustomContext extends CommandContext {
        readonly __custom__: symbol;
    }

    const command = buildCommand({
        loader: async () => {
            return { default(this: CustomContext) {} };
        },
        parameters: {
            flags: {},
            positional: {
                kind: "tuple",
                parameters: [],
            },
        },
        docs: {
            brief: "",
        },
    });

    // This is not a runtime test and will fail to compile if inference is broken
    buildRouteMap({
        routes: {
            alpha: command,
            bravo: command,
        },
        defaultCommand: "alpha",
        docs: { brief: "route map with custom context" },
    });
});

it("", () => {
    // This is not a runtime test and will fail to compile if inference is broken
    buildCommand({
        func: async (flags: unknown, ...args: unknown[]) => {},
        parameters: {
            flags: {},
            positional: {
                kind: "array",
                parameter: {
                    brief: "",
                    parse: String,
                    optional: true,
                },
            },
        },
        docs: {
            brief: "",
        },
    });
});

it("", () => {
    buildCommand({
        func: async (flags: any, ...args: any[]) => {},
        parameters: {
            flags: {},
            positional: {
                kind: "array",
                parameter: {
                    brief: "",
                    parse: String,
                    optional: true,
                },
            },
        },
        docs: {
            brief: "",
        },
    });
});

it("", () => {
    const command = buildCommand({
        func: async (flags: { count?: number }, text: string) => {},
        parameters: {
            flags: {
                count: {
                    brief: "",
                    kind: "parsed",
                    parse: numberParser,
                    optional: true,
                },
            },
            positional: {
                kind: "tuple",
                parameters: [
                    {
                        brief: "",
                        parse: String,
                    },
                ],
            },
        },
        docs: {
            brief: "",
        },
    });
});

it("", () => {
    const command = buildCommand({
        func: async (flags: { count?: number }) => {},
        // @ts-expect-error flag definition is still required even if the flag is optional at runtime and it has to be defined in parameters
        parameters: {},
        docs: {
            brief: "",
        },
    });
});

it("", () => {
    const command = buildCommand({
        func: async (flags: { count?: number }) => {},
        parameters: {
            // @ts-expect-error flag definition is still required even if the flag is optional at runtime
            flags: {},
        },
        docs: {
            brief: "",
        },
    });
});

it("global flags require explicit type argument", () => {
    // Only type checked, never executed as some of these calls would throw at runtime.
    const typeOnly = () => {
        const command = buildCommand({
            docs: { brief: "" },
            func() {},
            parameters: {},
        });
        const app = buildApplication<CommandContext, { readonly profile?: string; readonly verbose: boolean }>(
            command,
            {
                name: "cli",
                globalFlags: {
                    flags: {
                        profile: { kind: "parsed", parse: String, brief: "", optional: true },
                        verbose: { kind: "boolean", brief: "" },
                    },
                    aliases: { p: "profile" },
                },
            },
        );
        void run(app, [], {
            process,
            forCommand({ globalFlags }) {
                const profile: string | undefined = globalFlags.profile;
                const verbose: boolean = globalFlags.verbose;
                // @ts-expect-error unknown global flag
                void globalFlags.unknown;
                return { process: { stdout: { write: () => {} }, stderr: { write: () => {} } } };
            },
        });

        // @ts-expect-error global flags cannot be inferred without an explicit type argument
        buildApplication(command, {
            name: "cli",
            globalFlags: {
                flags: {
                    profile: { kind: "parsed", parse: String, brief: "" },
                },
            },
        });

        // @ts-expect-error global flags must be provided when type argument has keys
        buildApplication<CommandContext, { readonly verbose: boolean }>(command, { name: "cli" });

        // @ts-expect-error flag kind must match type
        buildApplication<CommandContext, { readonly verbose: boolean }>(command, {
            name: "cli",
            globalFlags: {
                flags: {
                    verbose: { kind: "counter", brief: "" },
                },
            },
        });

        // @ts-expect-error alias must refer to a global flag
        buildApplication<CommandContext, { readonly verbose: boolean }>(command, {
            name: "cli",
            globalFlags: {
                flags: { verbose: { kind: "boolean", brief: "" } },
                aliases: { x: "unknown" },
            },
        });
    };
    void typeOnly;
});

it("global flags are backwards compatible for applications without global flags", () => {
    // Only type checked, never executed.
    const typeOnly = (info: Omit<CommandInfo, "globalFlags">, app: Application<CommandContext>) => {
        // Existing code that builds `CommandInfo` without global flags still compiles.
        const withoutGlobalFlags: CommandInfo = info;
        void withoutGlobalFlags;

        // @ts-expect-error global flags are required when the application defines them
        const missingGlobalFlags: CommandInfo<CommandContext, { readonly verbose: boolean }> = info;
        void missingGlobalFlags;

        // Manually constructed applications (without `globalFlags`) are still valid.
        const manualApp: Application<CommandContext> = {
            root: app.root,
            config: app.config,
            defaultText: app.defaultText,
            integrations: app.integrations,
        };
        void manualApp;
    };
    void typeOnly;
});

it("global flags are available to commands via context", () => {
    // Only type checked, never executed.
    const typeOnly = () => {
        type GlobalFlags = { readonly verbose?: boolean };
        const usesGlobalFlags = buildCommand({
            docs: { brief: "" },
            func(this: CommandContext & GlobalFlagsContext<GlobalFlags>) {
                const verbose: boolean | undefined = this.globalFlags.verbose;
                void verbose;
            },
            parameters: {},
        });
        const plain = buildCommand({
            docs: { brief: "" },
            func(this: CommandContext) {},
            parameters: {},
        });
        const root = buildRouteMap({ routes: { usesGlobalFlags, plain }, docs: { brief: "" } });
        const globalFlags = { flags: { verbose: { kind: "boolean", brief: "", optional: true } } } as const;

        // Commands that use global flags can be mixed with commands that do not, and the provided context
        // does not need to include the global flags.
        const app = buildApplication<CommandContext, GlobalFlags>(root, { name: "cli", globalFlags });
        void run(app, [], { process });
        buildApplication<CommandContext, GlobalFlags>(usesGlobalFlags, { name: "cli", globalFlags });

        // Without global flags, the context provided to `run` must include `globalFlags` instead.
        const appWithoutGlobalFlags = buildApplication(root, { name: "cli" });
        // @ts-expect-error context must provide `globalFlags` when the application does not define global flags
        void run(appWithoutGlobalFlags, [], { process });
        void run(appWithoutGlobalFlags, [], { process, globalFlags: { verbose: true } });

        // @ts-expect-error global flag types must match the types that the commands use
        buildApplication<CommandContext, { readonly verbose: number }>(usesGlobalFlags, {
            name: "cli",
            globalFlags: { flags: { verbose: { kind: "counter", brief: "" } } },
        });
    };
    void typeOnly;
});
