// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.

import { looseBooleanParser } from "./parameter/parser/boolean";
import type { BaseFlags, NoGlobalFlags } from "./parameter/types";
import type { Command } from "./routing/command/types";
import type { RouteScanResult } from "./routing/scanner";
import type { Awaitable } from "./util/types";

/**
 * Minimal expected interface for an output stream; used to narrow the types of NodeJS's stdout/stderr.
 */
export interface Writable {
    /**
     * Write the provided string to this stream.
     */
    readonly write: (str: string) => void;
    /**
     * Determine the available color depth of the underlying stream.
     * Environment variables are also provided to control or suppress color output.
     */
    readonly getColorDepth?: (env?: Readonly<Partial<Record<string, string>>>) => number;
}

interface WritableStreams {
    /**
     * Contains a writable stream connected to stdout (fd 1).
     */
    readonly stdout: Writable;
    /**
     * Contains a writable stream connected to stderr (fd 2).
     */
    readonly stderr: Writable;
}

/**
 * Command-level context that provides necessary process information and is available to all command runs.
 * This type should be extended to include context specific to your command implementations.
 */
export interface CommandContext {
    readonly process: WritableStreams;
}

/**
 * Simple interface that mirrors NodeJS.Process but only requires the minimum API required by Stricli.
 */
export interface StricliProcess extends WritableStreams {
    /**
     * Object that stores all available environment variables.
     *
     * @see {@link EnvironmentVariableName} for variable names used by Stricli.
     */
    readonly env?: Readonly<Partial<Record<string, string>>>;
    /**
     * A number which will be the process exit code.
     */
    exitCode?: number | string | null;
}

/**
 * Environment variable names used by Stricli.
 *
 * - `STRICLI_SKIP_VERSION_CHECK` - If specified and non-0, skips the latest version check.
 * - `STRICLI_NO_COLOR` - If specified and non-0, disables ANSI terminal coloring.
 */
export type EnvironmentVariableName = "STRICLI_SKIP_VERSION_CHECK" | "STRICLI_NO_COLOR";

/**
 * @internal
 */
export function checkEnvironmentVariable(process: StricliProcess, varName: EnvironmentVariableName): boolean {
    const value = process.env?.[varName];
    return typeof value === "string" && looseBooleanParser(value);
}

/**
 * Top-level context that provides necessary process information to Stricli internals.
 */
export interface ApplicationContext extends CommandContext {
    readonly process: StricliProcess;
    /**
     * A string that represents the current user's locale.
     * It is passed to {@link LocalizationConfiguration.loadText} which provides the text for Stricli to use
     * when formatting built-in output.
     */
    readonly locale?: string;
}

/**
 * Context property that Stricli provides to every command of an application that defines global flags.
 * Include this in the type of `this` for a command implementation to access the parsed global flags.
 *
 * @example
 * ```ts
 * function impl(this: CommandContext & GlobalFlagsContext<{ readonly verbose: boolean }>, flags: {}) {
 *     if (this.globalFlags.verbose) {
 *         // ...
 *     }
 * }
 * ```
 */
export interface GlobalFlagsContext<GLOBAL_FLAGS extends BaseFlags> {
    /**
     * Parsed values of the application's global flags.
     * Added by Stricli to the command context, overriding any existing property with the same name.
     */
    readonly globalFlags: GLOBAL_FLAGS;
}

/**
 * The context that is available to the commands of an application with the given global flags.
 * If the application does not define any global flags, this is just the provided context.
 */
export type CommandContextWithGlobalFlags<CONTEXT extends CommandContext, GLOBAL_FLAGS extends BaseFlags> = [
    keyof GLOBAL_FLAGS,
] extends [never]
    ? CONTEXT
    : CONTEXT & GlobalFlagsContext<GLOBAL_FLAGS>;

/**
 * Contextual information about the current command.
 */
export type CommandInfo<
    CONTEXT extends CommandContext = CommandContext,
    GLOBAL_FLAGS extends BaseFlags = NoGlobalFlags,
> = RouteScanResult<CONTEXT> & {
    /**
     * The target that was found by the scanner for the given inputs.
     * When provided as part of CommandInfo, this will always be a command.
     */
    readonly target: Command<CONTEXT>;
} & CommandInfoGlobalFlags<GLOBAL_FLAGS>;

/**
 * Global flags portion of {@link CommandInfo}.
 * The property is optional for applications without global flags, so that existing code that builds a
 * `CommandInfo` (ex: integrations calling `forCommand`) does not need to provide it.
 */
export type CommandInfoGlobalFlags<GLOBAL_FLAGS extends BaseFlags> = [keyof GLOBAL_FLAGS] extends [never]
    ? {
          /**
           * Parsed values of the application's global flags.
           * When Stricli calls `forCommand`, this is always provided (as an empty object if the application does not
           * define any global flags). It may be `undefined` when an integration calls `forCommand` directly.
           */
          readonly globalFlags?: GLOBAL_FLAGS;
      }
    : {
          /**
           * Parsed values of the application's global flags.
           */
          readonly globalFlags: GLOBAL_FLAGS;
      };

/**
 * Function to build a generic CommandContext given the current command information.
 */
export type StricliCommandContextBuilder<
    CONTEXT extends CommandContext,
    GLOBAL_FLAGS extends BaseFlags = NoGlobalFlags,
> = (info: CommandInfo<CONTEXT, GLOBAL_FLAGS>) => Awaitable<CONTEXT>;

/**
 * Dynamic context for command that contains either the generic CommandContext or simply the more limited
 * ApplicationContext and a method that builds a specific instance of the generic CommandContext.
 */
export type StricliDynamicCommandContext<
    CONTEXT extends CommandContext,
    GLOBAL_FLAGS extends BaseFlags = NoGlobalFlags,
> = ApplicationContext &
    (
        | CONTEXT
        | {
              /**
               * Method to build specific CommandContext instance for the current command.
               */
              readonly forCommand: StricliCommandContextBuilder<CONTEXT, GLOBAL_FLAGS>;
          }
    );
