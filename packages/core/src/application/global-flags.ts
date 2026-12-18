// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import type { ScannerCaseStyle, ScannerConfiguration } from "../config";
import type { ApplicationContext, CommandContext, CommandInfo, StricliDynamicCommandContext } from "../context";
import type { FlagParameter, FlagParameters } from "../parameter/flag/types";
import {
    buildArgumentScanner,
    buildFlagNameMatcher,
    hasGlobalFlags,
    resolveAllowedNegationForFlags,
    type InternalFlagName,
} from "../parameter/scanner";
import type { BaseFlags, GlobalFlagParameters } from "../parameter/types";
import { checkForInvalidVariadicSeparators, checkForNegationCollisions } from "../routing/command/builder";
import { CommandSymbol } from "../routing/command/types";
import type { AdditionalFlag, GlobalFlagScan } from "../routing/scanner";
import type { RoutingTarget } from "../routing/types";
import { convertCamelCaseToKebabCase } from "../util/case-style";
import { InternalError } from "../util/error";

type FlagMap = ReadonlyMap<InternalFlagName, FlagParameter<CommandContext>>;

function asFlagMap(flags: FlagParameters): FlagMap {
    return new Map(Object.entries(flags) as [InternalFlagName, FlagParameter<CommandContext>][]);
}

/**
 * The canonical inputs (without leading dashes) that would be matched to the given flags during scanning.
 * Includes the negated names of flags in `allowsNegation`, in the forms supported by the case style.
 */
function* canonicalInputsForFlags(
    flags: ReadonlyMap<string, unknown>,
    allowsNegation: ReadonlySet<string>,
    caseStyle: ScannerCaseStyle,
): Generator<string> {
    for (const flagName of flags.keys()) {
        yield flagName;
        if (caseStyle === "allow-kebab-for-camel") {
            yield convertCamelCaseToKebabCase(flagName);
        }
        if (allowsNegation.has(flagName)) {
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            yield `no${flagName[0]!.toUpperCase()}${flagName.slice(1)}`;
            if (caseStyle === "allow-kebab-for-camel") {
                yield `no-${convertCamelCaseToKebabCase(flagName)}`;
            }
        }
    }
}

interface FlagSet {
    readonly flags: ReadonlyMap<InternalFlagName, unknown>;
    readonly allowsNegation: ReadonlySet<InternalFlagName>;
}

/**
 * Finds an input that would be matched by both a global flag and one of the other flags during scanning.
 * Returns the name of the global flag and the conflicting input, if one exists.
 */
function findConflictingInput(
    globalFlags: FlagSet,
    otherFlags: FlagSet,
    config: ScannerConfiguration,
): readonly [globalFlagName: string, input: string] | undefined {
    const matchesOtherFlag = buildFlagNameMatcher(otherFlags.flags, otherFlags.allowsNegation, config);
    const otherInputs = Array.from(
        canonicalInputsForFlags(otherFlags.flags, otherFlags.allowsNegation, config.caseStyle),
    );
    for (const flagName of globalFlags.flags.keys()) {
        const globalFlag = new Map([[flagName, true]]);
        const matchesGlobalFlag = buildFlagNameMatcher(globalFlag, globalFlags.allowsNegation, config);
        for (const input of canonicalInputsForFlags(globalFlag, globalFlags.allowsNegation, config.caseStyle)) {
            if (matchesOtherFlag(input)) {
                return [flagName, input];
            }
        }
        const input = otherInputs.find(matchesGlobalFlag);
        if (input) {
            return [flagName, input];
        }
    }
}

/**
 * @internal
 */
