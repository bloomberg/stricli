// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
/* eslint-disable @typescript-eslint/unified-signatures */
import { withDefaults, type PartialApplicationConfiguration } from "../config";
import type { ApplicationContext, CommandContext, CommandContextWithGlobalFlags } from "../context";
import type { BaseFlags, GlobalFlagParameters, NoGlobalFlags, TypedCommandFlagParameters } from "../parameter/types";
import type { Command } from "../routing/command/types";
import type { RouteMap } from "../routing/route-map/types";
import type { RoutingTarget } from "../routing/types";
import type { ApplicationText } from "../text";
import { InternalError } from "../util/error";
import {
    checkIntegrationsForCollisions,
    checkIntegrationsForFlagNameConflicts,
    gatherAdditionalFlagsFromIntegrations,
    gatherDefaultIntegrations,
    validateIntegrations,
    type StricliIntegration,
} from "./integration";
import { validateGlobalFlags } from "./global-flags";
import type { Application } from "./types";

/**
 * Configuration of the global flags for an application, which are available to every command.
 *
 * Global flags can be specified anywhere in the inputs (before, between, or after route names) and are parsed before
 * the command context is loaded. The parsed values are provided to `forCommand` as part of the {@link CommandInfo}, and
 * are added to the command context as `globalFlags` (see {@link GlobalFlagsContext}).
 *
 * The type of the parsed global flags cannot be inferred from these definitions and must be provided explicitly
 * as a type argument to {@link buildApplication}.
 */
export type GlobalFlagsConfiguration<GLOBAL_FLAGS extends BaseFlags> = [keyof GLOBAL_FLAGS] extends [never]
    ? {
          /**
           * No global flags are allowed unless the type of the global flags is provided explicitly as a type argument.
           */
          readonly globalFlags?: {
              readonly flags?: Readonly<Record<string, never>>;
              readonly aliases?: Readonly<Record<string, never>>;
          };
      }
    : {
          /**
           * Definitions for all global flags, using the same structure as command flag parameters.
           */
          readonly globalFlags: NoInfer<TypedCommandFlagParameters<GLOBAL_FLAGS, ApplicationContext>>;
      };

/**
 * Builds an application from a top-level route map {@link RouteMap} and configuration {@link ApplicationConfiguration}.
 *
 */
export function buildApplication<CONTEXT extends CommandContext, GLOBAL_FLAGS extends BaseFlags = NoGlobalFlags>(
    root: RouteMap<CommandContextWithGlobalFlags<CONTEXT, NoInfer<GLOBAL_FLAGS>>>,
    config: PartialApplicationConfiguration & GlobalFlagsConfiguration<GLOBAL_FLAGS>,
    integrations?: Readonly<Record<string, StricliIntegration<CONTEXT>>>,
): Application<CONTEXT, GLOBAL_FLAGS>;
/**
 * Builds an application with a single, top-level command {@link Command} and configuration {@link ApplicationConfiguration}.
 *
 */
export function buildApplication<CONTEXT extends CommandContext, GLOBAL_FLAGS extends BaseFlags = NoGlobalFlags>(
    command: Command<CommandContextWithGlobalFlags<CONTEXT, NoInfer<GLOBAL_FLAGS>>>,
    appConfig: PartialApplicationConfiguration & GlobalFlagsConfiguration<GLOBAL_FLAGS>,
    integrations?: Readonly<Record<string, StricliIntegration<CONTEXT>>>,
): Application<CONTEXT, GLOBAL_FLAGS>;
export function buildApplication<CONTEXT extends CommandContext>(
    root: RoutingTarget<CONTEXT>,
    {
        globalFlags: globalFlagsConfig,
        ...appConfig
    }: PartialApplicationConfiguration & {
        readonly globalFlags?: { readonly flags?: object; readonly aliases?: object };
    },
    integrations?: Readonly<Record<string, StricliIntegration<CONTEXT>>>,
): Application<CONTEXT, BaseFlags> {
    const config = withDefaults(appConfig);
    let defaultText: ApplicationText;
    if ("text" in config.localization) {
        defaultText = config.localization.text;
    } else {
        const text = config.localization.loadText(config.localization.defaultLocale);
        if (!text) {
            throw new InternalError(`No text available for the default locale "${config.localization.defaultLocale}"`);
        }
        defaultText = text;
    }
    if (integrations) {
        checkIntegrationsForCollisions(integrations, config.scanner.caseStyle);
    } else {
        integrations = gatherDefaultIntegrations(config, defaultText);
    }
    const additionalFlags = gatherAdditionalFlagsFromIntegrations(integrations);
    checkIntegrationsForFlagNameConflicts(root, additionalFlags, config.scanner.caseStyle);
    validateIntegrations(integrations, root, config);
    const globalFlags: GlobalFlagParameters = {
        flags: (globalFlagsConfig?.flags ?? {}) as GlobalFlagParameters["flags"],
        aliases: (globalFlagsConfig?.aliases ?? {}) as GlobalFlagParameters["aliases"],
    };
    validateGlobalFlags(globalFlags, root, additionalFlags, config.scanner);
    return {
        root,
        config,
        defaultText,
        integrations,
        globalFlags,
    };
}
