// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import { runApplication } from "./application/run";
import type { Application } from "./application/types";
import type { CommandContext, StricliDynamicCommandContext } from "./context";
import type { BaseFlags, NoGlobalFlags } from "./parameter/types";

export { buildApplication } from "./application/builder";
export type { GlobalFlagsConfiguration } from "./application/builder";
export { generateHelpTextForAllCommands } from "./application/documentation";
export type { DocumentedCommand } from "./application/documentation";
export type {
    ApplicationFlagFunction,
    CommandLifecycleHookArguments,
    LifecycleHooks,
    StricliIntegration,
} from "./application/integration";
export { complete } from "./application/integrations/complete";
export type { CompleteIntegrationConfiguration } from "./application/integrations/complete";
export { help } from "./application/integrations/help";
export type { HelpIntegrationConfiguration } from "./application/integrations/help";
export { version } from "./application/integrations/version";
export type { VersionIntegrationConfiguration } from "./application/integrations/version";
export { proposeCompletions } from "./application/propose-completions";
export type { InputCompletion } from "./application/propose-completions";
export type { Application } from "./application/types";
export type {
    ApplicationConfiguration,
    CompletionConfiguration,
    DisplayCaseStyle,
    DocumentationConfiguration,
    PartialApplicationConfiguration,
    ScannerCaseStyle,
    ScannerConfiguration,
    VersionInfo,
} from "./config";
export type {
    ApplicationContext,
    CommandContext,
    CommandContextWithGlobalFlags,
    CommandInfo,
    CommandInfoGlobalFlags,
    EnvironmentVariableName,
    GlobalFlagsContext,
    StricliCommandContextBuilder,
    StricliDynamicCommandContext,
    StricliProcess,
} from "./context";
export { ExitCode } from "./exit-code";
export type { FlagParametersForType, TypedFlagParameter } from "./parameter/flag/types";
export type { FormattingConfiguration } from "./parameter/formatting";
export { booleanParser, looseBooleanParser } from "./parameter/parser/boolean";
export { buildChoiceParser } from "./parameter/parser/choice";
export { numberParser } from "./parameter/parser/number";
export type { BaseArgs, TypedPositionalParameter, TypedPositionalParameters } from "./parameter/positional/types";
export {
    AliasNotFoundError,
    ArgumentParseError,
    ArgumentScannerError,
    EnumValidationError,
    FlagNotFoundError,
    formatMessageForArgumentScannerError,
    InvalidNegatedFlagSyntaxError,
    UnexpectedFlagError,
    UnexpectedPositionalError,
    UnsatisfiedFlagError,
    UnsatisfiedPositionalError,
} from "./parameter/scanner";
export type {
    Aliases,
    BaseFlags,
    GlobalFlagParameters,
    InputParser,
    NoGlobalFlags,
    TypedCommandFlagParameters,
    TypedCommandParameters,
    TypedCommandPositionalParameters,
} from "./parameter/types";
export { buildCommand } from "./routing/command/builder";
export type { CommandBuilderArguments } from "./routing/command/builder";
export type { Command, CommandFunction, CommandFunctionLoader, CommandModule } from "./routing/command/types";
export { buildRouteMap } from "./routing/route-map/builder";
export type { RouteMapBuilderArguments } from "./routing/route-map/builder";
export type { RouteMap } from "./routing/route-map/types";
export { text_en } from "./text";
export type {
    ApplicationErrorFormatting,
    ApplicationText,
    DocumentationBriefs,
    DocumentationHeaders,
    DocumentationKeywords,
} from "./text";

export async function run<CONTEXT extends CommandContext, GLOBAL_FLAGS extends BaseFlags = NoGlobalFlags>(
    app: Application<CONTEXT, GLOBAL_FLAGS>,
    inputs: readonly string[],
    context: StricliDynamicCommandContext<CONTEXT, GLOBAL_FLAGS>,
): Promise<void> {
    const exitCode = await runApplication(app, inputs, context);

    // Update exit code to indicate failure without immediately exiting,
    // only if it hasn't already been set by the application itself.
    context.process.exitCode ??= exitCode;
}