export function validateGlobalFlags<CONTEXT extends CommandContext>(
    globalFlags: GlobalFlagParameters,
    root: RoutingTarget<CONTEXT>,
    additionalFlags: readonly Pick<AdditionalFlag, "name" | "aliases">[],
    config: ScannerConfiguration,
): void {
    const { flags, aliases } = globalFlags;
    checkForNegationCollisions(flags);
    checkForInvalidVariadicSeparators(flags);

    const globalFlagMap = asFlagMap(flags);
    const globalAliases = new Map(Object.entries(aliases));
    for (const [alias, flagName] of globalAliases) {
        if (!globalFlagMap.has(flagName as InternalFlagName)) {
            throw new InternalError(`Global flag alias -${alias} refers to an unknown global flag --${flagName}`);
        }
    }
    if (globalFlagMap.size === 0) {
        // Nothing else to validate, so avoid walking the entire route tree.
        return;
    }

    const globalFlagSet: FlagSet = {
        flags: globalFlagMap,
        allowsNegation: resolveAllowedNegationForFlags(globalFlagMap),
    };

    for (const { name, aliases: integrationAliases } of additionalFlags) {
        // Additional flags never support negation, see `buildRouteScanner`.
        const integrationFlagSet: FlagSet = {
            flags: new Map([[name as InternalFlagName, true]]),
            allowsNegation: new Set(),
        };
        const conflict = findConflictingInput(globalFlagSet, integrationFlagSet, config);
        if (conflict) {
            throw new InternalError(
                `Global flag --${conflict[0]} conflicts with the flag provided by the '${name}' integration`,
            );
        }
        for (const alias of integrationAliases ?? []) {
            if (globalAliases.has(alias)) {
                throw new InternalError(
                    `Global flag alias -${alias} conflicts with the alias provided by the '${name}' integration`,
                );
            }
        }
    }

    function checkForConflicts(target: RoutingTarget<CONTEXT>, prefix: readonly string[]): void {
        if (target.kind === CommandSymbol) {
            const commandFlagMap = asFlagMap(target.parameters.flags ?? {});
            const conflict = findConflictingInput(
                globalFlagSet,
                { flags: commandFlagMap, allowsNegation: resolveAllowedNegationForFlags(commandFlagMap) },
                config,
            );
            if (conflict) {
                throw new InternalError(
                    `Global flag --${conflict[0]} conflicts with a flag of command "${[...prefix, `--${conflict[1]}`].join(" ")}"`,
                );
            }
            for (const alias of Object.keys(target.parameters.aliases ?? {})) {
                if (globalAliases.has(alias)) {
                    throw new InternalError(
                        `Global flag alias -${alias} conflicts with an alias of command "${[...prefix, `-${alias}`].join(" ")}"`,
                    );
                }
            }
        } else {
            for (const entry of target.getAllEntries()) {
                checkForConflicts(entry.target, [...prefix, entry.name.original]);
            }
        }
    }
    checkForConflicts(root, []);
}

/**
 * @internal
 */
export type GlobalFlagsParseResult =
    | { readonly success: true; readonly flags: BaseFlags }
    | { readonly success: false; readonly errors: readonly unknown[] };

/**
 * Parses the raw inputs that were claimed by global flags during route scanning.
 * Any errors found during route scanning are returned without parsing.
 * Global flag parsers are invoked with the application context, as the command context is not yet available.
 * @internal
 */
export async function parseGlobalFlags(
    globalFlags: GlobalFlagParameters,
    { inputs, errors }: GlobalFlagScan,
    config: ScannerConfiguration,
    context: ApplicationContext,
): Promise<GlobalFlagsParseResult> {
    if (errors.length > 0) {
        return { success: false, errors };
    }
    const scanner = buildArgumentScanner<BaseFlags, [], ApplicationContext>(globalFlags, config);
    try {
        for (const input of inputs) {
            scanner.next(input);
        }
    } catch (exc) {
        return { success: false, errors: [exc] };
    }
    const result = await scanner.parseArguments(context);
    if (!result.success) {
        return result;
    }
    return { success: true, flags: result.arguments[0] };
}

/**
 * Parses the global flags, throwing the first parsing error if they are invalid.
 * Returns an empty object if the application does not define any global flags.
 * @internal
 */
