// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import type { CommandContext } from "../context";
import type { AdditionalFlagDocumentation } from "../parameter/flag/formatting";
import type { UsageFormattingArguments } from "../parameter/formatting";
import type { GlobalFlagParameters } from "../parameter/types";
import type { DocumentationText } from "../text";
import type { Command } from "./command/types";
import type { RouteMap } from "./route-map/types";

export interface HelpFormattingArguments extends UsageFormattingArguments {
    readonly text: DocumentationText;
    readonly additionalFlags: readonly AdditionalFlagDocumentation[];
    readonly includeArgumentEscapeSequenceFlag: boolean;
    readonly includeHidden: boolean;
    readonly aliases?: readonly string[];
    /**
     * Global flags of the application, which are documented in a separate section.
     */
    readonly globalFlags?: GlobalFlagParameters;
}

export interface DocumentedTarget {
    readonly brief: string;
    readonly fullDescription: string | undefined;
    readonly formatUsageLine: (args: UsageFormattingArguments) => string;
    readonly formatHelp: (args: HelpFormattingArguments) => string;
}

export type RoutingTarget<CONTEXT extends CommandContext> = Command<CONTEXT> | RouteMap<CONTEXT>;

export interface RoutingTargetCompletion {
    readonly kind: "routing-target:command" | "routing-target:route-map";
    readonly completion: string;
    readonly brief: string;
}
