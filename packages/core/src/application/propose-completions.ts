// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import type { CompletionConfiguration, ScannerConfiguration } from "../config";
import type { ApplicationContext, CommandContext, StricliDynamicCommandContext } from "../context";
import {
    buildArgumentScanner,
    buildFlagInputClassifier,
    hasGlobalFlags,
    isFlagLikeInput,
    type ArgumentCompletion,
} from "../parameter/scanner";
import type { BaseFlags, GlobalFlagParameters } from "../parameter/types";
import { proposeCompletionsForCommand } from "../routing/command/propose-completions";
import { proposeCompletionsForRouteMap } from "../routing/route-map/propose-completions";
import { RouteMapSymbol } from "../routing/route-map/types";
import { buildRouteScanner, type GlobalFlagScan, type RouteNotFoundError } from "../routing/scanner";
import type { RoutingTarget, RoutingTargetCompletion } from "../routing/types";
import type { ApplicationText } from "../text";
import { parseGlobalFlagsOrThrow, withGlobalFlags } from "./global-flags";
import {
    gatherAdditionalFlagsFromIntegrations,
    proposeCompletionsForAdditionalFlags,
    type StricliIntegration,
} from "./integration";
import type { Application } from "./types";

export type InputCompletion = ArgumentCompletion | RoutingTargetCompletion;

interface GlobalFlagCompletionContext {
    readonly globalFlags: GlobalFlagParameters | undefined;
    readonly globalFlagScan: GlobalFlagScan;
    readonly scannerConfig: ScannerConfiguration;
    readonly completionConfig: CompletionConfiguration;
    readonly text: ApplicationText;
    readonly context: ApplicationContext;
}

/**
 * Propose completions for global flag names/aliases, or for the value of a global flag if one is pending.
 * Any errors (ex: the partial input contains aliases that are not global) result in no completions, as the partial
 * input may still be valid for the target.
 */
async function proposeCompletionsForGlobalFlags(
    { globalFlags, globalFlagScan, scannerConfig, completionConfig, text, context }: GlobalFlagCompletionContext,
    partial: string,
): Promise<readonly ArgumentCompletion[]> {
    if (!hasGlobalFlags(globalFlags) || globalFlagScan.state === "escaped") {
        return [];
    }
    try {
        const scanner = buildArgumentScanner<BaseFlags, [], ApplicationContext>(globalFlags, scannerConfig);
        for (const input of globalFlagScan.inputs) {
            scanner.next(input);
        }
        const completions = await scanner.proposeCompletions({
            partial,
            completionConfig,
            text,
            loadCommandContext: async () => context,
        });
        // The argument escape sequence is not specific to global flags, so it is left to the target to propose.
        return completions.filter(({ completion }) => completion !== "--");
    } catch {
        return [];
    }
}

interface AliasBatchSplit {
    /**
     * Aliases in the batch that refer to global flags, if any.
     */
    readonly globalPart?: string;
    /**
     * Aliases in the batch that do not refer to global flags, if any.
     */
    readonly targetPart?: string;
    /**
     * Whether the last alias in the batch refers to a global flag.
     */
    readonly lastIsGlobal: boolean;
}

/**
 * Splits a partial alias batch (ex: `-vf`) into the global aliases and the remaining aliases.
 * Returns `undefined` if the partial input is not a batch of aliases that can be split (ex: it includes a global
 * alias that expects a value).
 */
function splitPartialAliasBatch(
    partial: string,
    globalFlags: GlobalFlagParameters,
    scannerConfig: ScannerConfiguration,
): AliasBatchSplit | undefined {
    if (!/^-[a-z]+$/i.test(partial)) {
        return;
    }
    const classify = buildFlagInputClassifier(globalFlags, scannerConfig);
    const lastIsGlobal = classify(`-${partial.slice(-1)}`) !== undefined;
    const classification = classify(partial);
    if (!classification) {
        return { targetPart: partial, lastIsGlobal };
    }
    if (classification.kind === "split") {
        return { globalPart: classification.claimed, targetPart: classification.remainder, lastIsGlobal };
    }
    if (classification.kind === "complete") {
        return { globalPart: partial, lastIsGlobal };
    }
}

/**
 * Proposes completions for a partial alias batch that may mix global and command aliases. Each scanner only knows
 * about its own aliases, so each part of the batch is completed separately and the results are extended to the full
 * partial input. If one side has no aliases in the batch, its single aliases are appended to the batch.
 * If either part of the batch is not valid on its own (ex: unknown alias), no completions are proposed.
 */