export async function parseGlobalFlagsOrThrow(
    globalFlags: GlobalFlagParameters | undefined,
    scan: GlobalFlagScan,
    config: ScannerConfiguration,
    context: ApplicationContext,
): Promise<BaseFlags> {
    if (!hasGlobalFlags(globalFlags)) {
        return {};
    }
    const result = await parseGlobalFlags(globalFlags, scan, config, context);
    if (!result.success) {
        throw result.errors[0];
    }
    return result.flags;
}

/**
 * Returns a context for integrations where `forCommand` automatically provides the parsed global flags if the
 * integration did not provide them. Integrations are not aware of the type of the global flags, so this ensures that
 * the application's `forCommand` always receives them. The global flags are only parsed if `forCommand` is called.
 * Parsing errors are thrown from `forCommand`, to be handled by the integration like any other context loading error.
 * The context returned by `forCommand` includes the global flags, just like the context provided to commands.
 * @internal
 */
export function injectGlobalFlagsForIntegration<CONTEXT extends CommandContext, GLOBAL_FLAGS extends BaseFlags>(
    context: StricliDynamicCommandContext<CONTEXT, GLOBAL_FLAGS>,
    globalFlags: GlobalFlagParameters | undefined,
    scan: GlobalFlagScan,
    config: ScannerConfiguration,
): StricliDynamicCommandContext<CONTEXT> {
    if (!hasGlobalFlags(globalFlags) || !("forCommand" in context)) {
        return context as StricliDynamicCommandContext<CONTEXT>;
    }
    const { forCommand } = context;
    let parsedGlobalFlags: Promise<BaseFlags> | undefined;
    const forCommandWithGlobalFlags = async (info: CommandInfo<CONTEXT>): Promise<CONTEXT> => {
        let parsed = info.globalFlags;
        if (parsed === undefined) {
            parsedGlobalFlags ??= parseGlobalFlagsOrThrow(globalFlags, scan, config, context);
            parsed = await parsedGlobalFlags;
            info = { ...info, globalFlags: parsed };
        }
        const commandContext = await forCommand.call(context, info as CommandInfo<CONTEXT, GLOBAL_FLAGS>);
        return withOverriddenProperty(commandContext, "globalFlags", parsed);
    };
    return withOverriddenProperty(
        context,
        "forCommand",
        forCommandWithGlobalFlags,
    ) as StricliDynamicCommandContext<CONTEXT>;
}

/**
 * Returns a view of the object where the given property has the given value, without modifying the object.
 * A proxy is used (rather than copying the object) so that consumers see the same object, including its prototype
 * chain, getters, and own keys. Methods are bound to the original object so that they still work if they depend on the
 * identity of `this` (ex: private class fields). Bound methods are cached to preserve their identity.
 */
function withOverriddenProperty<T extends object>(
    target: T,
    overriddenProperty: PropertyKey,
    overriddenValue: unknown,
): T {
    const boundMethods = new WeakMap<object, unknown>();
    return new Proxy(target, {
        get(target, property) {
            if (property === overriddenProperty) {
                return overriddenValue;
            }
            const value = Reflect.get(target, property, target) as unknown;
            if (typeof value !== "function") {
                return value;
            }
            let bound = boundMethods.get(value);
            if (!bound) {
                bound = (value as (...args: unknown[]) => unknown).bind(target);
                boundMethods.set(value, bound);
            }
            return bound;
        },
        has(target, property) {
            return property === overriddenProperty || Reflect.has(target, property);
        },
    });
}

/**
 * Adds the parsed global flags to the command context as `globalFlags` (see `GlobalFlagsContext`).
 * The context is returned unchanged if the application does not define any global flags.
 * @internal
 */
export function withGlobalFlags<CONTEXT extends CommandContext>(
    context: CONTEXT,
    globalFlags: GlobalFlagParameters | undefined,
    parsedGlobalFlags: BaseFlags,
): CONTEXT {
    if (!hasGlobalFlags(globalFlags)) {
        return context;
    }
    return withOverriddenProperty(context, "globalFlags", parsedGlobalFlags);
}
