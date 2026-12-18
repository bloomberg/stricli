// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import type { DisplayCaseStyle, ScannerConfiguration } from "../config";
import type { CommandContext } from "../context";
import type { AdditionalFlagDocumentation } from "../parameter/flag/formatting";
import {
    buildFlagInputClassifier,
    findFlagsByArgument,
    hasGlobalFlags,
    isFlagLikeInput,
    resolveAliases,
    UnsatisfiedFlagError,
    type ArgumentScannerError,
    type FlagInputClassification,
    type InternalFlagName,
} from "../parameter/scanner";
import type { AvailableAlias, GlobalFlagParameters } from "../parameter/types";
import { convertKebabCaseToCamelCase } from "../util/case-style";
import { CommandSymbol, type Command } from "./command/types";
import { RouteMapSymbol, type RouteMap } from "./route-map/types";
import type { RoutingTarget } from "./types";

/**
 * The result of scanning the inputs in order to find the correct target that was indicated.
 */
export type RouteScanResult<CONTEXT extends CommandContext> = {
    /**
     * The target that was found by the scanner for the given inputs.
     * This will be either a command or a route map, depending on the inputs and the structure of the application.
     */
    readonly target: RoutingTarget<CONTEXT>;
    /**
     * These are inputs that were not processed by the scanner, either because a route was already found or because they were otherwise irrelevant to the scanning process.
     * They have not been parsed or processed in any way, and are provided as-is for the caller to handle.
     *
     * When a command is targeted, these inputs will be processed by the command's argument scanner.
     */
    readonly unprocessedInputs: readonly string[];
    /**
     * The exact set of inputs that were used to reach the target, in the order they were provided.
     * This may include command aliases and is not always the "canonical" route to the target.
     */
    readonly prefix: readonly string[];
    /**
     * The other aliases for the route that was found, if any.
     * Does not include intermediate aliases for route maps that were traversed to reach the target.
     *
     * Results for each case style are provided, and the caller can choose which case style to use for display purposes.
     */
    readonly aliases: Readonly<Record<DisplayCaseStyle, readonly string[]>>;
};

/**
 * An additional flag that may be included with a command or route map.
 * Currently, these are only provided by integrations.
 */
export type AdditionalFlag = AdditionalFlagDocumentation & {
    /**
     * When `true`, this flag will be added to all commands and route maps in the application.
     * Otherwise, it will only be added to the root command or route map.
     */
    readonly global?: boolean;
    /**
     * When `true`, this flag will be included in completion proposals, if the partial input matches the flag or alias.
     */
    readonly complete?: boolean;
};

/**
 * Results of scanning for global flags during route scanning.
 * @internal
 */
export interface GlobalFlagScan {
    /**
     * Raw inputs that were claimed by global flags (including their values), in the order they were provided.
     * These inputs are not included in `unprocessedInputs`.
     */
    readonly inputs: readonly string[];
    /**
     * Errors for inputs that could not be scanned correctly due to global flags, which should be reported if a
     * command is run. For example, a global flag that is passed between a command flag and its value.
     */
    readonly errors: readonly ArgumentScannerError[];
    /**
     * State of global flag scanning after the last input.
     * - `accepting`: global flags can be specified in the next input.
     * - `awaiting-value`: the last input was a global flag that expects its value to be the next input.
     * - `escaped`: the argument escape sequence (`--`) was found, so no further inputs are global flags.
     */
    readonly state: "accepting" | "awaiting-value" | "escaped";
}

/**
 * @internal
 */
export type InternalRouteScanResult<
    FLAG extends AdditionalFlag,
    CONTEXT extends CommandContext,
> = RouteScanResult<CONTEXT> & {
    readonly activeFlag?: FLAG;
    readonly globalFlagScan: GlobalFlagScan;
};

/**
 * @internal
 */
export interface RouteNotFoundError<CONTEXT extends CommandContext> {
    readonly input: string;
    readonly routeMap: RouteMap<CONTEXT>;
}

/**
 * @internal
 */
export interface RouteScanner<FLAG extends AdditionalFlag, CONTEXT extends CommandContext> {
    readonly next: (input: string) => RouteNotFoundError<CONTEXT> | undefined;
    readonly finish: () => InternalRouteScanResult<FLAG, CONTEXT>;
}

/**
 * @internal
 */