async function proposeCompletionsForMixedAliasBatch(
    partial: string,
    { globalPart, targetPart, lastIsGlobal }: AliasBatchSplit,
    proposeForGlobalFlags: (partial: string) => Promise<readonly InputCompletion[]>,
    proposeForTarget: (partial: string) => Promise<readonly InputCompletion[]>,
): Promise<readonly InputCompletion[]> {
    async function extend(
        part: string | undefined,
        propose: (partial: string) => Promise<readonly InputCompletion[]>,
    ): Promise<readonly InputCompletion[] | undefined> {
        const prefix = part ?? "-";
        const completions = await propose(prefix);
        if (part && !completions.some(({ completion }) => completion === part)) {
            // The scanner proposes the batch itself if it is valid.
            return;
        }
        return completions.flatMap((completion) => {
            if (completion.kind !== "argument:flag") {
                // Values of positional arguments may also start with the partial input (ex: `-fz`).
                return [];
            }
            if (!part && !/^-[a-z]$/i.test(completion.completion)) {
                // Only single aliases can be appended to the batch.
                return [];
            }
            return [{ ...completion, completion: `${partial}${completion.completion.slice(prefix.length)}` }];
        });
    }
    const globalCompletions = await extend(globalPart, proposeForGlobalFlags);
    const targetCompletions = await extend(targetPart, proposeForTarget);
    if (!globalCompletions || !targetCompletions) {
        return [];
    }
    // The side that owns the last alias proposes the batch itself with the correct brief, so it takes precedence.
    const ordered = lastIsGlobal
        ? [...globalCompletions, ...targetCompletions]
        : [...targetCompletions, ...globalCompletions];
    const completionsByText = new Map<string, InputCompletion>();
    for (const completion of ordered) {
        if (!completionsByText.has(completion.completion)) {
            completionsByText.set(completion.completion, completion);
        }
    }
    return Array.from(completionsByText.values());
}

/**
 * Proposes completions for the target (route map or command) along with any completions for global flags.
 */
async function proposeCompletionsForTargetAndGlobalFlags<CONTEXT extends CommandContext>(
    target: RoutingTarget<CONTEXT>,
    partial: string,
    globalFlagContext: GlobalFlagCompletionContext,
    proposeForTarget: (partial: string) => Promise<readonly InputCompletion[]>,
): Promise<readonly InputCompletion[]> {
    const proposeForGlobalFlags = (partial: string) => proposeCompletionsForGlobalFlags(globalFlagContext, partial);
    if (target.kind === RouteMapSymbol) {
        const targetCompletions = await proposeForTarget(partial);
        // Global flags are only proposed for route maps once the partial input looks like a flag, so that they do
        // not crowd out the route names.
        const globalFlagCompletions = partial.startsWith("-") ? await proposeForGlobalFlags(partial) : [];
        return [...targetCompletions, ...globalFlagCompletions];
    }
    const { globalFlags, globalFlagScan, scannerConfig } = globalFlagContext;
    if (hasGlobalFlags(globalFlags) && globalFlagScan.state === "accepting") {
        const batch = splitPartialAliasBatch(partial, globalFlags, scannerConfig);
        if (batch) {
            return proposeCompletionsForMixedAliasBatch(partial, batch, proposeForGlobalFlags, proposeForTarget);
        }
    }
    const targetCompletions = await proposeForTarget(partial);
    return [...targetCompletions, ...(await proposeForGlobalFlags(partial))];
}

/**
 * Propose possible completions for a partial input string.
 * @deprecated Register `--complete` integration instead.
 */
export async function proposeCompletions<CONTEXT extends CommandContext>(
    { root, config, defaultText, integrations, globalFlags }: Application<CONTEXT>,
    rawInputs: readonly string[],
    context: StricliDynamicCommandContext<CONTEXT>,
): Promise<readonly InputCompletion[]> {
    if (rawInputs.length === 0) {
        return [];
    }

    const additionalFlags = gatherAdditionalFlagsFromIntegrations(integrations);

    const scanner = buildRouteScanner(root, config.scanner, [], additionalFlags, globalFlags);
    const leadingInputs = rawInputs.slice(0, -1);
    let error: RouteNotFoundError<CONTEXT> | undefined;
    while (leadingInputs.length > 0 && !error) {
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const input = leadingInputs.shift()!;
        error = scanner.next(input);
    }
    if (error) {
        return [];
    }
    const { activeFlag, globalFlagScan, ...result } = scanner.finish();

    if (activeFlag) {
        return [];
    }

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const partial = rawInputs[rawInputs.length - 1]!;
    const globalFlagContext: GlobalFlagCompletionContext = {
        globalFlags,
        globalFlagScan,
        scannerConfig: config.scanner,
        completionConfig: config.completion,
        text: defaultText,
        context,
    };
    if (globalFlagScan.state === "awaiting-value" && !isFlagLikeInput(partial)) {
        return proposeCompletionsForGlobalFlags(globalFlagContext, partial);
    }
    let additionalFlagsForTarget = additionalFlags;
    if (result.target !== root) {
        additionalFlagsForTarget = additionalFlagsForTarget.filter((flag) => flag.global);
    }
    const additionalCompletions = proposeCompletionsForAdditionalFlags(
        additionalFlagsForTarget,
        config.completion,
        config.scanner.caseStyle,
        partial,
    );

    let proposeForTarget: (partial: string) => Promise<readonly InputCompletion[]>;
    const target = result.target;
    if (target.kind === RouteMapSymbol) {
        proposeForTarget = (partial) =>
            proposeCompletionsForRouteMap(target, {
                partial,
                scannerConfig: config.scanner,
                completionConfig: config.completion,
            });
    } else {
        let commandContext: CONTEXT;
        try {
            const parsedGlobalFlags = await parseGlobalFlagsOrThrow(
                globalFlags,
                globalFlagScan,
                config.scanner,
                context,
            );
            const baseContext =
                "forCommand" in context
                    ? await context.forCommand({ ...result, target, globalFlags: parsedGlobalFlags })
                    : context;
            commandContext = withGlobalFlags(baseContext, globalFlags, parsedGlobalFlags);
        } catch {
            return [];
        }

        proposeForTarget = (partial) =>
            proposeCompletionsForCommand(target, {
                loadCommandContext: async () => commandContext,
                inputs: result.unprocessedInputs,
                partial,
                scannerConfig: config.scanner,
                completionConfig: config.completion,
                text: defaultText,
            });
    }

    const targetCompletions = await proposeCompletionsForTargetAndGlobalFlags(
        target,
        partial,
        globalFlagContext,
        proposeForTarget,
    );
    return [...targetCompletions, ...additionalCompletions];
}

