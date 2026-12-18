// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import type { ApplicationConfiguration } from "../config";
import type { ApplicationText } from "../text";
import type { CommandContext } from "../context";
import type { BaseFlags, GlobalFlagParameters, NoGlobalFlags } from "../parameter/types";
import type { RoutingTarget } from "../routing/types";
import type { StricliIntegration } from "./integration";

declare const GlobalFlagsType: unique symbol;

/**
 * Interface for top-level command line application.
 */
export interface Application<CONTEXT extends CommandContext, GLOBAL_FLAGS extends BaseFlags = NoGlobalFlags> {
    readonly root: RoutingTarget<CONTEXT>;
    readonly config: ApplicationConfiguration;
    readonly defaultText: ApplicationText;
    readonly integrations: Readonly<Record<string, StricliIntegration<CONTEXT>>>;
    /**
     * Definitions for all global flags, which are available to every command in the application.
     * Always provided by `buildApplication`, but optional for compatibility with manually constructed applications.
     */
    readonly globalFlags?: GlobalFlagParameters;
    /**
     * Type-only marker that carries the parsed type of the global flags. Never present at runtime.
     * Must not be marked as internal, otherwise it would be stripped from the declarations and the type would be lost.
     */
    readonly [GlobalFlagsType]?: GLOBAL_FLAGS;
}