export function buildRouteScanner<FLAG extends AdditionalFlag, CONTEXT extends CommandContext>(
    root: RoutingTarget<CONTEXT>,
    config: ScannerConfiguration,
    startingPrefix: readonly string[],
    additionalFlags: readonly FLAG[],
    globalFlags?: GlobalFlagParameters,
): RouteScanner<FLAG, CONTEXT> {
    const prefix = [...startingPrefix];
    const unprocessedInputs: string[] = [];
    const globalFlagInputs: string[] = [];
    const globalFlagErrors: ArgumentScannerError[] = [];
    const classifyGlobalFlagInput = hasGlobalFlags(globalFlags)
        ? buildFlagInputClassifier(globalFlags, config)
        : undefined;
    let globalFlagExpectsValue = false;

    // When there are global flags, track whether the last input was a command flag that expects a value, so that a
    // global flag between a command flag and its value is reported instead of silently shifting the value.
    // Route scanning only ever reaches a single command, so its classifier is built once on first use.
    let classifyCommandFlagInput: ((input: string) => FlagInputClassification | undefined) | undefined;
    let pendingCommandFlag: Extract<FlagInputClassification, { kind: "expects-value" }> | undefined;
    function trackCommandFlagInput(command: Command<CONTEXT>, input: string): void {
        if (!classifyGlobalFlagInput || treatInputsAsArguments) {
            return;
        }
        if (pendingCommandFlag && !isFlagLikeInput(input)) {
            // Input is the value of the pending command flag.
            pendingCommandFlag = void 0;
            return;
        }
        const { flags = {}, aliases = {} } = command.parameters;
        classifyCommandFlagInput ??= buildFlagInputClassifier({ flags, aliases }, config);
        const classification = classifyCommandFlagInput(input);
        pendingCommandFlag = classification?.kind === "expects-value" ? classification : void 0;
    }

    const flags = new Map<InternalFlagName, FLAG>();
    for (const additionalFlag of additionalFlags) {
        flags.set(additionalFlag.name as InternalFlagName, additionalFlag);
    }

    const aliases = new Map<AvailableAlias, InternalFlagName>();
    for (const additionalFlag of additionalFlags) {
        if (additionalFlag.aliases) {
            for (const alias of additionalFlag.aliases) {
                aliases.set(alias, additionalFlag.name as InternalFlagName);
            }
        }
    }

    const resolvedAliases = resolveAliases(flags, aliases, config.caseStyle);

    let activeFlag: FLAG | undefined;

    let parent: [RouteMap<CONTEXT>, string] | undefined;
    let current: RoutingTarget<CONTEXT> = root;

    let target: RoutingTarget<CONTEXT> | undefined;
    let treatInputsAsArguments = false;

    return {
        next: (input) => {
            if (!treatInputsAsArguments && config.allowArgumentEscapeSequence && input === "--") {
                treatInputsAsArguments = true;
                unprocessedInputs.push(input);
                return;
            }

            // Once an additional flag (ex: `--help` or `--complete`) is active, all remaining inputs are left unprocessed.
            if (!treatInputsAsArguments && !activeFlag && classifyGlobalFlagInput) {
                if (globalFlagExpectsValue) {
                    globalFlagExpectsValue = false;
                    // Flag-like inputs are never consumed as values of global flags, use `--flag=value` syntax instead.
                    // If the global flag still needed a value, the error will be reported when the global flags are parsed.
                    if (!isFlagLikeInput(input)) {
                        globalFlagInputs.push(input);
                        return;
                    }
                }
                const classification = classifyGlobalFlagInput(input);
                if (classification?.kind === "invalid-batch") {
                    // Input is left for the command, but this error is reported first.
                    globalFlagErrors.push(new UnsatisfiedFlagError(classification.externalFlagName));
                } else if (classification && pendingCommandFlag) {
                    if (!pendingCommandFlag.inferEmpty) {
                        globalFlagErrors.push(
                            new UnsatisfiedFlagError(
                                pendingCommandFlag.externalFlagName,
                                classification.externalFlagName,
                            ),
                        );
                    }
                    pendingCommandFlag = void 0;
                }
                if (classification?.kind === "split") {
                    // Global aliases are separated from the batch, the remaining aliases are processed as usual.
                    globalFlagInputs.push(classification.claimed);
                    input = classification.remainder;
                } else if (classification && classification.kind !== "invalid-batch") {
                    globalFlagInputs.push(input);
                    globalFlagExpectsValue = classification.kind === "expects-value";
                    return;
                }
            }

            if (!treatInputsAsArguments && !activeFlag) {
                try {
                    const nextFlags = findFlagsByArgument(input, flags, new Set(), resolvedAliases, config);
                    for (const currentFlag of nextFlags) {
                        // Non-global flags are only active on the root
                        if (!currentFlag[1].global && current !== root) {
                            continue;
                        }
                        activeFlag = currentFlag[1];
                        target = current;
                        // After the first flag is found, discard all other implied flags for this input.
                        return;
                    }
                } catch {
                    // Ignore errors from flag scanning, as these are only the additional flags.
                    // If there's a target, flags will be added to the unprocessed inputs and processed later.
                }
            }

            if (target || treatInputsAsArguments) {
                if (!activeFlag && current.kind === CommandSymbol) {
                    trackCommandFlagInput(current, input);
                }
                unprocessedInputs.push(input);
                return;
            }

            if (current.kind === CommandSymbol) {
                target = current;
                trackCommandFlagInput(current, input);
                unprocessedInputs.push(input);
                return;
            }

            const camelCaseRouteName = convertKebabCaseToCamelCase(input);
            let internalRouteName = input;
            let next = current.getRoutingTargetForInput(internalRouteName);
            if (config.caseStyle === "allow-kebab-for-camel" && !next) {
                next = current.getRoutingTargetForInput(camelCaseRouteName);
                if (next) {
                    internalRouteName = camelCaseRouteName;
                }
            }

            if (!next) {
                const defaultCommand = current.getDefaultCommand();
                unprocessedInputs.push(input);
                if (defaultCommand) {
                    parent = [current, ""];
                    current = defaultCommand;
                    trackCommandFlagInput(defaultCommand, input);
                    return;
                }
                return { input, routeMap: current };
            }

            parent = [current, input];
            current = next;
            prefix.push(input);
        },
        finish: (): InternalRouteScanResult<FLAG, CONTEXT> => {
            target = target ?? current;

            if (target.kind === RouteMapSymbol && !activeFlag) {
                const defaultCommand = target.getDefaultCommand();
                if (defaultCommand) {
                    parent = [target, ""];
                    target = defaultCommand;
                }
            }

            const aliases = parent
                ? parent[0].getOtherAliasesForInput(parent[1], config.caseStyle)
                : { original: [], "convert-camel-to-kebab": [] };

            return {
                target,
                unprocessedInputs,
                prefix,
                aliases,
                activeFlag,
                globalFlagScan: {
                    inputs: globalFlagInputs,
                    errors: globalFlagErrors,
                    state: treatInputsAsArguments ? "escaped" : globalFlagExpectsValue ? "awaiting-value" : "accepting",
                },
            };
        },
    };
}