/**
 * @internal
 */
export interface ProposeCompletionsForApplicationArguments<CONTEXT extends CommandContext> {
    readonly root: RoutingTarget<CONTEXT>;
    readonly integrations: Readonly<Record<string, StricliIntegration<CONTEXT>>>;
    readonly globalFlags?: GlobalFlagParameters;
    readonly scannerConfig: ScannerConfiguration;
    readonly completionConfig: CompletionConfiguration;
    readonly text: ApplicationText;
    readonly inputs: readonly string[];
    readonly context: StricliDynamicCommandContext<CONTEXT>;
}

/**
 * Propose possible completions for a partial input string.
 */
export async function proposeCompletionsForApplication<CONTEXT extends CommandContext>({
    root,
    integrations,
    globalFlags,
    scannerConfig,
    completionConfig,
    text,
    inputs,
    context,
}: ProposeCompletionsForApplicationArguments<CONTEXT>): Promise<readonly InputCompletion[]> {
    if (inputs.length === 0) {
        return [];
    }

    const additionalFlags = gatherAdditionalFlagsFromIntegrations(integrations);

    const scanner = buildRouteScanner(root, scannerConfig, [], additionalFlags, globalFlags);
    const leadingInputs = inputs.slice(0, -1);
    let error: RouteNotFoundError<CONTEXT> | undefined;
    while (leadingInputs.length > 0 && !error) {
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const input = leadingInputs.shift()!;
        error = scanner.next(input);
    }
    if (error) {
        return [];
    }
    const { activeFlag, globalFlagScan, ...result } = scanner.finish();

    if (activeFlag) {
        return [];
    }

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const partial = inputs[inputs.length - 1]!;
    const globalFlagContext: GlobalFlagCompletionContext = {
        globalFlags,
        globalFlagScan,
        scannerConfig,
        completionConfig,
        text,
        context,
    };
    if (globalFlagScan.state === "awaiting-value" && !isFlagLikeInput(partial)) {
        return proposeCompletionsForGlobalFlags(globalFlagContext, partial);
    }
    let additionalFlagsForTarget = additionalFlags;
    if (result.target !== root) {
        additionalFlagsForTarget = additionalFlagsForTarget.filter((flag) => flag.global);
    }
    const additionalCompletions = proposeCompletionsForAdditionalFlags(
        additionalFlagsForTarget,
        completionConfig,
        scannerConfig.caseStyle,
        partial,
    );

    const target = result.target;
    let proposeForTarget: (partial: string) => Promise<readonly InputCompletion[]>;
    if (target.kind === RouteMapSymbol) {
        proposeForTarget = (partial) =>
            proposeCompletionsForRouteMap(target, {
                partial,
                scannerConfig,
                completionConfig,
            });
    } else {
        const loadCommandContext = async (): Promise<CONTEXT> => {
            const parsedGlobalFlags = await parseGlobalFlagsOrThrow(
                globalFlags,
                globalFlagScan,
                scannerConfig,
                context,
            );
            const baseContext =
                "forCommand" in context
                    ? await context.forCommand({ ...result, target, globalFlags: parsedGlobalFlags })
                    : context;
            return withGlobalFlags(baseContext, globalFlags, parsedGlobalFlags);
        };
        proposeForTarget = (partial) =>
            proposeCompletionsForCommand(target, {
                loadCommandContext,
                inputs: result.unprocessedInputs,
                partial,
                scannerConfig,
                completionConfig,
                text,
            });
    }

    const targetCompletions = await proposeCompletionsForTargetAndGlobalFlags(
        target,
        partial,
        globalFlagContext,
        proposeForTarget,
    );
    return [...targetCompletions, ...additionalCompletions];
}
